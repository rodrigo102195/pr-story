import { z } from "zod";

export const RetryConfigSchema = z
  .object({
    maxAttempts: z.number().int().min(1).max(20).default(5),
    baseDelayMs: z.number().int().min(10).default(500),
    maxDelayMs: z.number().int().min(100).default(60_000),
    retryOnStatus: z.array(z.number().int()).default([408, 425, 429, 500, 502, 503, 504]),
  })
  .refine((retry) => retry.maxDelayMs >= retry.baseDelayMs, {
    message: "maxDelayMs must be greater than or equal to baseDelayMs",
  });

export const DeliveryConfigSchema = z.object({
  timeoutMs: z.number().int().positive().default(10_000),
  userAgent: z.string().default("hookshot/1.4"),
  retry: RetryConfigSchema.default({}),
});

export const ConfigSchema = z.object({
  port: z.number().int().default(8080),
  delivery: DeliveryConfigSchema.default({}),
  deadLetter: z.object({ enabled: z.boolean().default(true) }).default({}),
});

export type RetryConfig = z.infer<typeof RetryConfigSchema>;
export type DeliveryConfig = z.infer<typeof DeliveryConfigSchema>;
export type Config = z.infer<typeof ConfigSchema>;
