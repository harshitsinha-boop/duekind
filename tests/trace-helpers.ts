import type { InMemorySpanExporter, ReadableSpan } from '@opentelemetry/sdk-trace-base';

/** One exported span, in a shape that is easy to assert on: where it sits, what it is, what it shows. */
export interface S {
  name: string;
  trace: string;
  id: string;
  parent?: string;
  type?: string;
  input?: string;
  output?: string;
  meta: Record<string, unknown>;
  level?: string;
  message?: string;
  /** True for the top-level spans of a call (Langfuse marks them as the roots of the trace). */
  root: boolean;
  raw: ReadableSpan;
}

const META = 'langfuse.observation.metadata.';

/** Reads what a test's in-memory exporter has received, the way Langfuse would show it. */
export function traceReader(exporter: InMemorySpanExporter) {
  const spans = (): S[] => exporter.getFinishedSpans().map((raw) => {
    const a = raw.attributes;
    const meta: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(a)) if (k.startsWith(META)) meta[k.slice(META.length)] = JSON.parse(String(v));
    return {
      name: raw.name, trace: raw.spanContext().traceId, id: raw.spanContext().spanId, parent: raw.parentSpanContext?.spanId,
      type: a['langfuse.observation.type'] as string | undefined, input: a['langfuse.observation.input'] as string | undefined, output: a['langfuse.observation.output'] as string | undefined,
      meta, level: a['langfuse.observation.level'] as string | undefined, message: a['langfuse.observation.status_message'] as string | undefined,
      root: a['langfuse.internal.is_app_root'] === true, raw,
    };
  });
  return {
    spans,
    named: (name: string) => spans().filter((s) => s.name === name),
    childrenOf: (s: S) => spans().filter((x) => x.parent === s.id).map((x) => x.name).sort(),
    /** Everything that was exported, as one string: for "this never appears anywhere". */
    everything: () => JSON.stringify(exporter.getFinishedSpans().map((s) => s.attributes)),
  };
}

/** Langfuse stores input and output as JSON text. */
export const json = (s: string | undefined) => JSON.parse(s ?? 'null');
