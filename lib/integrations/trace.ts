/**
 * Optional Langfuse tracing, over OpenTelemetry. A complete no-op without the three LANGFUSE_* env vars, and it never throws:
 * a slow or broken Langfuse can't break a call.
 *
 *  - A CALL is one trace. `traced({ call, ... })` opens a top-level span of that call (one turn, one tool call, the wrap-up).
 *    The trace id is derived from the call's id, so spans that arrive in separate requests (a browser call is stateless: one
 *    request per turn) still land in the same trace.
 *  - Spans opened while one is running nest under it: `traced({ name })` without `call`, `record()` for an instant, and
 *    `traceAi()` for a Gemini call.
 *  - `scoreTrace()` attaches scores to a call's trace.
 *  - `traceAi()` outside any call is a standalone generation in a trace of its own (the daily brief, setup scripts).
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomBytes } from 'node:crypto';
import type { LangfuseSpanProcessor } from '@langfuse/otel';
import { errText, langfuseLive, scrub, timedFetch } from './env';

type Sdk = typeof import('@langfuse/tracing');
type Exporter = NonNullable<ConstructorParameters<typeof LangfuseSpanProcessor>[0]>['exporter'];
interface Tracer { sdk: Sdk; flush: () => Promise<void> }

/* ------------------------------- starting up ------------------------------ */

// On globalThis so a hot reload in `next dev` doesn't start a second SDK.
const G = globalThis as typeof globalThis & { __duekindLangfuse?: Promise<Tracer | null> };
let testExporter: Exporter | undefined;
/** Set once init() has finished, so the synchronous helpers (record) can use the SDK without awaiting. */
let ready: Tracer | null = null;

/**
 * Langfuse's "environment" filter: staging and local runs stay apart from production. Langfuse only takes lowercase letters, digits,
 * hyphens and underscores, and nothing that starts with "langfuse", so a value like "Local Demo" is tidied to "local-demo".
 */
function environment(): string | undefined {
  const raw = process.env.LANGFUSE_TRACING_ENVIRONMENT?.trim() || process.env.VERCEL_ENV || '';
  const e = raw.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return e && !e.startsWith('langfuse') ? e : undefined;
}

function init(): Promise<Tracer | null> {
  if (!langfuseLive()) return Promise.resolve(null);
  G.__duekindLangfuse ??= (async () => {
    try {
      const { NodeSDK } = await import('@opentelemetry/sdk-node');
      const { LangfuseSpanProcessor } = await import('@langfuse/otel');
      // 'immediate' sends each span as it ends, so nothing waits in memory when a serverless function freezes. We send text only.
      const processor = new LangfuseSpanProcessor({ exportMode: 'immediate', mediaUploadEnabled: false, environment: environment(), ...(testExporter ? { exporter: testExporter } : {}) });
      new NodeSDK({ spanProcessors: [processor] }).start();
      const sdk = await import('@langfuse/tracing');
      return { sdk, flush: () => processor.forceFlush() };
    } catch (e) {
      console.error('[trace] Langfuse init failed:', errText(e));
      return null;
    }
  })();
  return G.__duekindLangfuse;
}

async function tracer(): Promise<Tracer | null> {
  ready = await init();
  return ready;
}

/** Test seam: hand in an in-memory exporter so spans can be read without a network. Call before the first span. */
export const __testing = {
  useExporter(e: Exporter | undefined) { testExporter = e; },
  /** Start from scratch (as if the app had just booted) until the returned function is called, which puts the running SDK back. */
  isolate(): () => void {
    const saved = { sdk: G.__duekindLangfuse, ready, exporter: testExporter };
    G.__duekindLangfuse = undefined; ready = null; testExporter = undefined;
    return () => { G.__duekindLangfuse = saved.sdk; ready = saved.ready; testExporter = saved.exporter; };
  },
};

/* --------------------------------- ids ------------------------------------ */

/** The trace id of a call: SHA-256 of its id, first 32 hex characters (the same as the SDK's createTraceId(seed)). */
export const traceIdFor = (callId: string): string => createHash('sha256').update(callId).digest('hex').slice(0, 32);

// Spans of a call hang off a parent that is never exported, which is how the SDK documents "a trace with a chosen id".
// Langfuse shows them as the roots of the trace.
const NO_PARENT_SPAN = '0123456789abcdef';
const rootOf = (traceId: string) => ({ traceId, spanId: NO_PARENT_SPAN, traceFlags: 1 });

/** Which call's trace the code that is running now belongs to (undefined outside a call, so helpers stay no-ops there). */
const scope = new AsyncLocalStorage<{ traceId: string }>();

/* ------------------------------- the API ---------------------------------- */

export type ObsType = 'span' | 'generation' | 'tool' | 'guardrail' | 'agent' | 'chain' | 'event';
export type Level = 'DEBUG' | 'DEFAULT' | 'WARNING' | 'ERROR';

/** One call = one trace. */
export interface CallRef {
  /** The call's id. The same id always means the same trace. */
  id: string;
  /** The trace's name in Langfuse. */
  name: string;
  tags?: string[];
  /** Shown on the trace. Short values only (Langfuse drops values over 200 characters). */
  metadata?: Record<string, unknown>;
}

export interface SpanPatch { input?: unknown; output?: unknown; metadata?: Record<string, unknown>; level?: Level; statusMessage?: string }
export interface Observe extends SpanPatch {
  name: string;
  type?: ObsType;
  /** Set on a call's top-level spans. Leave it out for a child: it nests under the span that is running. */
  call?: CallRef;
}
/** What the code inside a span can add to it as it learns more. A no-op when tracing is off. */
export interface LiveSpan { set(patch: SpanPatch): void }

/** The span handed to work that isn't being traced. */
export const NOOP_SPAN: LiveSpan = { set() { /* tracing is off */ } };

type StartActive = (name: string, fn: (obs: any) => unknown, opts: Record<string, unknown>) => unknown;
type StartObs = (name: string, attrs: Record<string, unknown>, opts: Record<string, unknown>) => any;

const attrsOf = (o: SpanPatch): Record<string, unknown> => {
  const a: Record<string, unknown> = {};
  if (o.input !== undefined) a.input = o.input;
  if (o.output !== undefined) a.output = o.output;
  if (o.metadata !== undefined) a.metadata = o.metadata;
  if (o.level !== undefined) a.level = o.level;
  if (o.statusMessage !== undefined) a.statusMessage = o.statusMessage;
  return a;
};

/**
 * Runs `work` inside a span and returns whatever it returns. With tracing off this is just `work()`.
 * The work always runs exactly once, and its result or error comes back unchanged: only tracing problems are swallowed.
 */
export async function traced<T>(o: Observe, work: (s: LiveSpan) => T | Promise<T>): Promise<T> {
  if (!langfuseLive()) return work(NOOP_SPAN);
  const outer = scope.getStore();
  if (!o.call && !outer) return work(NOOP_SPAN); // a child span with no call to belong to
  const t = await tracer();
  if (!t) return work(NOOP_SPAN);

  const traceId = o.call ? traceIdFor(o.call.id) : outer!.traceId;
  let done: { ok: true; value: T } | { ok: false; error: unknown } | undefined;
  const body = async (obs: any) => {
    const live: LiveSpan = { set(p) { try { obs.update(attrsOf(p)); } catch { /* tracing never breaks the app */ } } };
    try { obs.update(attrsOf(o)); } catch { /* ditto */ }
    try {
      const value = await scope.run({ traceId }, () => work(live));
      done = { ok: true, value };
      return value;
    } catch (error) {
      done = { ok: false, error };
      throw error;
    }
  };
  const start = () => (t.sdk.startActiveObservation as StartActive)(o.name, body, { asType: o.type ?? 'span', ...(o.call ? { parentSpanContext: rootOf(traceId) } : {}) });
  try {
    await (o.call ? t.sdk.propagateAttributes({ traceName: o.call.name, tags: o.call.tags, metadata: o.call.metadata }, start) : start());
  } catch { /* the work's own error is in `done`; anything else is Langfuse's */ }
  if (o.call) await later(() => t.flush());
  if (!done) return work(NOOP_SPAN); // tracing failed before the work started: do it untraced
  if (done.ok) return done.value;
  throw done.error;
}

/** An instant inside the running span (a tool call, a check). Synchronous, and a no-op outside a traced call. */
export function record(o: { name: string; type?: ObsType; input?: unknown; output?: unknown; metadata?: Record<string, unknown>; level?: Level; statusMessage?: string }): void {
  try {
    if (!ready || !langfuseLive() || !scope.getStore()) return;
    const obs = (ready.sdk.startObservation as StartObs)(o.name, attrsOf({ input: o.input, metadata: o.metadata, level: o.level, statusMessage: o.statusMessage }), { asType: o.type ?? 'tool' });
    obs.update(attrsOf({ output: o.output })).end();
  } catch { /* tracing never breaks the app */ }
}

/* --------------------------------- scores --------------------------------- */

export interface Score { name: string; value: number | string; type: 'NUMERIC' | 'BOOLEAN' | 'CATEGORICAL'; comment?: string }

/** Where Langfuse is and how to log in to it (only call this when langfuseLive()). */
function api() {
  const base = process.env.LANGFUSE_BASE_URL!.trim().replace(/\/+$/, '');
  const key = Buffer.from(`${process.env.LANGFUSE_PUBLIC_KEY!.trim()}:${process.env.LANGFUSE_SECRET_KEY!.trim()}`).toString('base64');
  return { base, auth: `Basic ${key}` };
}

/** Attaches scores to a call's trace (Langfuse's REST API, one request). Never throws. */
export async function scoreTrace(callId: string, scores: Score[]): Promise<void> {
  if (!langfuseLive() || !scores.length) return;
  await later(async () => {
    const { base, auth } = api();
    const body = scores.map((s) => ({ traceId: traceIdFor(callId), name: s.name, value: s.value, dataType: s.type, comment: s.comment?.slice(0, 500), environment: environment() }));
    const res = await timedFetch(`${base}/api/public/scores`, { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    // 202 = all accepted. 207 = some rejected: say which (Langfuse's docs: never retry it). Anything else is an error.
    if (res.status === 207) {
      const j = (await res.json().catch(() => null)) as { rejected?: number; errors?: { message?: string }[] } | null;
      console.warn(`[trace] Langfuse rejected ${j?.rejected ?? 'some'} of ${scores.length} scores:`, scrub((j?.errors ?? []).map((e) => e.message).join('; ')).slice(0, 300));
      return;
    }
    if (res.status !== 202 && res.status !== 200) throw new Error(`Langfuse scores: HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
  });
}

/* ----------------------------- AI calls (Gemini) --------------------------- */

export interface AiTrace {
  task: string;
  model: string;
  mode: string;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
  cacheHit: boolean;
  input: string;
  output: string;
}

/**
 * One Langfuse generation per AI call. Inside a traced call it is a child of the span that made it (the agent's engine span),
 * and drawn over the time the call really took. Anywhere else it is a standalone trace.
 */
export async function traceAi(a: AiTrace): Promise<void> {
  try {
    const t = await tracer();
    if (!t) return;
    const inCall = scope.getStore();
    const attrs = { model: a.model, input: scrub(a.input).slice(0, 4000), metadata: { mode: a.mode, latencyMs: a.latencyMs, cacheHit: a.cacheHit } };
    const opts = { asType: 'generation', startTime: new Date(Date.now() - Math.max(0, a.latencyMs)), ...(inCall ? {} : { parentSpanContext: rootOf(traceIdFor(`ai:${randomBytes(8).toString('hex')}`)) }) };
    const g = (t.sdk.startObservation as StartObs)(a.task, attrs, opts);
    g.update({ output: scrub(a.output).slice(0, 4000), usageDetails: { input: a.inputTokens ?? 0, output: a.outputTokens ?? 0 } }).end();
    if (!inCall) await later(() => t.flush()); // inside a call, the call's own span flushes
  } catch (e) {
    console.error('[trace] failed:', errText(e));
  }
}

/**
 * Asks Langfuse whose keys these are (the setup test uses it): resolves to the project's name, or throws with the reason in plain English.
 * Unlike a span or a score, which are sent quietly, this is the one call whose failure the person setting up needs to see.
 */
export async function langfuseProject(): Promise<string> {
  if (!langfuseLive()) throw new Error('Langfuse is not set up: LANGFUSE_PUBLIC_KEY, LANGFUSE_SECRET_KEY and LANGFUSE_BASE_URL must all be set.');
  const { base, auth } = api();
  let res: Response;
  try {
    res = await timedFetch(`${base}/api/public/projects`, { headers: { Authorization: auth } });
  } catch (e) {
    throw new Error(`Could not reach ${base}: ${errText(e)}`);
  }
  if (res.status === 401 || res.status === 403) throw new Error(`Langfuse rejected the keys (HTTP ${res.status}). Check the two keys, and that LANGFUSE_BASE_URL is the region they were made in (cloud.langfuse.com is the EU one, us.cloud.langfuse.com the US one).`);
  if (!res.ok) throw new Error(`Langfuse answered HTTP ${res.status} at ${base}. Is LANGFUSE_BASE_URL right?`);
  const j = (await res.json().catch(() => null)) as { data?: { name?: string }[] } | null;
  return j?.data?.[0]?.name ?? 'your project';
}

/* --------------------------------- plumbing -------------------------------- */

/**
 * Runs `work` after the response has gone out (Next's after()), so tracing adds nothing to what a visitor waits for and a
 * serverless function isn't frozen mid-send. Outside a request (scripts, tests) it just runs. Never throws.
 */
async function later(work: () => Promise<unknown>): Promise<void> {
  const safe = async () => { try { await work(); } catch (e) { console.error('[trace]', errText(e)); } };
  try {
    const { after } = await import('next/server');
    after(safe);
  } catch {
    await safe();
  }
}
