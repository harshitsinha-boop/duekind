/**
 * DueKind's scheduled jobs. Registered here; lib/jobs.ts runs them from the cron route and from "Run now" on /automations.
 * (The daily collections brief lands here in the next step.)
 */
import type { JobDef } from './jobs';

export const APP_JOBS: JobDef[] = [];
