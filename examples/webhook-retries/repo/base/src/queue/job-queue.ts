export interface Job<T> {
  id: string;
  data: T;
  enqueuedAt: number;
}

/**
 * At-least-once queue. A job taken with next() is invisible to other workers until it is
 * completed or released; if neither happens within the visibility timeout, it is delivered again.
 */
export interface JobQueue<T> {
  next(): Promise<Job<T> | null>;
  complete(id: string, success: boolean): Promise<void>;
  /** Makes the job visible to other workers again immediately. */
  release(id: string): Promise<void>;
}
