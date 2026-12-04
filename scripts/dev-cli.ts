// Runs the CLI from source (no build step): `npm run dev -- generate <pr>`.
import { run } from "../src/cli/index.js";

await run(process.argv);
