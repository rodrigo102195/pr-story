"""Writes the recorded AI responses for the notes-dry-run example (ai/<stage>.json)."""
import json
from pathlib import Path

OUT = Path(__file__).parent / "ai"
OUT.mkdir(exist_ok=True)

PLAN = "notesync/sync/plan.py"
ENGINE = "notesync/sync/engine.py"
CLI = "notesync/cli.py"
TEST = "tests/test_plan.py"
LOCAL = "notesync/local.py"
STORE = "notesync/store.py"


def ref(path, start, end, note=""):
    return {"path": path, "startLine": start, "endLine": end, "note": note}


def section(id, title, path, start, end, focus, why, how="", decisions=(), interactions="", assumptions=(), confidence="verified"):
    return {
        "id": id, "title": title, "path": path, "startLine": start, "endLine": end,
        "focus": [{"start": s, "end": e} for s, e in focus],
        "why": why, "how": how, "decisions": list(decisions), "interactions": interactions,
        "assumptions": list(assumptions), "confidence": confidence,
    }


explore = {
    "understanding": "The pull request separates deciding what to sync from doing it, so the CLI can print a plan without executing it.",
    "requests": [],
}

analyze = {
    "objective": {
        "problem": "Users cannot see what `notesync sync` will overwrite before it runs.",
        "behaviorChange": "`sync` gains `--dry-run`, which prints the planned operations without uploading or downloading. Both modes now print one line per operation.",
        "motivation": "Stated in the description: users asked to preview a sync.",
        "prerequisites": ["Sync compares modification times from both sides; the newer side wins."],
    },
    "architecture": {
        "summary": "The CLI builds a LocalNotes and a NoteStore and calls sync(). sync() used to compare and copy in one pass; now build_plan() decides and execute() acts.",
        "components": [
            {"path": PLAN, "responsibility": "Pure planning from two indexes.", "changed": True},
            {"path": ENGINE, "responsibility": "Runs or skips the plan.", "changed": True},
            {"path": CLI, "responsibility": "Flag and output.", "changed": True},
            {"path": LOCAL, "responsibility": "Local Markdown files and their mtimes.", "changed": False},
            {"path": STORE, "responsibility": "Remote HTTP store.", "changed": False},
        ],
        "flows": [{"name": "sync", "steps": ["read both indexes", "build the plan", "dry run: return it", "otherwise execute each operation", "print operations and a count"]}],
        "conventions": ["Small modules with type hints; frozen dataclasses for values."],
    },
    "dependencies": [
        {"from": ENGINE, "to": PLAN, "kind": "calls", "description": "sync() builds the plan."},
        {"from": CLI, "to": ENGINE, "kind": "calls", "description": "Passes dry_run and prints the result."},
        {"from": TEST, "to": PLAN, "kind": "tests", "description": "Unit tests for build_plan."},
    ],
    "readingPlan": [
        {"title": "A plan you can look at", "goal": "Planning as data", "paths": [PLAN], "rationale": "The new abstraction everything else uses."},
        {"title": "Running the plan, or not", "goal": "Execution and dry run", "paths": [ENGINE], "rationale": "Consumes the plan."},
        {"title": "The --dry-run flag", "goal": "User-facing change", "paths": [CLI], "rationale": "Last link in the chain."},
        {"title": "Evidence and blind spots", "goal": "Tests and what they miss", "paths": [TEST, LOCAL], "rationale": "Confirms the plan, then looks at what it cannot see."},
    ],
    "openQuestions": [{"question": "Do the remote store's mtimes come from the same clock as the local filesystem?", "why": "Planning compares them directly."}],
}

compose = {
    "headline": "`notesync sync --dry-run` shows what a sync would change, by splitting synchronization into a pure plan and its execution.",
    "problem": "`sync` compared and copied in the same loop, so the only way to learn what it would do was to let it do it. Users asked for a preview before anything is overwritten.",
    "solution": "Planning moves into a pure function, `build_plan`, which turns the two indexes into a list of `Operation` values. `sync()` either returns that list (dry run) or executes it and returns it, and the CLI prints it in both cases. Previewing becomes a matter of not executing.",
    "prerequisites": "Synchronization is decided by modification times only: whichever side has the newer `mtime` for a note wins. Nothing else (content, hashes, history) is compared.",
    "keyConcepts": [
        {"term": "Plan / execute split", "explanation": "Compute the full list of intended actions as data first, then perform them. The data can be shown, tested and skipped."},
    ],
    "readingGuide": "Start with the plan because it is the new abstraction and it is pure. Then see how the engine uses it, then the flag that exposes it. The last chapter checks the tests and one thing the plan cannot see.",
    "fileRoles": [
        {"path": PLAN, "role": "New. Decides which notes to upload or download, without side effects."},
        {"path": ENGINE, "role": "Now executes a plan, or returns it unexecuted in a dry run."},
        {"path": CLI, "role": "Adds `--dry-run` and prints every planned or performed operation."},
        {"path": TEST, "role": "New. Unit tests for the planning rules."},
        {"path": LOCAL, "role": "Unchanged. Its `write` determines the local modification time after a download."},
    ],
    "chapters": [
        {
            "id": "planning",
            "title": "A plan you can look at",
            "goal": "Express a sync as a list of operations before anything is changed.",
            "whyHere": "Everything else in the change consumes this list.",
            "narrative": "The old engine interleaved comparing and copying. The new module only compares: given the two indexes, it returns one `Operation` per note that needs to move, with a direction and a human-readable reason. Because it has no access to either side, it cannot change anything, which is exactly the guarantee a dry run needs.",
            "fromPrevious": "",
            "toNext": "Next: how `sync()` uses the plan.",
            "sections": [
                section("operation-type", "Operations as values", PLAN, 8, 17, [(13, 17)],
                        "Gives the plan a concrete, printable and comparable shape, so the CLI can show it and tests can assert on it with `==`.",
                        "", ["A frozen dataclass makes operations immutable and gives equality for free.", "`reason` is stored for display rather than recomputed by the CLI."],
                        "Produced by `build_plan`, consumed by `execute` and printed by the CLI."),
                section("build-plan", "The planning rules", PLAN, 20, 38, [(27, 37)],
                        "Moves every synchronization decision into one function with no side effects, so the same decisions drive both the dry run and the real run.",
                        "It walks the union of names in sorted order: missing on one side means copy it there; otherwise the newer `mtime` wins and equal times mean nothing to do.",
                        ["Sorting by name makes the output stable and readable; the old code did all uploads before all downloads.",
                         "Equal modification times produce no operation, so a plan built from unchanged indexes is empty."],
                        "Reads the dictionaries returned by `LocalNotes.index` and `NoteStore.index`.",
                        ["Local and remote modification times are comparable."], "inferred"),
            ],
        },
        {
            "id": "execution",
            "title": "Running the plan, or not",
            "goal": "Execute a plan, or return it untouched for a dry run.",
            "whyHere": "With the plan understood, the engine is a short consumer of it.",
            "narrative": "`sync()` now has the same two reads as before (both indexes), then either stops or executes each operation in order. Its return type changes from a count to the list of operations, so callers get the details and can still compute the count.",
            "fromPrevious": "The engine calls `build_plan` with both indexes.",
            "toNext": "",
            "sections": [
                section("sync-entry", "Dry run is an early return", ENGINE, 9, 19, [(14, 16)],
                        "Makes the dry run trivially safe: the only difference between the two modes is whether the loop runs.",
                        "", ["Both indexes are still read in a dry run, so it still contacts the remote store.", "The return type changes from `int` to `list[Operation]`."],
                        "Called by the CLI, which passes `dry_run`."),
                section("execute-op", "One operation, one transfer", ENGINE, 22, 26, [(23, 26)],
                        "Keeps the side effects in one small function, separate from the decision of what to do.",
                        "", [], "Uses `NoteStore.upload`/`download` and `LocalNotes.read`/`write`.",
                        ["Operations are independent, so executing them in sorted order is safe."], "inferred"),
            ],
        },
        {
            "id": "cli",
            "title": "The --dry-run flag",
            "goal": "Expose the preview to users and show what happened in both modes.",
            "whyHere": "The flag is the last link: it only forwards a boolean and prints the returned plan.",
            "narrative": "The flag is scoped to the `sync` subcommand. The output changes for every user: instead of a single count, each operation is printed, followed by a count whose verb depends on the mode.",
            "fromPrevious": "The CLI passes `dry_run` to `sync()` and prints what it returns.",
            "toNext": "",
            "sections": [
                section("flag", "Declaring the flag", CLI, 16, 21, [(17, 21)],
                        "Makes the preview discoverable in `--help` and keeps it specific to `sync`.", "", [], ""),
                section("output", "Printing operations in both modes", CLI, 25, 30, [(26, 30)],
                        "Shows users exactly which notes moved (or would move) and why.",
                        "Lines are printed after `sync()` returns, in plan order.",
                        ["The same output format is used for both modes, so a dry run looks like the real thing minus the effects."],
                        "Depends on `sync()` returning the plan.",
                        ["Users do not parse the old single-line output in scripts."], "inferred"),
            ],
        },
        {
            "id": "evidence",
            "title": "Evidence and blind spots",
            "goal": "See what the tests pin down and what the plan cannot know.",
            "whyHere": "Tests are easiest to judge once the rules are known.",
            "narrative": "The tests cover the planning rules directly. They do not cover the engine's dry-run guarantee. One existing behavior also deserves attention: the plan trusts modification times, and writing a downloaded note sets its local modification time to the time of the write.",
            "fromPrevious": "",
            "toNext": "",
            "sections": [
                section("plan-tests", "The planning rules under test", TEST, 4, 21, [(4, 9), (20, 21)],
                        "Pins down the three rules: copy what is missing, newer wins, equal is left alone.", "", [], "Imports only `build_plan` and its types."),
                section("local-write", "Downloads get a fresh local mtime", LOCAL, 11, 18, [(17, 18)],
                        "Explains a limitation of time-based planning: after a download, the local copy looks newer than the remote one.",
                        "`write_text` sets the file's modification time to the current time; `index` then reports that time.",
                        [], "Unchanged by this pull request; it shapes what the next `build_plan` call sees.",
                        ["The remote store does not adopt the client's modification time on upload."], "uncertain"),
            ],
        },
    ],
    "relationships": [
        {"from": ENGINE, "to": PLAN, "kind": "calls", "description": "`sync()` builds the plan."},
        {"from": CLI, "to": ENGINE, "kind": "calls", "description": "Passes `dry_run` and prints the operations."},
        {"from": ENGINE, "to": LOCAL, "kind": "calls", "description": "Reads the index and executes writes."},
        {"from": TEST, "to": PLAN, "kind": "tests", "description": "Unit tests for `build_plan`."},
    ],
    "reviewIntentions": [
        {
            "id": "partial-failure-output",
            "question": "What does the user see if a transfer fails halfway through a real sync?",
            "why": "Operations are printed only after `sync()` returns. If an upload raises, earlier operations have already happened but nothing is printed, so the user cannot tell which notes changed.",
            "priority": "medium", "category": "error-handling", "chapterIds": ["execution", "cli"],
            "evidence": [ref(ENGINE, 17, 18, "Executes before anything is printed"), ref(CLI, 26, 28, "Printing happens afterwards")],
        },
        {
            "id": "return-type-change",
            "question": "Does anything besides the CLI call `sync()` and expect a number?",
            "why": "The return type changes from `int` to `list[Operation]`. Inside this repository only the CLI calls it, but the package may be used as a library.",
            "priority": "low", "category": "compatibility", "chapterIds": ["execution"],
            "evidence": [ref(ENGINE, 9, 9)],
        },
        {
            "id": "download-reupload",
            "question": "Does a downloaded note get uploaded back on the next sync?",
            "why": "After a download, the local file's modification time is the time of the write, which is likely newer than the remote time. The next plan would then mark the note \"newer locally\". This behavior predates the change, but the new output makes it visible to users.",
            "priority": "medium", "category": "correctness", "chapterIds": ["planning", "evidence"],
            "evidence": [ref(LOCAL, 17, 18, "Write sets a fresh mtime"), ref(PLAN, 34, 35, "Newer locally means upload")],
        },
        {
            "id": "dry-run-test",
            "question": "Is there a test that a dry run performs no transfers?",
            "why": "The whole point of the flag is that nothing is written; only the planning rules are tested.",
            "priority": "medium", "category": "testing", "chapterIds": ["execution", "evidence"],
            "evidence": [ref(ENGINE, 14, 16)],
        },
    ],
    "risks": [
        {
            "id": "output-format-change",
            "title": "The sync output changes for every user",
            "description": "The single summary line becomes one line per operation plus a summary with different wording. Scripts that parse the output would break.",
            "severity": "low", "confidence": "verified", "mitigation": "", "evidence": [ref(CLI, 27, 30)],
        }
    ],
    "testing": {
        "summary": "The planning rules are covered. The engine and the CLI are not tested.",
        "behaviors": [
            {"behavior": "Missing notes are copied both ways", "status": "covered", "evidence": [ref(TEST, 4, 9)]},
            {"behavior": "The newer side wins", "status": "covered", "evidence": [ref(TEST, 12, 17)]},
            {"behavior": "Equal times produce no operation", "status": "covered", "evidence": [ref(TEST, 20, 21)]},
            {"behavior": "A dry run performs no transfers", "status": "missing", "evidence": [ref(ENGINE, 14, 16)]},
        ],
        "gaps": ["No test of `sync()` with fake local and remote sides.", "No test of the CLI output."],
    },
    "uncertainties": [
        {"statement": "Whether the remote store keeps the client's modification time on upload.", "kind": "unverified", "reason": "Only the client (`notesync/store.py`) is in the repository."},
        {"statement": "Should a dry run work without network access?", "kind": "question", "reason": "It still reads the remote index."},
    ],
}

verify = {"summary": "The story matches the code.", "findings": []}

for name, value in {"explore": explore, "analyze": analyze, "compose": compose, "verify": verify}.items():
    (OUT / f"{name}.json").write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n")
print("wrote", sorted(p.name for p in OUT.iterdir()))
