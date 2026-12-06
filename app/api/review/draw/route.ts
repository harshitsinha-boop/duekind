import { NextResponse } from 'next/server';
import { errText } from '@/lib/integrations/env';
import { drawReviewSet, NoAccountsError, reviewAccess, reviewSummary } from '@/lib/duekind/review';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * Draws a new set of ten transcripts for the hand-check, with the scripted bot (instant and free: it needs no AI key). A set with the AI
 * agent is drawn from a terminal, `npm run review:draw -- llm`, because ten AI calls don't fit in a 30-second serverless function.
 */
export async function POST(req: Request) {
  const { passcode } = (await req.json().catch(() => ({}))) as { passcode?: string };
  const access = reviewAccess(passcode);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    const items = await drawReviewSet('scripted');
    return NextResponse.json({ items, summary: reviewSummary(items) });
  } catch (e) {
    if (e instanceof NoAccountsError) return NextResponse.json({ error: 'No accounts are loaded yet. Load the demo data first.', needsData: true }, { status: 404 });
    return NextResponse.json({ error: errText(e) }, { status: 500 });
  }
}
