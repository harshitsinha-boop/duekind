/**
 * DueKind's scheduled jobs. Registered here; lib/jobs.ts runs them from the cron route (vercel.json) and from "Run now" on /automations.
 */
import { runDailyBrief, BRIEF_JOB } from './duekind/brief-job';
import type { JobDef } from './jobs';

export const APP_JOBS: JobDef[] = [
  {
    id: BRIEF_JOB,
    title: 'Daily collections brief',
    description: 'Yesterday’s calls by source, promises and ₹ promised, escalations by reason, top objections and what the guard fixed, with one AI note on what to change tomorrow. Sent to Slack and email.',
    // 03:30 UTC. Vercel Hobby runs a daily cron at some point inside that hour, which is still before the India working day starts.
    scheduleHuman: 'Every morning at about 09:00 India time (07:30 in the UAE)',
    cron: '30 3 * * *',
    run: (ctx) => runDailyBrief(ctx),
  },
];
