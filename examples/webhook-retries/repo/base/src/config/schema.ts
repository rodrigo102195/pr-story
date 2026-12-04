import { z } from "zod";

export const DeliveryConfigSchema = z.object({
  timeoutMs: z.number().int().positive().default(10_000),
  userAgent: z.string().default("hookshot/1.4"),
});

export const ConfigSchema = z.object({
  port: z.number().int().default(8080),
  delivery: DeliveryConfigSchema.default({}),
  deadLetter: z.object({ enabled: z.boolean().default(true) }).default({}),
});

export type DeliveryConfig = z.infer<typeof DeliveryConfigSchema>;
export type Config = z.infer<typeof ConfigSchema>;
