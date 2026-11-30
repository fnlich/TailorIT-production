import { queueCanOpen } from '@tailorit/shared/autofill';
import { nowIso, type AppDeps } from '../../../core/context';

// v392 EMBED (SP v392 PLAN E5-b; the owner: embedded Greenhouse and Ashby jobs "should be applied by auto-fill extension
// as well"): a queue row Prepare & Queue made `manual` only because no run could open its job's Apply link (prepared.ts
// insertPreparedRow: run = queueCanOpen(apply_url) ? NULL : 'manual', A14) takes the mode it would get today once its
// job's Apply link is one a run opens: `run` NULL (Run auto-apply or the Queue tab takes it, as a row Prepare queues
// now). Only rows still `queued` and never started (no browser, no start, no attempt) change; a row a run took, a
// finished one and a row whose job a run still cannot open stay as they are.
//
// Telling a forced row from a chosen one: in TailorIT a queued row is `manual` for one reason alone, Prepare's insert
// when no run opens the job (A14). Nothing lets a person choose `manual` for a queued row (Mark as applied makes a
// finished row `manual`, never a queued one; the web, the MCP tools and the extension set no run). So every queued,
// never-started `manual` row is a forced one, and converts when its job now opens.
//
// Called by the one-off embedded-links pass (jobs/add/embedded-apply-pass.ts: every such row at the upgrade) and by the
// re-check read that gives an embedded posting's job its board's link (jobs/add/embedded-recheck.ts: that job's rows).

/** Rows one statement reads. */
const BATCH = 1000;

/** The queued, never-started manual rows (of `jobIds` when given, else every account's), with their job's Apply link. */
const FORCED_SQL = (jobs: boolean) => `SELECT q.id, q.seq, j.apply_url FROM autofill_agent_queue q JOIN jobs j ON j.id = q.job_id
   WHERE q.state = 'queued' AND q.run = 'manual' AND q.claimed_by IS NULL AND q.started_at IS NULL AND q.attempts = 0
     AND q.seq > ?${jobs ? ' AND q.job_id = ANY(CAST(string_to_array(?, \',\') AS bigint[]))' : ''}
   ORDER BY q.seq LIMIT ?`;

/**
 * Converts the forced manual rows (see the top) whose job a run opens now, of `jobIds` when given (else every one):
 * answers how many changed.
 */
export async function convertForcedManualRows(deps: Pick<AppDeps, 'db' | 'now'>, jobIds?: readonly number[]): Promise<number> {
  if (jobIds !== undefined && jobIds.length === 0) return 0;
  const ids = jobIds?.filter((id) => Number.isSafeInteger(id) && id > 0).join(',');
  let changed = 0;
  for (let after = 0; ; ) {
    const rows = await deps.db.all<{ id: string; seq: number; apply_url: string }>(
      FORCED_SQL(ids !== undefined),
      ids !== undefined ? [after, ids, BATCH] : [after, BATCH],
    );
    if (rows.length === 0) break;
    after = Number(rows[rows.length - 1]!.seq);
    const open = rows.filter((row) => queueCanOpen(row.apply_url)).map((row) => row.id);
    if (open.length === 0) continue;
    // The same conditions again: a row a run took or the person finished since it was read stays as it is.
    changed += (
      await deps.db.run(
        `UPDATE autofill_agent_queue SET run = NULL, updated_at = ?
         WHERE id = ANY(CAST(string_to_array(?, ',') AS text[])) AND state = 'queued' AND run = 'manual'
           AND claimed_by IS NULL AND started_at IS NULL AND attempts = 0`,
        [nowIso(deps), open.join(',')],
      )
    ).changes;
  }
  return changed;
}
