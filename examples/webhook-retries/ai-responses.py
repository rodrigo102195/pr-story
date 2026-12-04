"""Writes the recorded AI responses for the webhook-retries example (ai/<stage>.json).

These responses are hand-authored exemplars of what each methodology stage should return.
They let the full pipeline run offline (tests, demos) through the fixture provider.
"""
import json
from pathlib import Path

OUT = Path(__file__).parent / "ai"
OUT.mkdir(exist_ok=True)


def ref(path, start, end, note=""):
    return {"path": path, "startLine": start, "endLine": end, "note": note}


def section(id, title, path, start, end, focus, why, how="", decisions=(), interactions="", assumptions=(), confidence="verified"):
    return {
        "id": id,
        "title": title,
        "path": path,
        "startLine": start,
        "endLine": end,
        "focus": [{"start": s, "end": e} for s, e in focus],
        "why": why,
        "how": how,
        "decisions": list(decisions),
        "interactions": interactions,
        "assumptions": list(assumptions),
        "confidence": confidence,
    }


SCHEMA = "src/config/schema.ts"
POLICY = "src/delivery/retry-policy.ts"
DELIVER = "src/delivery/deliver.ts"
DEAD = "src/delivery/dead-letter.ts"
WORKER = "src/queue/worker.ts"
QUEUE = "src/queue/job-queue.ts"
HTTP = "src/http/client.ts"
INDEX = "src/index.ts"
POLICY_TEST = "test/delivery/retry-policy.test.ts"
DELIVER_TEST = "test/delivery/deliver.test.ts"

explore = {
    "understanding": "The pull request replaces single-shot webhook delivery with a retry loop driven by a new retry policy and configuration, records attempt details in dead letters, and lets workers abort pending retries on shutdown.",
    "requests": [
        {"path": INDEX, "reason": "See how many workers run and how stop() is triggered, to judge shutdown and concurrency."},
        {"path": "src/queue/redis-queue.ts", "reason": "Find the visibility timeout of the queue implementation, which bounds how long a retrying job can stay invisible."},
        {"path": "src/storage/dead-letters.ts", "reason": "Check whether the dead-letter store persists the new attempts and lastStatus fields."},
        {"path": QUEUE, "reason": "Confirm release() semantics."},
    ],
}

analyze = {
    "objective": {
        "problem": "A single failed HTTP attempt (a 503 during a receiver deploy, a dropped connection) sends a webhook event straight to the dead-letter queue, and operators replay those events by hand.",
        "behaviorChange": "Deliveries are now retried with exponential backoff and jitter, honouring Retry-After, for transient statuses and network errors. Only after the configured number of attempts does an event reach the dead-letter queue, which now records the attempt count and last status. Workers abort pending retries on shutdown and release the job.",
        "motivation": "Stated in the description: reduce manual replays caused by transient receiver failures.",
        "prerequisites": [
            "The queue is at-least-once with a visibility timeout (job-queue.ts).",
            "Each DeliveryWorker processes one job at a time; index.ts starts four.",
            "Full-jitter backoff and the Retry-After header.",
        ],
    },
    "architecture": {
        "summary": "index.ts starts four DeliveryWorkers that pull jobs from a JobQueue and call deliver(). deliver() posts through an HttpClient and, on failure, now asks a pure retry policy what to do next; when it gives up, it writes a dead letter.",
        "components": [
            {"path": SCHEMA, "responsibility": "Typed configuration with defaults; gains delivery.retry.", "changed": True},
            {"path": POLICY, "responsibility": "Pure decision logic: whether to retry and how long to wait.", "changed": True},
            {"path": DELIVER, "responsibility": "One delivery: the attempt loop, sleeping between attempts, dead-lettering.", "changed": True},
            {"path": DEAD, "responsibility": "Stores undeliverable events with failure details.", "changed": True},
            {"path": WORKER, "responsibility": "Queue consumer; passes a shutdown signal and releases jobs on abort.", "changed": True},
            {"path": QUEUE, "responsibility": "At-least-once queue contract with visibility timeout and release().", "changed": False},
            {"path": HTTP, "responsibility": "fetch-based POST with timeout and external abort signal.", "changed": False},
            {"path": INDEX, "responsibility": "Process entry point: four workers, SIGTERM stops them.", "changed": False},
        ],
        "flows": [
            {"name": "Delivery with retries", "steps": ["worker takes a job", "deliver posts the event", "non-2xx or network error becomes an AttemptOutcome", "decideRetry returns retry with a delay or give up", "sleep, then the next attempt; or push a dead letter", "worker completes the job"]},
            {"name": "Shutdown", "steps": ["SIGTERM calls stop() on each worker", "stop() aborts the worker's signal", "the in-flight request or the pending sleep rejects", "deliver rethrows because the signal is aborted", "the worker releases the job"]},
        ],
        "conventions": ["Dependencies are injected for testability (sleep and random now join http and deadLetters).", "Configuration is validated with zod and every field has a default."],
    },
    "dependencies": [
        {"from": DELIVER, "to": POLICY, "kind": "calls", "description": "deliver asks decideRetry after every failed attempt."},
        {"from": POLICY, "to": SCHEMA, "kind": "imports", "description": "The policy reads RetryConfig."},
        {"from": DELIVER, "to": DEAD, "kind": "calls", "description": "Gives up by pushing FailureDetails."},
        {"from": WORKER, "to": DELIVER, "kind": "calls", "description": "Passes DeliveryDeps with the shutdown signal."},
        {"from": WORKER, "to": QUEUE, "kind": "calls", "description": "complete() on success or failure, release() on abort."},
        {"from": INDEX, "to": WORKER, "kind": "calls", "description": "Creates four workers and stops them on SIGTERM."},
        {"from": DELIVER, "to": HTTP, "kind": "calls", "description": "post() with the shutdown signal."},
    ],
    "readingPlan": [
        {"title": "The retry contract", "goal": "Configuration and defaults", "paths": [SCHEMA], "rationale": "Every later decision reads these fields."},
        {"title": "Deciding whether and how long to wait", "goal": "The pure policy", "paths": [POLICY], "rationale": "The loop is easy to read once its decisions are understood in isolation."},
        {"title": "The delivery loop", "goal": "Attempts, sleeping, giving up", "paths": [DELIVER, HTTP], "rationale": "Consumes the policy; the core behavior change."},
        {"title": "When retries run out", "goal": "Richer dead letters", "paths": [DEAD], "rationale": "The end state of the loop."},
        {"title": "Stopping cleanly mid-retry", "goal": "Shutdown semantics", "paths": [WORKER, QUEUE, INDEX], "rationale": "Only meaningful once the loop can wait for minutes."},
        {"title": "What the tests prove", "goal": "Evidence", "paths": [POLICY_TEST, DELIVER_TEST], "rationale": "Tests read best as confirmation of behavior already explained."},
    ],
    "openQuestions": [
        {"question": "What is the queue's visibility timeout?", "why": "A job retrying longer than it becomes visible to another worker and may be delivered twice concurrently."},
        {"question": "Do dead-letter store implementations persist the new fields?", "why": "src/storage/dead-letters.ts was not available."},
    ],
}

compose = {
    "headline": "Webhook deliveries survive transient receiver failures: retries with jittered backoff, Retry-After support, richer dead letters, and clean shutdown mid-retry.",
    "problem": "Today `deliver()` makes exactly one attempt. A receiver that returns 503 during its own deploy, or a connection reset, sends the event straight to the dead-letter queue, where an operator has to replay it by hand. Most of those failures would have succeeded seconds later.",
    "solution": "Delivery becomes a loop. After each failed attempt, a small pure function, `decideRetry`, classifies the outcome and either returns a delay (full-jitter exponential backoff, or the receiver's `Retry-After`, both capped) or gives up. Only then does the event reach the dead-letter queue, now with the attempt count and last status. Because a delivery can now wait for minutes, workers pass an abort signal so a shutdown interrupts the wait and returns the job to the queue instead of losing it.",
    "prerequisites": "Two properties of the existing system matter for this review:\n\n- The job queue is **at-least-once** with a **visibility timeout**: a job that is neither completed nor released in time is handed to another worker (`src/queue/job-queue.ts`).\n- Each `DeliveryWorker` handles **one job at a time**, and the process runs four of them (`src/index.ts`). Anything that makes a single delivery slower makes the whole pipeline slower.",
    "keyConcepts": [
        {"term": "Full-jitter backoff", "explanation": "Instead of waiting exactly `base * 2^n`, wait a random time between 0 and that value. It spreads retries from many workers so a recovering receiver is not hit by synchronized bursts."},
        {"term": "Retry-After", "explanation": "A response header in which a receiver says how long to wait, in seconds or as an HTTP date. Here it overrides the computed backoff, but never beyond `maxDelayMs`."},
        {"term": "Visibility timeout", "explanation": "How long a taken job stays hidden from other workers. Retrying for longer than this risks a second worker delivering the same event at the same time."},
    ],
    "readingGuide": "The story starts with the configuration because every later decision reads it. The retry policy comes next, on its own, since it is pure and easiest to verify in isolation; the delivery loop then reads as a consumer of those decisions. Dead letters are the loop's end state. Shutdown comes after the loop because aborting only matters once a delivery can wait for minutes. Tests come last, as evidence for behavior you have already seen.",
    "fileRoles": [
        {"path": SCHEMA, "role": "Adds `delivery.retry`: attempts, delays and retryable statuses, all with defaults."},
        {"path": POLICY, "role": "New. Pure functions that decide whether to retry and how long to wait."},
        {"path": DELIVER, "role": "Turns a single POST into an attempt loop that sleeps between attempts and dead-letters at the end."},
        {"path": DEAD, "role": "Dead letters now carry the number of attempts and the last HTTP status."},
        {"path": WORKER, "role": "Passes a shutdown signal into delivery and releases the job when a shutdown interrupts it."},
        {"path": QUEUE, "role": "Unchanged. Defines the at-least-once and visibility-timeout semantics the change relies on."},
        {"path": HTTP, "role": "Unchanged. Aborts the in-flight request when the caller's signal aborts."},
        {"path": INDEX, "role": "Unchanged. Starts four workers and stops them on SIGTERM."},
        {"path": POLICY_TEST, "role": "New. Unit tests for backoff, Retry-After parsing and retry decisions."},
        {"path": DELIVER_TEST, "role": "Rewritten for the new signature; covers recovery, Retry-After, giving up and fail-fast statuses."},
    ],
    "chapters": [
        {
            "id": "retry-contract",
            "title": "The retry contract",
            "goal": "Define what operators can tune about retries, and what happens when they tune nothing.",
            "whyHere": "Every decision in the rest of the change reads one of these four fields. Knowing their defaults and limits first makes the policy and the loop read as consumers of a contract.",
            "narrative": "Retries are configured per deployment, not per event, under `delivery.retry`. The important property for existing installations is that **nothing has to change in their configuration files**: the whole block has defaults, so an empty or old config gets five attempts, a 500 ms base delay and a 60 s cap.\n\nThe status list encodes the classification of failures. It contains the statuses that usually mean *try again later* (timeouts, throttling, gateway and availability errors) and leaves out everything that means *this request will never succeed* (400, 401, 404, 410). That list, not the policy code, is where a reviewer decides what counts as transient.",
            "fromPrevious": "",
            "toNext": "Next: the pure policy that turns these numbers into a decision after each failed attempt.",
            "sections": [
                section(
                    "retry-config-schema",
                    "Retry settings and their bounds",
                    SCHEMA, 3, 12, [(5, 8), (10, 12)],
                    "Gives operators control over how hard hookshot tries, while keeping values that would break the backoff arithmetic out of the running system.",
                    "Each field has a default and a range. The `refine` rejects a cap smaller than the base delay, which would otherwise make every delay equal to the cap.",
                    [
                        "`maxAttempts` is capped at 20 so a misconfiguration cannot keep a worker busy indefinitely.",
                        "Retryable statuses are data, not code, so an operator can add a receiver-specific status without a release.",
                        "425 (Too Early) is included alongside the usual 408, 429 and 5xx gateway statuses.",
                    ],
                    "`decideRetry` reads all four fields; `deliver` passes `config.retry` through unchanged.",
                    ["Receivers use the listed statuses with their standard meaning."],
                ),
                section(
                    "retry-config-wiring",
                    "Nesting retries under delivery, with defaults",
                    SCHEMA, 14, 18, [(17, 17)],
                    "Keeps existing configuration files valid: a config without a `retry` block still parses and gets the defaults.",
                    "`RetryConfigSchema.default({})` supplies an empty object that is then filled with each field's default, the same pattern the file already uses for `delivery` and `deadLetter`.",
                    ["Retry settings live under `delivery` rather than at the top level, next to `timeoutMs`, because they describe one delivery."],
                    "`ConfigSchema.parse({})` in the delivery tests relies on this chain to produce five attempts.",
                    ["The installed zod version fills nested defaults when `.default({})` is applied (see Uncertainties)."],
                    "inferred",
                ),
            ],
        },
        {
            "id": "retry-policy",
            "title": "Deciding whether and how long to wait",
            "goal": "Isolate every retry decision in pure functions that take the attempt outcome and return what to do next.",
            "whyHere": "The delivery loop is short because it delegates all judgment here. Reading the policy on its own first means the loop can be reviewed for control flow only.",
            "narrative": "The policy is three functions with no I/O. `AttemptOutcome` is the vocabulary between the loop and the policy: either the receiver answered with a status (and maybe a `Retry-After`), or the request failed before any answer.\n\nThe order of checks in `decideRetry` matters: the attempt limit is checked first, so even a receiver that keeps sending `Retry-After` cannot extend a delivery beyond `maxAttempts`. Network errors are always retryable; statuses are retryable only if listed.",
            "fromPrevious": "These functions read the four fields defined in the retry contract.",
            "toNext": "The delivery loop calls `decideRetry` after every failed attempt and does exactly what it says.",
            "sections": [
                section(
                    "backoff-delay",
                    "Full-jitter exponential backoff",
                    POLICY, 11, 19, [(16, 18)],
                    "Spaces retries out so a struggling receiver gets time to recover, and randomizes them so many workers retrying at once do not arrive together.",
                    "The ceiling doubles with each attempt (500 ms, 1 s, 2 s, 4 s with the defaults) up to `maxDelayMs`; the actual delay is a uniform random value below that ceiling.",
                    [
                        "Full jitter (0 to ceiling) rather than equal jitter: lower average delay and the best spreading, at the cost of occasionally retrying almost immediately.",
                        "`random` is injectable so tests can make the delay deterministic.",
                    ],
                    "Used by `decideRetry` for network errors and for retryable statuses without a usable `Retry-After`.",
                    ["`attempt` starts at 1, so the first wait uses `baseDelayMs` as its ceiling."],
                ),
                section(
                    "parse-retry-after",
                    "Reading Retry-After in both of its forms",
                    POLICY, 21, 29, [(24, 28)],
                    "Lets a throttling receiver tell hookshot exactly when to come back, which is more accurate than any computed backoff.",
                    "A numeric value is seconds; otherwise the header is parsed as an HTTP date and converted to a delay from `now`. A date in the past becomes 0, and anything unparseable is ignored.",
                    ["Invalid headers fall back to backoff instead of failing the delivery."],
                    "`deliver` reads the lower-case `retry-after` header, which `FetchHttpClient` produces.",
                    ["`Date.parse` accepts the IMF-fixdate format receivers send."],
                ),
                section(
                    "decide-retry",
                    "The decision after a failed attempt",
                    POLICY, 31, 49, [(37, 39), (43, 47)],
                    "Centralizes the rules that decide between waiting and giving up, so they can be tested without HTTP, timers or queues.",
                    "Give up when the attempt limit is reached; retry network errors with backoff; give up on statuses outside `retryOnStatus`; otherwise wait for `Retry-After` (capped) or the backoff.",
                    [
                        "The attempt limit is checked before anything else, so `Retry-After` can never extend a delivery past `maxAttempts`.",
                        "A receiver-requested delay is capped at `maxDelayMs`, so one receiver cannot park a worker for an hour.",
                        "Every network error is treated as transient; the error is not inspected.",
                    ],
                    "The returned `reason` becomes the dead letter's reason when the decision is to give up.",
                    ["Network errors are usually transient (connection resets, timeouts)."],
                ),
            ],
        },
        {
            "id": "delivery-loop",
            "title": "The delivery loop",
            "goal": "Turn one POST into a bounded sequence of attempts that ends in success or a dead letter.",
            "whyHere": "This is the behavior change itself. With the policy already understood, the loop can be read for control flow: what counts as success, what becomes an outcome, and where it waits.",
            "narrative": "The function signature changes: `http` and `deadLetters` move into a `DeliveryDeps` object together with three new optional dependencies (`sleep`, `random`, `signal`). Every caller must be updated; in this repository the only caller is the worker, covered in the shutdown chapter.\n\nInside the loop, a 2xx response returns immediately. Any other response, or any thrown error, becomes an `AttemptOutcome` for the policy, **except** when the shutdown signal has fired: then the error is rethrown so the caller can tell an interrupted delivery from a failed one.",
            "fromPrevious": "Each iteration ends by asking `decideRetry` what to do next.",
            "toNext": "When the policy gives up, the loop pushes a dead letter, which now carries more detail.",
            "sections": [
                section(
                    "delivery-deps",
                    "Dependencies become an object",
                    DELIVER, 12, 26, [(15, 15), (18, 26)],
                    "Makes room for the new collaborators (a clock-like `sleep`, a random source, a shutdown signal) without a six-argument function, and lets tests replace each one.",
                    "",
                    [
                        "`sleep` and `random` are optional with production defaults, so production callers only pass what they own.",
                        "`DeliveryResult` gains `attempts`, which callers can use for metrics.",
                    ],
                    "The worker builds this object; the tests inject `sleep` and `random` to avoid real waiting and randomness.",
                ),
                section(
                    "attempt-loop",
                    "Attempt, classify, decide, wait",
                    DELIVER, 28, 65, [(48, 56), (58, 63)],
                    "Retries transient failures in-process so that most of them never reach an operator, while keeping the loop bounded by the policy.",
                    "Each pass increments `attempt` and sends it as `x-hookshot-attempt` next to the existing event id. Success returns; failures become an outcome; the policy decides; the loop either dead-letters and returns, or sleeps and continues.",
                    [
                        "The body is serialized once, outside the loop, so every attempt sends identical bytes.",
                        "An error thrown while the signal is aborted is rethrown rather than retried or dead-lettered: shutdown is not a delivery failure.",
                        "Waiting happens inside `deliver`, so the worker stays busy with this job for the whole retry sequence.",
                    ],
                    "Calls `HttpClient.post` with the shutdown signal, `decideRetry` after each failure and `DeadLetterQueue.push` when giving up.",
                    [
                        "Receivers can deduplicate on `x-hookshot-event`, because a timed-out attempt may have been processed.",
                        "`lastStatus` keeps the most recent HTTP status; it is not reset by a later network error.",
                    ],
                ),
                section(
                    "abortable-sleep",
                    "A wait that shutdown can interrupt",
                    DELIVER, 67, 80, [(69, 77)],
                    "Without it, a worker asked to stop could sit in a 60-second backoff and delay shutdown, or be killed and lose track of the job.",
                    "The promise resolves after `ms`, or rejects with the signal's reason as soon as it aborts, clearing the timer.",
                    ["Rejecting (rather than resolving early) makes an interrupted wait propagate out of `deliver` like an aborted request."],
                    "The rejection reaches the worker's `catch`, which releases the job.",
                ),
            ],
        },
        {
            "id": "dead-letters",
            "title": "When retries run out",
            "goal": "Record enough about a failure that an operator can tell a flaky receiver from a broken one.",
            "whyHere": "A dead letter is the end state of the loop you just read; its new fields only make sense once you know what an attempt is.",
            "narrative": "The free-text reason is replaced by a `FailureDetails` record: the policy's reason, how many attempts were made, and the last HTTP status seen. The stored `DeadLetter` extends it, so the store receives the new fields without any mapping code.",
            "fromPrevious": "`deliver` builds `FailureDetails` from the attempt counter and `lastStatus`.",
            "toNext": "",
            "sections": [
                section(
                    "failure-details",
                    "A structured failure record",
                    DEAD, 3, 16, [(3, 7), (9, 12)],
                    "Gives operators the information they need to triage: five attempts ending in 503 is a different problem from one attempt ending in 410.",
                    "",
                    ["`DeadLetter` extends `FailureDetails` instead of nesting it, keeping the stored shape flat."],
                    "Every `DeadLetterStore` implementation now receives two more required fields.",
                    ["Store implementations (outside this change) persist the whole object they receive."],
                    "inferred",
                ),
                section(
                    "push-failure",
                    "Pushing a dead letter",
                    DEAD, 19, 28, [(25, 27)],
                    "Keeps the queue's interface small: one call with the event and the failure.",
                    "The details are spread into the stored entry next to the event and a timestamp from the injectable clock.",
                    [],
                    "Called only by `deliver`.",
                ),
            ],
        },
        {
            "id": "shutdown",
            "title": "Stopping cleanly mid-retry",
            "goal": "Make sure a stopping worker neither waits out a long backoff nor loses the job it was retrying.",
            "whyHere": "Before this change a delivery took at most one request timeout, so shutdown needed no special care. Now a delivery can take minutes; this chapter shows how the worker reacts.",
            "narrative": "Each worker owns an `AbortController`. `stop()` aborts it, which interrupts either the in-flight request (through `FetchHttpClient`) or the pending sleep. `deliver` rethrows in that case, and the worker releases the job so another worker can pick it up immediately instead of waiting for the visibility timeout.\n\nThe process entry point stops every worker on SIGTERM, so a deploy no longer has to choose between waiting for retries and losing them.",
            "fromPrevious": "This relies on the loop rethrowing when the signal is aborted, and on the abortable sleep.",
            "toNext": "",
            "sections": [
                section(
                    "worker-loop",
                    "Complete on outcome, release on shutdown",
                    WORKER, 19, 37, [(25, 29), (31, 35)],
                    "Distinguishes the two ways a delivery can end: with an outcome (delivered or dead-lettered), which completes the job, or interrupted by shutdown, which hands it back.",
                    "Any error from `deliver` while the worker is not stopping is rethrown, as before. An error while stopping means the delivery was interrupted, so the job is released.",
                    ["Releasing instead of completing keeps at-least-once delivery: the event will be retried by another worker."],
                    "Uses `JobQueue.complete` and `JobQueue.release`; passes the shutdown signal into `deliver`.",
                    ["`release()` is safe to call for a job that has been taken but not completed."],
                ),
                section(
                    "worker-stop",
                    "Stopping aborts pending work",
                    WORKER, 39, 42, [(41, 41)],
                    "Turns `stop()` from a flag that is noticed after the current delivery into a signal that interrupts it.",
                    "",
                    ["The controller is created once per worker (line 10), so a stopped worker stays stopped."],
                    "Called by the SIGTERM handler in `src/index.ts`.",
                ),
                section(
                    "entry-point",
                    "Four workers, stopped on SIGTERM",
                    INDEX, 14, 20, [(14, 15), (18, 20)],
                    "Shows the two facts that shape the risks of this change: concurrency is four jobs at a time, and shutdown is driven by SIGTERM.",
                    "",
                    [],
                    "Unchanged in this pull request; included because it is the only place `stop()` is called and the only place concurrency is set.",
                ),
            ],
        },
        {
            "id": "tests",
            "title": "What the tests prove",
            "goal": "Check which behaviors are pinned down by tests, and which are not.",
            "whyHere": "Tests read best as evidence for behavior you already understand.",
            "narrative": "The policy tests exercise the arithmetic and the decision table directly. The delivery tests script a sequence of responses and errors and inject a no-op `sleep`, so they verify the loop's control flow without waiting. Shutdown is not covered by any test.",
            "fromPrevious": "",
            "toNext": "",
            "sections": [
                section(
                    "policy-tests",
                    "Backoff, Retry-After and the decision table",
                    POLICY_TEST, 5, 42, [(9, 12), (29, 31), (38, 41)],
                    "Pins down the numbers a reviewer would otherwise have to compute by hand: the growth of the ceiling, the cap, and the precedence of the attempt limit.",
                    "A fixed `random` makes delays deterministic; a fixed `now` makes the HTTP-date case deterministic.",
                    [],
                    "Uses `RetryConfigSchema.parse`, so the tests also exercise the schema's defaults for unspecified fields.",
                ),
                section(
                    "deliver-harness",
                    "A scripted receiver",
                    DELIVER_TEST, 10, 22, [(12, 17), (20, 21)],
                    "Lets each test describe a receiver's behavior as a list of responses and errors, and observe sleeps without waiting.",
                    "",
                    [],
                    "Injects `sleep` and `random` through the new `DeliveryDeps`.",
                ),
                section(
                    "deliver-tests",
                    "Recovery, Retry-After and giving up",
                    DELIVER_TEST, 31, 53, [(32, 35), (44, 52)],
                    "Proves the end-to-end loop: mixed transient failures recover, `Retry-After` drives the wait, and the fifth failure produces a dead letter with full details.",
                    "",
                    [],
                    "The last test relies on the default `maxAttempts` of 5 coming from `ConfigSchema.parse({})`.",
                ),
            ],
        },
    ],
    "relationships": [
        {"from": DELIVER, "to": POLICY, "kind": "calls", "description": "Asks `decideRetry` what to do after every failed attempt."},
        {"from": POLICY, "to": SCHEMA, "kind": "imports", "description": "Reads `RetryConfig`."},
        {"from": DELIVER, "to": DEAD, "kind": "calls", "description": "Pushes `FailureDetails` when the policy gives up."},
        {"from": DELIVER, "to": HTTP, "kind": "calls", "description": "Posts each attempt with the shutdown signal."},
        {"from": WORKER, "to": DELIVER, "kind": "calls", "description": "Builds `DeliveryDeps` with the shutdown signal."},
        {"from": WORKER, "to": QUEUE, "kind": "calls", "description": "Completes jobs with an outcome; releases interrupted ones."},
        {"from": INDEX, "to": WORKER, "kind": "calls", "description": "Starts four workers and stops them on SIGTERM."},
        {"from": POLICY_TEST, "to": POLICY, "kind": "tests", "description": "Unit tests for the policy."},
        {"from": DELIVER_TEST, "to": DELIVER, "kind": "tests", "description": "Scripted-receiver tests for the loop."},
    ],
    "reviewIntentions": [
        {
            "id": "visibility-timeout",
            "question": "Can a job still be retrying when the queue's visibility timeout expires?",
            "why": "With the defaults, one delivery can take up to five 10 s request timeouts plus four waits of up to 60 s each when receivers send `Retry-After`: almost five minutes. If the queue's visibility timeout is shorter, another worker receives the same job and both deliver it concurrently. The timeout value is not visible in this change.",
            "priority": "high",
            "category": "concurrency",
            "chapterIds": ["delivery-loop", "shutdown"],
            "evidence": [ref(QUEUE, 7, 10, "Redelivery after the visibility timeout"), ref(SCHEMA, 5, 7, "Attempt and delay defaults"), ref(DELIVER, 58, 63, "The wait happens while the job is held")],
        },
        {
            "id": "receiver-idempotency",
            "question": "Are receivers prepared to see the same event more than once?",
            "why": "A request that times out may still have been processed. Retrying it delivers the event again. Receivers can deduplicate on `x-hookshot-event`; check whether that expectation is documented for integrators, and whether the new `x-hookshot-attempt` header should be mentioned.",
            "priority": "high",
            "category": "compatibility",
            "chapterIds": ["delivery-loop"],
            "evidence": [ref(DELIVER, 39, 44, "Event id and attempt headers")],
        },
        {
            "id": "worker-occupancy",
            "question": "Is it acceptable that a worker sleeps through the backoff instead of rescheduling the job?",
            "why": "Each worker handles one job at a time and the process runs four. Four receivers answering 429 with `Retry-After: 60` would hold every worker for minutes and delay all other events. Rescheduling with a delay (if the queue supports it) would free the worker.",
            "priority": "medium",
            "category": "performance",
            "chapterIds": ["delivery-loop", "shutdown"],
            "evidence": [ref(INDEX, 14, 16, "Four single-job workers"), ref(DELIVER, 63, 63, "In-process sleep")],
        },
        {
            "id": "network-errors-always-retried",
            "question": "Should every network error be retried, including ones that cannot succeed?",
            "why": "`decideRetry` retries any thrown error without inspecting it. A permanently unresolvable host or a malformed URL will consume all attempts and their backoff before reaching the dead-letter queue.",
            "priority": "medium",
            "category": "edge-case",
            "chapterIds": ["retry-policy"],
            "evidence": [ref(POLICY, 40, 42, "No classification of network errors")],
        },
        {
            "id": "dead-letter-store",
            "question": "Does every DeadLetterStore persist `attempts` and `lastStatus`?",
            "why": "The stored record gains two required fields. The store implementation is not part of this change, and tools that read dead letters (for replay, for example) may assume the old shape.",
            "priority": "medium",
            "category": "compatibility",
            "chapterIds": ["dead-letters"],
            "evidence": [ref(DEAD, 9, 16, "New required fields reach the store")],
        },
        {
            "id": "shutdown-untested",
            "question": "Is the shutdown path worth a test?",
            "why": "Releasing an interrupted job is the only thing protecting retries from being lost on deploy, and no test aborts a delivery during a request or during a sleep.",
            "priority": "medium",
            "category": "testing",
            "chapterIds": ["shutdown", "tests"],
            "evidence": [ref(WORKER, 31, 35, "Release on shutdown"), ref(DELIVER, 67, 80, "Abortable sleep")],
        },
        {
            "id": "last-status-meaning",
            "question": "Should `lastStatus` describe the final attempt?",
            "why": "`lastStatus` is only updated when a response arrives. A 503 followed by four connection resets is dead-lettered with `lastStatus: 503`, which may mislead whoever triages it.",
            "priority": "low",
            "category": "correctness",
            "chapterIds": ["delivery-loop", "dead-letters"],
            "evidence": [ref(DELIVER, 51, 56, "Updated on responses only"), ref(DELIVER, 60, 60, "Recorded in the dead letter")],
        },
    ],
    "risks": [
        {
            "id": "duplicate-concurrent-delivery",
            "title": "Concurrent duplicate deliveries if retries outlast the visibility timeout",
            "description": "A job held by a retrying worker becomes visible again after the queue's visibility timeout. A second worker would then deliver the same event while the first is still retrying.",
            "severity": "high",
            "confidence": "uncertain",
            "mitigation": "Confirm the timeout exceeds the worst-case retry duration, or extend the job's visibility while waiting.",
            "evidence": [ref(QUEUE, 7, 10), ref(DELIVER, 58, 63)],
        },
        {
            "id": "worker-starvation",
            "title": "Slow receivers can occupy every worker",
            "description": "Backoff sleeps hold a worker. With four workers, a handful of throttling receivers can delay delivery for everyone else.",
            "severity": "medium",
            "confidence": "verified",
            "mitigation": "Lower `maxDelayMs`, add workers, or reschedule failed jobs with a delay instead of sleeping.",
            "evidence": [ref(INDEX, 14, 16), ref(DELIVER, 63, 63)],
        },
    ],
    "testing": {
        "summary": "The policy is well covered by direct unit tests, and the delivery loop by scripted-receiver tests. Shutdown and configuration validation are not tested.",
        "behaviors": [
            {"behavior": "Backoff grows exponentially and respects the cap", "status": "covered", "evidence": [ref(POLICY_TEST, 8, 13)]},
            {"behavior": "Retry-After in seconds and as an HTTP date", "status": "covered", "evidence": [ref(POLICY_TEST, 21, 25), ref(DELIVER_TEST, 38, 42)]},
            {"behavior": "Non-retryable statuses fail fast", "status": "covered", "evidence": [ref(POLICY_TEST, 34, 36), ref(DELIVER_TEST, 55, 60)]},
            {"behavior": "Recovery after mixed transient failures", "status": "covered", "evidence": [ref(DELIVER_TEST, 31, 36)]},
            {"behavior": "Dead letter after the last attempt, with details", "status": "covered", "evidence": [ref(DELIVER_TEST, 44, 53)]},
            {"behavior": "Shutdown during a request or a wait releases the job", "status": "missing", "evidence": [ref(WORKER, 31, 35)]},
            {"behavior": "Configuration rejects maxDelayMs below baseDelayMs", "status": "missing", "evidence": [ref(SCHEMA, 10, 12)]},
        ],
        "gaps": [
            "No test aborts a delivery; the release path in the worker is unexercised.",
            "A `Retry-After` date in the past (which should mean no wait) is not tested.",
            "No test checks that `x-hookshot-attempt` increments.",
        ],
    },
    "uncertainties": [
        {"statement": "The queue's visibility timeout is unknown.", "kind": "unverified", "reason": "`src/queue/redis-queue.ts` was requested during analysis but was not available."},
        {"statement": "Nested defaults are filled by `RetryConfigSchema.default({})`.", "kind": "assumption", "reason": "This depends on the zod version, which is not visible; the delivery tests expecting five attempts from an empty config support it."},
        {"statement": "Should retry attempts be reported as metrics?", "kind": "question", "reason": "`src/metrics.ts` exists in the repository but this change does not touch it."},
    ],
}

verify = {
    "summary": "One statement overstates the release behavior; everything else matches the code.",
    "findings": [
        {
            "target": "section",
            "id": "worker-loop",
            "field": "how",
            "issue": "The text implies any error during shutdown is caused by the abort. If `deliver` succeeds after `stop()` was called, the job is completed, not released (worker.ts line 30); release only happens when `deliver` or `complete` throws while the signal is aborted (lines 31-35).",
            "action": "rewrite",
            "replacement": "If `deliver` throws while the worker is not stopping, the error is rethrown as before. If it throws after `stop()` (an aborted request or sleep), the job is released. A delivery that finishes after `stop()` was called is still completed normally.",
        }
    ],
}

for name, value in {"explore": explore, "analyze": analyze, "compose": compose, "verify": verify}.items():
    (OUT / f"{name}.json").write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n")
print("wrote", sorted(p.name for p in OUT.iterdir()))
