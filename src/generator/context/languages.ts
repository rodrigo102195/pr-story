/** Maps file paths to highlight.js language ids. Unknown files fall back to plaintext. */
const BY_EXTENSION: Record<string, string> = {
  ts: "typescript", tsx: "typescript", mts: "typescript", cts: "typescript",
  js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  py: "python", pyi: "python",
  rb: "ruby", rake: "ruby",
  go: "go",
  rs: "rust",
  java: "java",
  kt: "kotlin", kts: "kotlin",
  scala: "scala", sc: "scala",
  swift: "swift",
  c: "c", h: "c",
  cc: "cpp", cpp: "cpp", cxx: "cpp", hpp: "cpp", hh: "cpp", hxx: "cpp",
  cs: "csharp",
  php: "php",
  sh: "bash", bash: "bash", zsh: "bash",
  ps1: "powershell",
  sql: "sql",
  json: "json", jsonc: "json",
  yml: "yaml", yaml: "yaml",
  toml: "ini", ini: "ini", cfg: "ini", properties: "properties",
  xml: "xml", html: "xml", htm: "xml", svg: "xml", vue: "xml",
  css: "css", scss: "scss", less: "less",
  md: "markdown", mdx: "markdown",
  graphql: "graphql", gql: "graphql",
  proto: "protobuf",
  lua: "lua",
  dart: "dart",
  ex: "elixir", exs: "elixir",
  erl: "erlang",
  hs: "haskell",
  clj: "clojure",
  r: "r",
  pl: "perl",
  m: "objectivec",
  tf: "ini", hcl: "ini",
  diff: "diff", patch: "diff",
};

const BY_NAME: Record<string, string> = {
  dockerfile: "dockerfile",
  makefile: "makefile",
  gemfile: "ruby",
  rakefile: "ruby",
  "cmakelists.txt": "cmake",
};

export function languageForPath(path: string): string {
  const name = path.split("/").pop()!.toLowerCase();
  if (BY_NAME[name]) return BY_NAME[name]!;
  if (name.startsWith("dockerfile")) return "dockerfile";
  const ext = name.includes(".") ? name.split(".").pop()! : "";
  return BY_EXTENSION[ext] ?? "plaintext";
}

const TEST_PATTERNS = [
  /(^|\/)(__tests__|tests?|spec|specs|testing)\//i,
  /\.(test|spec)\.[^/]+$/i,
  /(^|\/)test_[^/]+\.py$/i,
  /_test\.(go|py|rb|exs)$/i,
  /_spec\.rb$/i,
  /Tests?\.(java|kt|cs|swift|scala)$/,
];

export function isTestPath(path: string): boolean {
  return TEST_PATTERNS.some((p) => p.test(path));
}
