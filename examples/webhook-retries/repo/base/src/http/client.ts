export interface HttpResponse {
  status: number;
  /** Header names are lower-case. */
  headers: Record<string, string>;
}

export interface PostOptions {
  headers: Record<string, string>;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface HttpClient {
  post(url: string, body: string, options: PostOptions): Promise<HttpResponse>;
}

export class FetchHttpClient implements HttpClient {
  async post(url: string, body: string, options: PostOptions): Promise<HttpResponse> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs);
    options.signal?.addEventListener("abort", () => controller.abort(), { once: true });
    try {
      const response = await fetch(url, { method: "POST", body, headers: options.headers, signal: controller.signal });
      return { status: response.status, headers: Object.fromEntries(response.headers) };
    } finally {
      clearTimeout(timer);
    }
  }
}
