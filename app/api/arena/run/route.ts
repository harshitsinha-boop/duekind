import { NextResponse } from 'next/server';
import { z } from 'zod';
import { runArena } from '@/lib/duekind/arena';
import { persona } from '@/lib/duekind/personas';
import { arenaAccounts, getAccount } from '@/lib/duekind/queries';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const body = z.object({ personaId: z.string().max(40), accountId: z.string().max(20).optional(), agent: z.enum(['scripted', 'llm']) });

/** Runs one simulated call end to end (not saved – the eval suite saves the official runs). */
export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Bad request' }, { status: 400 });
  const p = persona(parsed.data.personaId);
  if (!p) return NextResponse.json({ error: 'Unknown persona' }, { status: 404 });
  const account = parsed.data.accountId ? await getAccount(parsed.data.accountId) : (await arenaAccounts(1))[0];
  if (!account) return NextResponse.json({ error: 'No accounts loaded' }, { status: 404 });
  try {
    return NextResponse.json(await runArena(account, p, parsed.data.agent));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
