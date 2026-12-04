#!/usr/bin/env node
import { run } from "../dist/cli/index.js";

run(process.argv).catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
