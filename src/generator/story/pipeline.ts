/**
 * The PR Story generation pipeline.
 *
 *   load ─► context ─► explore* ─► analyze* ─► compose* ─► validate ─► repair* ─► verify* ─► assemble ─► validate
 *                                                   (* = AI stage)
 *
 * Every AI stage sees the same frozen context block first (cacheable), followed by
 * stage-specific material. Outputs are validated with zod and retried with feedback.
 */
import type { z } from "zod";
import type { Config } from "../../config/config.js";
import { formatIssues, validateStoryDocument } from "../../schemas/validate.js";
import type { StoryDocument, QualityCheck } from "../../schemas/story.js";
import { VERSION } from "../../version.js";
import { toStructuredOutputSchema } from "../ai/json-schema.js";
import { addUsage, AIProviderError, emptyUsage, type AIProvider, type PromptBlock, type TokenUsage } from "../ai/provider.js";
import { addRelatedFiles, buildContext, fitToBudget, renderContext, splitLines, type AnalysisContext } from "../context/builder.js";
import type { PullRequestSource } from "../github/types.js";
import type { Logger } from "../logger.js";
import { findUngroundedIdentifiers } from "../validation/grounding.js";
import { findReferenceIssues, sanitizeDraft, type FileLookup } from "../validation/references.js";
import { assembleStory } from "./assemble.js";
import { ANALYZE_INSTRUCTION, composeInstruction, exploreInstruction, repairInstruction, SYSTEM_PROMPT, VERIFY_INSTRUCTION } from "./prompts/index.js";
import {
  AnalysisResultSchema,
  ExploreResultSchema,
  StoryDraftSchema,
  VerificationResultSchema,
  type AnalysisResult,
  type StoryDraft,
} from "./stage-schemas.js";
import { applyVerification } from "./verification.js";

export interface GenerateOptions {
  source: PullRequestSource;
  provider: AIProvider;
  config: Config;
  logger: Logger;
  now?: () => Date;
}

export interface GenerateResult {
  story: StoryDocument;
  context: AnalysisContext;
  analysis: AnalysisResult;
  usage: TokenUsage;
  usageByStage: Record<string, TokenUsage>;
  warnings: string[];
}

export class StoryGenerationError extends Error {
  override name = "StoryGenerationError";
}

export async function generateStory(options: GenerateOptions): Promise<GenerateResult> {
  const { source, provider, config, logger } = options;
  const usageByStage: Record<string, TokenUsage> = {};
  const warnings: string[] = [];

  const call = async <S extends z.ZodType>(stage: string, schema: S, blocks: PromptBlock[]): Promise<z.infer<S>> => {
    const jsonSchema = toStructuredOutputSchema(schema);
    let attemptBlocks = blocks;
    for (let attempt = 0; ; attempt++) {
      const started = Date.now();
      const response = await provider.generate({
        stage,
        system: SYSTEM_PROMPT,
        blocks: attemptBlocks,
        schema: jsonSchema,
        schemaName: stage,
        maxOutputTokens: config.ai.maxOutputTokens,
      });
      usageByStage[stage] = addUsage(usageByStage[stage] ?? emptyUsage(), response.usage);
      logger.debug(`${stage}: ${response.usage.inputTokens} in / ${response.usage.outputTokens} out / ${response.usage.cacheReadTokens} cached, ${((Date.now() - started) / 1000).toFixed(1)}s`);
      const parsed = schema.safeParse(response.json);
      if (parsed.success) return parsed.data;
      const problems = parsed.error.issues.slice(0, 20).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
      if (attempt >= config.ai.maxOutputRetries) {
        throw new AIProviderError(`The ${stage} output did not match its schema:\n  ${problems.join("\n  ")}`, "invalid-output", response.rawText);
      }
      logger.warn(`${stage} output failed validation; asking the model to correct it.`);
      attemptBlocks = [
        ...blocks,
        { text: `Your previous response did not satisfy the required schema:\n${problems.join("\n")}\n\nPrevious response:\n${response.rawText}\n\nReturn the complete corrected JSON object.` },
      ];
    }
  };

  // 1. Load
  logger.step("Loading pull request");
  const pr = await source.load();
  logger.info(`${pr.info.owner}/${pr.info.repo}#${pr.info.number}: ${pr.info.title}`);
  logger.info(`${pr.files.length} changed files, +${pr.info.stats.additions} −${pr.info.stats.deletions}, ${pr.info.stats.commits} commits`);

  // 2. Context
  logger.step("Building repository context");
  const ctx = await buildContext(source, pr, config, logger);
  logger.info(`${ctx.changed.filter((f) => !f.excluded).length} files to analyze, ${ctx.related.length} related files found by import analysis`);

  // 3. Explore: let the model ask for files it needs
  if (config.analysis.contextExpansion && config.analysis.maxRequestedFiles > 0) {
    logger.step("Exploring: asking which repository files are needed");
    const explore = await call("explore", ExploreResultSchema, [{ text: renderContext(ctx) }, { text: exploreInstruction(config.analysis.maxRequestedFiles) }]);
    const known = new Set([...ctx.changed.map((f) => f.path), ...ctx.related.map((f) => f.path)]);
    const tree = new Set(pr.tree);
    const added = await addRelatedFiles(
      ctx,
      source,
      explore.requests.map((r) => ({ path: r.path, reason: `requested by the analysis: ${r.reason}` })),
      config.analysis.maxRequestedFiles,
      logger,
    );
    for (const request of explore.requests.slice(0, config.analysis.maxRequestedFiles)) {
      if (tree.has(request.path) && !known.has(request.path) && !added.includes(request.path)) {
        ctx.omissions.push(`${request.path} was requested during analysis (${request.reason.replace(/\.$/, "")}) but could not be read.`);
      }
    }
    const ignored = explore.requests.length - added.length;
    logger.info(`added ${added.length} requested file${added.length === 1 ? "" : "s"}${ignored > 0 ? ` (${ignored} unknown or already present)` : ""}`);
    fitToBudget(ctx, config.analysis.maxContextTokens, logger);
  }

  // The context is frozen from here on: identical bytes in every request keep it cacheable.
  const contextBlock: PromptBlock = { text: renderContext(ctx), cache: true };

  // 4. Analyze
  logger.step("Analyzing objective, architecture and reading order");
  const analysis = await call("analyze", AnalysisResultSchema, [contextBlock, { text: ANALYZE_INSTRUCTION }]);
  const analysisBlock: PromptBlock = { text: `<analysis>\n${JSON.stringify(analysis, null, 2)}\n</analysis>` };

  // 5. Compose
  logger.step("Composing the review story");
  let draft: StoryDraft = await call("compose", StoryDraftSchema, [contextBlock, analysisBlock, { text: composeInstruction(config.analysis.instructions) }]);

  // 6. Validate references, repair with the model, then sanitize deterministically
  const lookup = fileLookup(ctx);
  let issues = findReferenceIssues(draft, lookup);
  for (let attempt = 0; issues.length > 0 && attempt < config.analysis.maxRepairAttempts; attempt++) {
    logger.step(`Repairing ${issues.length} invalid reference${issues.length === 1 ? "" : "s"}`);
    draft = await call("repair", StoryDraftSchema, [
      contextBlock,
      { text: `<story>\n${JSON.stringify(draft, null, 2)}\n</story>` },
      { text: repairInstruction(issues) },
    ]);
    issues = findReferenceIssues(draft, lookup);
  }
  const referenceIssuesAfterRepair = issues.length;
  let sanitized = sanitizeDraft(draft, lookup);
  const referenceWarnings = [...sanitized.warnings];
  draft = sanitized.draft;

  // 7. Verify: an adversarial fact-check pass
  let factCheck: QualityCheck = { name: "Fact-check", status: "warn", detail: "Skipped (analysis.verify is off)." };
  if (config.analysis.verify) {
    logger.step("Fact-checking the story against the code");
    const verification = await call("verify", VerificationResultSchema, [
      contextBlock,
      { text: `<story>\n${JSON.stringify(draft, null, 2)}\n</story>` },
      { text: VERIFY_INSTRUCTION },
    ]);
    const outcome = applyVerification(draft, verification.findings);
    sanitized = sanitizeDraft(outcome.draft, lookup);
    referenceWarnings.push(...sanitized.warnings);
    draft = sanitized.draft;
    warnings.push(...outcome.skipped.map((s) => `Could not apply fact-check finding: ${s}`));
    factCheck = {
      name: "Fact-check",
      status: outcome.applied.length > 0 ? "warn" : "pass",
      detail:
        outcome.applied.length > 0
          ? `${outcome.applied.length} correction${outcome.applied.length === 1 ? "" : "s"} applied: ${outcome.applied.join("; ")}`
          : `No contradictions found. ${verification.summary}`.trim(),
    };
    logger.info(outcome.applied.length > 0 ? `${outcome.applied.length} correction${outcome.applied.length === 1 ? "" : "s"} applied` : "no contradictions found");
  }
  warnings.push(...referenceWarnings);
  if (draft.chapters.length === 0) throw new StoryGenerationError("The story has no chapters left after validation.");

  // 8. Deterministic quality checks
  const corpus = [...ctx.changed, ...ctx.related].map((f) => f.content ?? "").join("\n") + ctx.changed.flatMap((f) => f.diff?.removed.flatMap((b) => b.lines) ?? []).join("\n");
  const ungrounded = findUngroundedIdentifiers(draft, corpus);
  const covered = new Set(draft.chapters.flatMap((c) => c.sections.map((s) => s.path)));
  const uncovered = ctx.changed.filter((f) => !f.excluded && !covered.has(f.path)).map((f) => f.path);

  const quality: QualityCheck[] = [
    { name: "Schema", status: "pass", detail: "The story matches the PR Story schema." },
    {
      name: "References",
      status: referenceIssuesAfterRepair === 0 && referenceWarnings.length === 0 ? "pass" : "warn",
      detail:
        referenceIssuesAfterRepair === 0 && referenceWarnings.length === 0
          ? "Every file and line reference exists in the analyzed snapshot."
          : `Some references were adjusted or removed: ${referenceWarnings.join(" ")}`,
    },
    {
      name: "Coverage",
      status: uncovered.length === 0 ? "pass" : "warn",
      detail: uncovered.length === 0 ? "Every analyzed changed file appears in the story." : `Not referenced by any chapter: ${uncovered.join(", ")}.`,
    },
    {
      name: "Grounding",
      status: ungrounded.length === 0 ? "pass" : "warn",
      detail:
        ungrounded.length === 0
          ? "Every identifier quoted in the story appears in the analyzed code."
          : `Quoted identifiers not found in the analyzed code (may be external APIs, or wrong): ${ungrounded.map((u) => `${u.identifier} (${u.where})`).join(", ")}.`,
    },
    factCheck,
    {
      name: "Context",
      status: ctx.omissions.length === 0 ? "pass" : "warn",
      detail: ctx.omissions.length === 0 ? "The full context fit in the analysis budget." : `${ctx.omissions.length} context limitation${ctx.omissions.length === 1 ? "" : "s"}, listed under uncertainties.`,
    },
  ];

  // 9. Assemble and validate the final document
  logger.step("Assembling the story document");
  const usage = Object.values(usageByStage).reduce(addUsage, emptyUsage());
  const story = assembleStory({
    ctx,
    draft,
    generator: { name: "pr-story", version: VERSION, generatedAt: (options.now?.() ?? new Date()).toISOString() },
    ai: { provider: provider.name, model: provider.model, usage },
    quality,
    maxEmbeddedFileLines: config.output.maxEmbeddedFileLines,
  });
  const result = validateStoryDocument(story);
  if (!result.ok) throw new StoryGenerationError(`The assembled story is invalid (this is a bug in PR Story):\n${formatIssues(result.issues)}`);

  return { story: result.story, context: ctx, analysis, usage, usageByStage, warnings };
}

export function fileLookup(ctx: AnalysisContext): FileLookup {
  const map = new Map<string, { totalLines: number }>();
  for (const file of [...ctx.changed, ...ctx.related]) {
    if (file.excluded || file.content === null) continue;
    map.set(file.path, { totalLines: splitLines(file.content).length });
  }
  return map;
}
