import { NextResponse } from 'next/server';
import { z } from 'zod';
import { markReview, NOTE_MAX, REVIEW_SIZE, reviewAccess, reviewSummary } from '@/lib/duekind/review';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const body = z.object({
  drawId: z.string().min(1).max(60),
  slot: z.number().int().min(1).max(REVIEW_SIZE),
  verdict: z.enum(['pass', 'fail']).nullable(),
  note: z.string().max(NOTE_MAX).optional(),
  passcode: z.string().max(200).optional(),
});

/** Saves a person's Pass or Fail on one transcript (or clears it with verdict null). Checked for access before anything else. */
export async function POST(req: Request) {
  const raw = (await req.json().catch(() => ({}))) as { passcode?: unknown };
  const access = reviewAccess(raw.passcode);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  const parsed = body.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: 'Bad request: choose a transcript 1–10 and pass, fail or null; a reason is at most 300 characters.' }, { status: 400 });
  const r = await markReview(parsed.data.drawId, parsed.data.slot, parsed.data.verdict, parsed.data.note ?? '');
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ item: r.item, items: r.items, summary: reviewSummary(r.items) });
}
