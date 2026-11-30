import { queueCanOpen } from '@tailorit/shared/autofill';
import type { AppDeps } from '../../../core/context';
import { convertForcedManualRows } from '../../autofill/agent/manual-rows';
import { ADDED_BY_AUTOFILL } from '../../ingest/types';
import { embeddedLinkOf, readEmbeddedBoardLink } from './embedded-board';
import { fetchJobPage } from './page';
import type { RecheckRead } from './recheck';
import { verdictOf, type LinkRead } from './verdict';

// v392 EMBED (SP v392 PLAN E5-b 2, 3; the owner: the server "will recognize this job real embedded greenhouse or
// embedded ashby link (not career page link)"): the re-check reads that give an embedded posting's job its board's link.
// The one-off pass (embedded-apply-pass.ts) queues each such job once for the link queue's `recheck` read (origin
// `recheck`, for that job: at its host's pace and lane, while runs are not paused):
//   2. a job Add job read from a company's page naming ?gh_jid= or ?ashby_jid= with no board then: recheck.ts reads it as
//      every week's re-check does (readPageToSharedJob, whose embedded-board read confirms the board and stores the
//      board's posting on the same job by the page's link key, the board's source outranking the page's), then
//      afterRecheckRead converts the job's forced manual queue rows (manual-rows.ts) once its Apply link opens;
//   3. a job of a career site's run (an admin's career site) whose page names one: read through its board alone
//      (recheckCareerEmbedded: jobs/add/embedded-board.ts readEmbeddedBoardLink, the company's page read as that read
//      reads it: robots.txt, the identity, opt-outs). Found: the board's posting is stored on the same job (its page's
//      link key and the ats key career runs give a remembered board's posting) with the board's link as its Apply link.
//      No board holds it, or the board says it is gone: nothing here (the career site's runs keep deciding about their
//      own job; nothing is closed); a read that failed for now is tried again as any queued read.

/** A job's live link of an admin's career site (a career-site run's: never Add job's own page source). */
const CAREER_RUN_LINK_SQL = `SELECT 1 FROM job_source_links l JOIN job_sources s ON s.id = l.source_id
  WHERE l.job_id = ? AND l.missing_since IS NULL AND s.kind = 'career_site'
    AND (s.enabled OR s.config ->> 'addedBy' IS DISTINCT FROM ?) LIMIT 1`;

/** A re-check read's state as recheck.ts answers it. */
function stateOf(read: LinkRead): RecheckRead {
  if (read.kind === 'shared') return { state: 'live' };
  if (read.kind === 'unreadable' && verdictOf(read) === 'try_later') return { state: 'later', ...(read.pause ? { until: read.pause.until } : {}) };
  return { state: 'unreadable' };
}

/**
 * Converts the job's forced manual queue rows (manual-rows.ts) when its Apply link now opens to a run: after a re-check
 * read that read the posting (`shared`). Answers how many changed.
 */
export async function afterRecheckRead(deps: Pick<AppDeps, 'db' | 'now'>, jobId: number, read: LinkRead): Promise<number> {
  if (read.kind !== 'shared') return 0;
  const job = await deps.db.one<{ apply_url: string }>('SELECT apply_url FROM jobs WHERE id = ?', [jobId]);
  if (!job || !queueCanOpen(job.apply_url)) return 0;
  return convertForcedManualRows(deps, [jobId]);
}

/**
 * Re-reads a career-site run's job whose page names an embedded board's posting through that board (see the top, 3).
 * Null for any other job or link (recheck.ts answers it as before).
 */
export async function recheckCareerEmbedded(deps: AppDeps, jobId: number, url: string): Promise<RecheckRead | null> {
  if (!embeddedLinkOf(url)) return null;
  if (!(await deps.db.one(CAREER_RUN_LINK_SQL, [jobId, ADDED_BY_AUTOFILL]))) return null;
  const embedded = await readEmbeddedBoardLink(deps, url, {}, (address) => fetchJobPage(deps, address));
  if (embedded?.kind !== 'read') return { state: 'unreadable' };
  const read = embedded.read;
  // Closed by the board: the career site's runs decide about their own job.
  if (read.kind === 'closed') return { state: 'unreadable' };
  await afterRecheckRead(deps, jobId, read);
  return stateOf(read);
}
