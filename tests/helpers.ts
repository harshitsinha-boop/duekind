import { query } from '@/lib/db';
import type { AccountRow } from '@/lib/duekind/types';

/** The in-memory test database starts empty: put a fixture account in it so routes can look it up. */
export async function seedAccount(a: AccountRow): Promise<AccountRow> {
  const cols = Object.keys(a);
  await query(`INSERT INTO accounts (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) ON CONFLICT (id) DO NOTHING`, Object.values(a));
  return a;
}
