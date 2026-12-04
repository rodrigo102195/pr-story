import { loadConfigFile } from "./config/load";
import { ConfigSchema } from "./config/schema";
import { DeadLetterQueue } from "./delivery/dead-letter";
import { FetchHttpClient } from "./http/client";
import { createJobQueue } from "./queue/redis-queue";
import { DeliveryWorker } from "./queue/worker";
import { createDeadLetterStore } from "./storage/dead-letters";

const config = ConfigSchema.parse(await loadConfigFile(process.env.HOOKSHOT_CONFIG ?? "hookshot.json"));
const queue = createJobQueue(config);
const deadLetters = new DeadLetterQueue(createDeadLetterStore(config));
const http = new FetchHttpClient();

const WORKER_COUNT = 4;
const workers = Array.from({ length: WORKER_COUNT }, () => new DeliveryWorker(queue, config, http, deadLetters));
for (const worker of workers) void worker.start();

process.on("SIGTERM", () => {
  for (const worker of workers) worker.stop();
});
