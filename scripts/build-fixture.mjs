#!/usr/bin/env node
// Builds a recorded GitHub fixture (github.json) from an example directory:
//   <dir>/meta.json           pull request metadata, commits, extra tree paths
//   <dir>/repo/base/**        files before the change
//   <dir>/repo/head/**        files after the change
// Patches are real unified diffs produced by `git diff --no-index`, in GitHub's format.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}

function diff(a, b) {
  try {
    execFileSync("git", ["diff", "--no-index", "--no-color", "--unified=3", a, b], { encoding: "utf8" });
    return "";
  } catch (error) {
    if (error.status === 1) return error.stdout; // differences found
    throw error;
  }
}

function hunksOnly(patch) {
  const index = patch.indexOf("\n@@");
  return index < 0 ? "" : patch.slice(index + 1).replace(/\n$/, "");
}

function count(patch) {
  let additions = 0;
  let deletions = 0;
  for (const line of patch.split("\n")) {
    if (line.startsWith("+")) additions++;
    else if (line.startsWith("-")) deletions++;
  }
  return { additions, deletions };
}

export function buildFixture(dir) {
  const meta = JSON.parse(readFileSync(join(dir, "meta.json"), "utf8"));
  const baseDir = join(dir, "repo", "base");
  const headDir = join(dir, "repo", "head");
  const read = (root) => Object.fromEntries(walk(root).map((p) => [relative(root, p).split("\\").join("/"), readFileSync(p, "utf8")]));
  const base = read(baseDir);
  const head = read(headDir);

  const paths = [...new Set([...Object.keys(base), ...Object.keys(head)])].sort();
  const files = [];
  for (const path of paths) {
    const inBase = path in base;
    const inHead = path in head;
    if (inBase && inHead && base[path] === head[path]) continue;
    const patch = hunksOnly(diff(inBase ? join(baseDir, path) : "/dev/null", inHead ? join(headDir, path) : "/dev/null"));
    files.push({ filename: path, status: !inBase ? "added" : !inHead ? "removed" : "modified", ...count(patch), patch });
  }

  const additions = files.reduce((n, f) => n + f.additions, 0);
  const deletions = files.reduce((n, f) => n + f.deletions, 0);
  const fixture = {
    ref: meta.ref,
    pullRequest: { ...meta.pullRequest, additions, deletions, changed_files: files.length },
    commits: meta.commits,
    files,
    tree: [...new Set([...Object.keys(head), ...(meta.extraTree ?? [])])].sort(),
    contents: { head, base },
  };
  writeFileSync(join(dir, "github.json"), `${JSON.stringify(fixture, null, 2)}\n`);
  return fixture;
}

if (process.argv[2]) {
  const fixture = buildFixture(resolve(process.argv[2]));
  console.log(`${fixture.files.length} changed files, +${fixture.pullRequest.additions} -${fixture.pullRequest.deletions}`);
}
