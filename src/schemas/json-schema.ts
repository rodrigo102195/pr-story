import { z } from "zod";
import { STORY_SCHEMA_VERSION, StoryDocumentSchema } from "./story.js";

/** The story contract as JSON Schema (draft 2020-12), for tools outside TypeScript. */
export function storyJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(StoryDocumentSchema, { target: "draft-2020-12", io: "output" }) as Record<string, unknown>;
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: `urn:pr-story:story:${STORY_SCHEMA_VERSION}`,
    title: "PR Story document",
    description: `Contract between the PR Story generator and player. Schema version ${STORY_SCHEMA_VERSION}.`,
    ...Object.fromEntries(Object.entries(schema).filter(([key]) => key !== "$schema")),
  };
}
