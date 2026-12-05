import { timingSafeEqual } from 'node:crypto';

/** Shared-secret check for Bolna webhooks and tool calls (?token=...). */
export function tokenOk(req: Request): boolean {
  const want = process.env.BOLNA_WEBHOOK_TOKEN;
  if (!want) return false;
  const got = new URL(req.url).searchParams.get('token') ?? req.headers.get('x-duekind-token') ?? '';
  const a = Buffer.from(got); const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}
