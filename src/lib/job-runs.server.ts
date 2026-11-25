// A ledger of every scheduled and background run.
//
// A cron that quietly stops firing is the hardest failure to notice, because
// nothing errors - the cleanup simply never happens. Each run writes its outcome
// here and the health dashboard reads the latest per job, so "no run since
// Tuesday" is visible instead of invisible.

import { desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db.server";
import { jobRuns, type JobRunRow } from "@/lib/schema";

export type JobStatus = "ok" | "failed" | "skipped";

function jobId(): string {
  return `job_${crypto.randomUUID()}`;
}

/** Write one finished run. Never throws: a failed log must not fail the job. */
export async function recordJobRun(input: {
  job: string;
  status: JobStatus;
  detail?: string | null;
  durationMs?: number | null;
  startedAt: string;
}): Promise<void> {
  try {
    const db = await getDb();
    await db.insert(jobRuns).values({
      id: jobId(),
      job: input.job,
      status: input.status,
      detail: input.detail ?? null,
      durationMs: input.durationMs ?? null,
      startedAt: input.startedAt,
      finishedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error(`Could not record the ${input.job} run:`, error);
  }
}

/**
 * Run a job and record what happened.
 *
 * The work never throws into the platform: one failing sweep must not stop the
 * rest of a schedule, and the caller gets a plain answer it can log.
 */
export async function runJob(
  job: string,
  work: () => Promise<string | void>,
): Promise<{ ok: boolean; detail: string }> {
  const startedAt = new Date().toISOString();
  const started = Date.now();
  try {
    const detail = (await work()) ?? "";
    await recordJobRun({
      job,
      status: "ok",
      detail,
      durationMs: Date.now() - started,
      startedAt,
    });
    return { ok: true, detail };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "The job failed.";
    console.error(`${job} failed:`, error);
    await recordJobRun({
      job,
      status: "failed",
      detail,
      durationMs: Date.now() - started,
      startedAt,
    });
    return { ok: false, detail };
  }
}

/** The most recent run of each job, for the health dashboard. */
export async function latestJobRuns(): Promise<JobRunRow[]> {
  const db = await getDb();
  // One row per job: the newest, matched on the job name.
  return db
    .select()
    .from(jobRuns)
    .where(
      sql`${jobRuns.startedAt} = (select max(inner.started_at) from job_runs inner where inner.job = ${jobRuns.job})`,
    )
    .orderBy(desc(jobRuns.startedAt))
    .limit(50);
}

/** The recent history of one job, newest first. */
export async function recentJobRuns(job: string, limit = 10): Promise<JobRunRow[]> {
  const db = await getDb();
  return db
    .select()
    .from(jobRuns)
    .where(eq(jobRuns.job, job))
    .orderBy(desc(jobRuns.startedAt))
    .limit(limit);
}
