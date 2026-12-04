/**
 * Language-agnostic heuristics for finding repository files related to a change:
 * local imports of changed files, and test files that mirror changed source files.
 * These candidates seed the context; the AI can request more during the explore stage.
 */
import { posix } from "node:path";

const IMPORT_PATTERNS: RegExp[] = [
  // JavaScript / TypeScript
  /\bimport\s+(?:type\s+)?(?:[\w*{}\s,$]+\s+from\s+)?["']([^"']+)["']/g,
  /\bexport\s+(?:type\s+)?[\w*{}\s,$]+\s+from\s+["']([^"']+)["']/g,
  /\brequire\(\s*["']([^"']+)["']\s*\)/g,
  /\bimport\(\s*["']([^"']+)["']\s*\)/g,
  // Python
  /^\s*from\s+([.\w]+)\s+import\s/gm,
  /^\s*import\s+([\w.]+)/gm,
  // Ruby
  /\brequire_relative\s+["']([^"']+)["']/g,
  // C / C++ local includes
  /^\s*#include\s+"([^"]+)"/gm,
  // Java / Kotlin / Scala / C#
  /^\s*import\s+(?:static\s+)?([\w.]+)(?:\.\*)?;?\s*$/gm,
  /^\s*using\s+([\w.]+);/gm,
  // Go
  /^\s*"([\w./-]+)"\s*$/gm,
  // Rust
  /^\s*(?:pub\s+)?mod\s+(\w+);/gm,
  /\buse\s+(?:crate|super)::([\w:]+)/g,
];

export function extractImports(content: string): string[] {
  const found = new Set<string>();
  for (const pattern of IMPORT_PATTERNS) {
    pattern.lastIndex = 0;
    for (let m = pattern.exec(content); m; m = pattern.exec(content)) found.add(m[1]!);
  }
  return [...found];
}

const SOURCE_EXTENSIONS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".py", ".rb", ".h", ".hpp", ".java", ".kt", ".cs", ".go", ".rs", ".vue", ".svelte"];
const INDEX_FILES = ["/index.ts", "/index.tsx", "/index.js", "/index.mjs", "/__init__.py", "/mod.rs"];

/** Resolves an import specifier to a path in the repository tree, if it points inside the repository. */
export function resolveImport(specifier: string, fromPath: string, tree: ReadonlySet<string>, treeList: readonly string[] = [...tree]): string | null {
  const dir = posix.dirname(fromPath);
  const candidates: string[] = [];

  if (specifier.startsWith(".")) {
    if (/^\.+\w/.test(specifier) && !specifier.includes("/")) {
      // Python relative import: "..pkg.module" -> ../pkg/module
      const dots = /^\.+/.exec(specifier)![0].length;
      const rest = specifier.slice(dots).replace(/\./g, "/");
      const base = posix.join(dir, ...Array<string>(dots - 1).fill(".."), rest);
      candidates.push(base);
    } else {
      candidates.push(posix.join(dir, specifier));
      // TypeScript ESM style: "./x.js" refers to "./x.ts"
      candidates.push(posix.join(dir, specifier.replace(/\.(m|c)?js$/, "")));
    }
  } else if (/^[\w]+(\.[\w]+)+$/.test(specifier)) {
    // Dotted module path (Python absolute, Java/Kotlin/C# namespaces): match by path suffix.
    const asPath = specifier.replace(/\./g, "/");
    const hit = suffixMatch(asPath, treeList);
    if (hit) return hit;
  } else if (specifier.includes("::")) {
    const asPath = specifier.split("::").slice(0, -1).join("/") || specifier.split("::")[0]!;
    const hit = suffixMatch(asPath, treeList);
    if (hit) return hit;
  } else if (/^\w+$/.test(specifier)) {
    // Rust `mod x;` or a top-level Python module next to the importing file.
    candidates.push(posix.join(dir, specifier));
  } else if (specifier.includes("/")) {
    // C include relative to the file, or a Go/aliased path: try relative then suffix.
    candidates.push(posix.join(dir, specifier));
    const hit = suffixMatch(specifier, treeList);
    if (hit) candidates.push(hit);
  }

  for (const base of candidates) {
    for (const ext of SOURCE_EXTENSIONS) if (tree.has(base + ext)) return base + ext;
    for (const index of INDEX_FILES) if (tree.has(base + index)) return base + index;
  }
  return null;
}

function suffixMatch(asPath: string, treeList: readonly string[]): string | null {
  for (const ext of SOURCE_EXTENSIONS.slice(1)) {
    const suffix = `${asPath}${ext}`;
    const hit = treeList.find((p) => p === suffix || p.endsWith(`/${suffix}`));
    if (hit) return hit;
  }
  return null;
}

/** Finds test files whose names mirror a source file (foo.ts -> foo.test.ts, test_foo.py, FooTest.java, foo_test.go). */
export function findTestCounterparts(path: string, treeList: readonly string[]): string[] {
  const file = posix.basename(path);
  const stem = file.replace(/\.[^.]+$/, "");
  if (!stem) return [];
  const lower = stem.toLowerCase();
  const names = new Set([
    `${lower}.test`, `${lower}.spec`, `test_${lower}`, `${lower}_test`, `${lower}_spec`, `${lower}test`, `${lower}tests`,
  ]);
  return treeList.filter((candidate) => {
    if (candidate === path) return false;
    const candidateStem = posix.basename(candidate).replace(/\.[^.]+$/, "").toLowerCase();
    return names.has(candidateStem);
  });
}
