import { query } from './db';

export interface EvalRow {
  suite: string;
  metric: string;
  label: string;
  value: number;
  unit: string;
  target: number | null;
  passed: boolean;
  headline: boolean;
  detail: string;
  run_at: string;
}

export async function listEvals(): Promise<EvalRow[]> {
  const rows = await query<any>('SELECT * FROM eval_results ORDER BY id');
  return rows.map((r) => ({ ...r, value: Number(r.value), target: r.target === null ? null : Number(r.target), run_at: String(r.run_at) }));
}
