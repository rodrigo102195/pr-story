// Writes src/schemas/story.schema.json from the zod source of truth.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { storyJsonSchema } from "../src/schemas/json-schema.js";

const target = join(import.meta.dirname, "..", "src", "schemas", "story.schema.json");
writeFileSync(target, `${JSON.stringify(storyJsonSchema(), null, 2)}\n`);
console.log(`wrote ${target}`);
