import { BOARD_DESCRIPTORS, isPlatformBoard, type BoardDescriptor } from '@tailorit/shared/sourcing'; // v392 ROBOTS2: isPlatformBoard
import { nowIso, type AppDeps } from '../../../core/context';
import type { DailyStep } from '../../../core/feature';
import { queueJobLinks } from './queue';

// v391 ROBOTS (SP v391 PLAN R0, R-i; the owner, 2026-11-27: a job platform's API is requested without robots.txt, its
// pages still obey it): a link TailorIT could not read because a platform's robots.txt said no kept its Couldn't verify
// note with reason `robots` ("Blocks robots": no Retry read). Where the platform's kind now reads such a job through its
// API alone (readsApiOnly), its robots.txt is no longer asked, so this one-off pass, on a server updated in place,
// re-opens those notes, once per platform:
//   - the notes with reason `robots` on the link hosts (a descriptor's `hosts`) of every kind that reads its API alone
//     (isApiOnlyBoard: never Workday's, which obeys robots.txt, nor a never-read platform's, which is still never read)
//     that no earlier pass did (the mark's list) become `unavailable` (try later: Retry read shown again);
//   - a person's own job of each is queued for one read (job_link_queue, origin `recheck` for that job: the queue reads it
//     as its Retry read reads it, at its host's pace and lane, while runs are not paused, a read that fails for now tried
//     again as any queued read). A job an admin import holds keeps its note (now `unavailable`) for an admin's Retry read.
// Career sites, a company's own pages, a platform's pages and Workday keep producing `robots`; `robots` stays a
// badge with no Retry read (Admin › Review NO_RETRY_BADGES). Done, the pass writes app_settings `v391:robots-verifications`
// with the platforms it did and what it re-opened; a platform that leaves the never-read rule later is done at the next
// pass (its kind is not on the list). Idempotent: a note re-opened is `robots` no more, a queued read is queued once.
// v392 ROBOTS2 (SP v392 PLAN R-e; the owner, 2026-11-29: no robots.txt for any ATS platform): the pass widens to every
// read kind with hosts of its own (isPlatformBoard, not never-read): Workday's two kinds, iCIMS, BambooHR, Teamtailor and
// every kind that reads pages, under the same mark (its kinds list: the 17 kinds v3.9.1 did are not done again; the
// others are done at the next pass). Only career sites, a company's own pages and Bullhorn's portals (a company's site)
// produce `robots` now. Links still waiting in the queue need nothing: they are read without robots.txt when due.

/** The pass's mark (app_settings). */
export const ROBOTS_PASS_MARK = 'v391:robots-verifications';
/** Notes one statement re-opens. */
const PASS_BATCH = 1000;

/** The mark's value. */
interface RobotsPassMark {
  /** The board kinds whose notes were re-opened. */
  kinds: string[];
  /** Notes re-opened, and reads queued, over every pass. */
  reopened: number;
  queued: number;
  at: string;
}

/**
 * The board kinds whose `robots` notes the pass re-opens, with their link hosts' pattern: v392 ROBOTS2 (R-e): every kind
 * TailorIT reads on hosts of its own (isPlatformBoard, not never-read), in the registry's order.
 */
export function robotsPassBoards(): Array<{ kind: string; hosts: string }> {
  return (BOARD_DESCRIPTORS as readonly BoardDescriptor[])
    .filter((board) => isPlatformBoard(board) && !board.neverRead)
    .map((board) => ({ kind: board.kind, hosts: board.hosts! }));
}

async function readMark(deps: Pick<AppDeps, 'db'>): Promise<RobotsPassMark | null> {
  const row = await deps.db.one<{ value: unknown }>('SELECT value FROM app_settings WHERE key = ?', [ROBOTS_PASS_MARK]);
  const value = typeof row?.value === 'string' ? (JSON.parse(row.value) as unknown) : row?.value;
  if (!value || typeof value !== 'object' || !Array.isArray((value as RobotsPassMark).kinds)) return null;
  return value as RobotsPassMark;
}

/** One pass (see the top): answers how many notes it re-opened. */
export async function reopenRobotsNotes(deps: AppDeps): Promise<number> {
  const mark = await readMark(deps);
  const done = new Set(mark?.kinds ?? []);
  const boards = robotsPassBoards().filter((board) => !done.has(board.kind));
  if (boards.length === 0) return 0;
  const pattern = boards.map((board) => `(?:${board.hosts})`).join('|');
  let reopened = 0;
  let queued = 0;
  for (let after = 0; ; ) {
    const rows = await deps.db.all<{ job_id: number; url: string; owner: string | null }>(
      `SELECT v.job_id, v.url, j.owner_user_id AS owner FROM job_verifications v JOIN jobs j ON j.id = v.job_id
       WHERE v.reason = 'robots' AND v.job_id > ? AND v.host ~ CAST(? AS text) ORDER BY v.job_id LIMIT ?`,
      [after, pattern, PASS_BATCH],
    );
    if (rows.length === 0) break;
    after = Number(rows[rows.length - 1]!.job_id);
    // The reads first (a pass cut short before its update queues them again: one open row per link and job), then the notes.
    queued += await queueJobLinks(
      deps,
      rows.filter((row) => row.owner !== null).map((row) => ({ jobId: Number(row.job_id), url: row.url })),
      'recheck',
    );
    reopened += (
      await deps.db.run(
        `UPDATE job_verifications SET reason = 'unavailable', checked_at = CAST(? AS timestamptz)
         WHERE reason = 'robots' AND job_id = ANY(CAST(string_to_array(?, ',') AS bigint[]))`,
        [nowIso(deps), rows.map((row) => row.job_id).join(',')],
      )
    ).changes;
  }
  const value: RobotsPassMark = {
    kinds: [...done, ...boards.map((board) => board.kind)],
    reopened: (mark?.reopened ?? 0) + reopened,
    queued: (mark?.queued ?? 0) + queued,
    at: nowIso(deps),
  };
  await deps.db.run(
    `INSERT INTO app_settings(key, value, updated_at) VALUES (?, CAST(? AS json), ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [ROBOTS_PASS_MARK, JSON.stringify(value), value.at],
  );
  if (reopened > 0) deps.log.info(`[job-links] robots: ${reopened} Couldn't verify notes on job platforms re-opened, ${queued} queued to read again`);
  return reopened;
}

/** The daily step (see the top): its first pass on a server is the start's. */
export const robotsNotesStep: DailyStep = { name: 'robots-notes', run: reopenRobotsNotes };
