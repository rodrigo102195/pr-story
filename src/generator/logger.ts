export interface Logger {
  step(message: string): void;
  info(message: string): void;
  warn(message: string): void;
  debug(message: string): void;
}

export const silentLogger: Logger = {
  step() {},
  info() {},
  warn() {},
  debug() {},
};

/** Removes anything that looks like a credential before a message is printed. */
export function redact(message: string): string {
  return message
    .replace(/\b(sk-ant-[\w-]{8})[\w-]+/g, "$1…")
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{4})[A-Za-z0-9]+/g, "$1…")
    .replace(/\b(github_pat_[A-Za-z0-9]{4})[A-Za-z0-9_]+/g, "$1…")
    .replace(/(Bearer\s+)[\w.-]+/gi, "$1…");
}

export function consoleLogger(options: { verbose: boolean; stream?: NodeJS.WriteStream }): Logger {
  const out = options.stream ?? process.stderr;
  const color = out.isTTY ? (code: number, s: string) => `\u001b[${code}m${s}\u001b[0m` : (_: number, s: string) => s;
  const write = (s: string) => out.write(`${redact(s)}\n`);
  return {
    step: (m) => write(`${color(36, "›")} ${m}`),
    info: (m) => write(`  ${m}`),
    warn: (m) => write(`${color(33, "!")} ${m}`),
    debug: (m) => {
      if (options.verbose) write(color(90, `  ${m}`));
    },
  };
}
