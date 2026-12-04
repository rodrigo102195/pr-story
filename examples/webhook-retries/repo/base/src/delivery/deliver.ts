import type { DeliveryConfig } from "../config/schema";
import type { HttpClient } from "../http/client";
import type { DeadLetterQueue } from "./dead-letter";

export interface WebhookEvent {
  id: string;
  url: string;
  payload: unknown;
}

export interface DeliveryResult {
  delivered: boolean;
  status: number | null;
}

export async function deliver(
  event: WebhookEvent,
  config: DeliveryConfig,
  http: HttpClient,
  deadLetters: DeadLetterQueue,
): Promise<DeliveryResult> {
  try {
    const response = await http.post(event.url, JSON.stringify(event.payload), {
      headers: {
        "content-type": "application/json",
        "user-agent": config.userAgent,
        "x-hookshot-event": event.id,
      },
      timeoutMs: config.timeoutMs,
    });
    if (response.status >= 200 && response.status < 300) {
      return { delivered: true, status: response.status };
    }
    await deadLetters.push(event, `status ${response.status}`);
    return { delivered: false, status: response.status };
  } catch (error) {
    await deadLetters.push(event, (error as Error).message);
    return { delivered: false, status: null };
  }
}
