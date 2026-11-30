import { linkKey } from '@tailorit/shared';
import { ashbyBoard, greenhouseEmbedUrl, greenhouseToken } from '@tailorit/shared/sourcing';
import { nowIso, type AppDeps } from '../../../core/context';
import type { DailyStep } from '../../../core/feature';
import { convertForcedManualRows } from '../../autofill/agent/manual-rows';
import { registrableDomain } from '../../companies/domain';
import { ghJobIdOf } from '../../ingest/career/keys';
import { addJobKeys, ghjidKeyOf, keysOfAddress, tidyKeys } from '../../ingest/keys';
import { ADDED_BY_AUTOFILL } from '../../ingest/types';
import { projectJobs } from '../search-projection/project';
import { embeddedLinkOf } from './embedded-board';
import { queueJobLinks } from './queue';

// v392 EMBED (SP v392 PLAN E5-b; the owner, 2026-11-29: "greenhouse, or ashby embedded job should be applied by
// auto-fill extension as well. but server will recognize this job real embedded greenhouse or embedded ashby link(not
// career page link)"): the jobs TailorIT stored before v3.9.2 with a company's careers page as their Apply link, where a
// Greenhouse or Ashby board embedded in that page holds the posting, take the board's own link, so a run can open the
// form (no run opens a company's page: Prepare & Queue queued such a job `manual`). A one-off pass on a server updated in
// place, under the mark `v392:embedded-apply-links` (no migration):
//   1. A job with a live link of a Greenhouse or Ashby board source but a company's page as its Apply link (a board on the
//      company's own site read before v3.9's G6, whose source is off so no run rewrote it; a v3.8.1 company-page read)
//      gets the board's real link, rebuilt from the source's board and the posting's id with NO request: Greenhouse's
//      embed form (greenhouseEmbedUrl, G6's own rule: …/embed/job_app?for=<token>&token=<id>), Ashby's posting
//      (https://jobs.ashbyhq.com/<board>/<id>). Only a company's page changes (the job's apply_platform `site`, or
//      `greenhouse` for a company page naming ?gh_jid=): never a link on another platform. The company's page stays one
//      of the job's keys (`link`, and Greenhouse's `ghjid` when it names the id), beside the board link's (`link`, `ats`);
//      a key another job holds stays with it (counted). The job's search row is written again (projectJobs); its facts
//      follow its Apply link (job-facts: stale when its auto-apply support changed).
//   2. A job Add job read from a company's page naming ?gh_jid= or ?ashby_jid= (its live Add-job career-site link) that
//      no board holds (no live Greenhouse or Ashby link) is queued once for the existing `recheck` read
//      (queueJobLinks, for that job), which reads the page's board (embedded-board.ts readEmbeddedBoardLink) and stores
//      the board's posting on the same job, its Apply link the board's (embedded-recheck.ts).
//   3. The same for a career site's run's job (an admin's career site) whose page names one: read through its board
//      (embedded-recheck.ts recheckCareerEmbedded).
//   Then every queued, never-started `manual` row whose job a run opens now takes the mode Prepare & Queue gives today
//   (manual-rows.ts convertForcedManualRows: in TailorIT every such row was made `manual` because no run opened it); the
//   re-check reads of 2 and 3 convert their job's rows when they land.
// Open and shared jobs only for 2 and 3 (closed, superseded and a person's own jobs are not read). A database with no job
// (a new install) writes nothing. Idempotent: a job rebuilt is no company page's any more; a queued read is one open row
// per job (a pass cut short queues none twice while it waits).

/** The pass's mark (app_settings). */
export const EMBEDDED_APPLY_MARK = 'v392:embedded-apply-links';
/** Rows one statement reads. */
const PASS_BATCH = 1000;

/** Greenhouse's own hosts (adapters/greenhouse.ts onGreenhouse's): an Apply link there is the board's own. */
const ON_GREENHOUSE = String.raw`(?:^|\.)greenhouse\.io$`;
/** v392 FIX-T (DT1): Greenhouse's EU board hosts (job-boards.eu.greenhouse.io, boards.eu.greenhouse.io). */
const ON_GREENHOUSE_EU = String.raw`^(?:job-)?boards\.eu\.greenhouse\.io$`;
/** A Greenhouse posting id; an Ashby posting id. */
const GREENHOUSE_ID = /^\d{1,20}$/;
const ASHBY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The mark's value. */
export interface EmbeddedApplyMark {
  done: string;
  /** Step 1: Apply links rebuilt, by board kind, and the keys another job held. */
  rebuilt: { greenhouse: number; ashby: number };
  keysHeldElsewhere: number;
  /** Steps 2 and 3: jobs queued for one read through their board. */
  queued: { page: number; careerSite: number };
  /** Queued manual rows that now take the mode Prepare gives today. */
  converted: number;
}

/**
 * Step 1's rows: a job's first live Greenhouse or Ashby board link, where its Apply link is a company's page. v392 FIX-T
 * (SP v392 FIXES-392 DT1; REVIEW392-beh MEDIUM-1): `eu`, a Greenhouse board whose own links (its jobs' Apply links) are
 * on Greenhouse's EU host: an EU board, whose embed form is built on that host as the board's own links write it.
 */
const COMPANY_PAGE_SQL = `SELECT DISTINCT ON (j.id) j.id, j.apply_url, s.kind, s.config, l.source_job_id,
    (s.kind = 'greenhouse' AND EXISTS (SELECT 1 FROM job_source_links e JOIN jobs ej ON ej.id = e.job_id
      WHERE e.source_id = s.id AND coalesce(ej.apply_host, '') ~ CAST(? AS text))) AS eu
  FROM jobs j JOIN job_source_links l ON l.job_id = j.id JOIN job_sources s ON s.id = l.source_id
  WHERE j.id > ? AND j.superseded_by IS NULL AND l.missing_since IS NULL
    AND ((s.kind = 'greenhouse' AND j.apply_platform IN ('site', 'greenhouse') AND NOT (coalesce(j.apply_host, '') ~ CAST(? AS text)))
      OR (s.kind = 'ashby' AND j.apply_platform = 'site'))
  ORDER BY j.id, l.seq LIMIT ?`;

/** Steps 2 and 3's rows: open shared jobs of a career site whose Apply link names an embedded posting, no board holding them. */
const EMBEDDED_PAGE_SQL = `SELECT DISTINCT ON (j.id) j.id, j.apply_url, (NOT s.enabled AND s.config ->> 'addedBy' = ?) AS added
  FROM jobs j JOIN job_source_links l ON l.job_id = j.id JOIN job_sources s ON s.id = l.source_id
  WHERE j.id > ? AND j.active AND j.owner_user_id IS NULL AND j.superseded_by IS NULL
    AND l.missing_since IS NULL AND s.kind = 'career_site' AND j.apply_url ~* '[?&](gh_jid|ashby_jid)='
    AND NOT EXISTS (SELECT 1 FROM job_source_links b JOIN job_sources bs ON bs.id = b.source_id
      WHERE b.job_id = j.id AND b.missing_since IS NULL AND bs.kind IN ('greenhouse', 'ashby'))
    AND NOT EXISTS (SELECT 1 FROM job_link_queue q WHERE q.for_job_id = j.id AND q.state <> 'done')
  ORDER BY j.id, (NOT s.enabled AND s.config ->> 'addedBy' = ?) DESC, l.seq LIMIT ?`;

/** A source's config as an object (json comes back parsed; text is read). */
function configOf(value: unknown): Record<string, unknown> {
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

/**
 * The board's real link of a posting (step 1), from its source's board and its id; null when either is not of its shape.
 * v392 FIX-T (DT1): a Greenhouse EU board's (`eu`) on the EU host.
 */
export function boardApplyLink(kind: string, config: Record<string, unknown>, sourceJobId: string, eu = false): string | null {
  const id = sourceJobId.trim();
  if (kind === 'greenhouse') {
    const token = greenhouseToken(typeof config.token === 'string' ? config.token : '');
    return token && GREENHOUSE_ID.test(id) ? greenhouseEmbedUrl(token, id, eu ? 'eu.' : '') : null;
  }
  if (kind === 'ashby') {
    const board = ashbyBoard(typeof config.board === 'string' ? config.board : '');
    return board && ASHBY_ID.test(id) ? `https://jobs.ashbyhq.com/${encodeURIComponent(board)}/${id.toLowerCase()}` : null;
  }
  return null;
}

/** Step 1 (see the top): Apply links rebuilt, by kind, and the keys another job held. */
async function rebuildCompanyPages(deps: AppDeps, mark: EmbeddedApplyMark): Promise<void> {
  for (let after = 0; ; ) {
    const rows = await deps.db.all<{ id: number; apply_url: string; kind: string; config: unknown; source_job_id: string; eu: unknown }>(COMPANY_PAGE_SQL, [
      ON_GREENHOUSE_EU, // v392 FIX-T (DT1)
      after,
      ON_GREENHOUSE,
      PASS_BATCH,
    ]);
    if (rows.length === 0) return;
    after = Number(rows[rows.length - 1]!.id);
    const changes = rows
      .map((row) => {
        const posting = String(row.source_job_id).trim();
        const eu = deps.db.dialect.isTrue(row.eu); // v392 FIX-T (DT1)
        return { id: Number(row.id), before: row.apply_url, kind: row.kind, posting, url: boardApplyLink(row.kind, configOf(row.config), posting, eu) };
      })
      .filter((row): row is { id: number; before: string; kind: string; posting: string; url: string } => row.url !== null && row.url !== row.before);
    if (changes.length === 0) continue;
    await deps.db.tx(
      async (t) => {
        const done: number[] = [];
        for (const change of changes) {
          // The job's Apply link as it was read (a change since is left to its writer).
          const updated = await t.run('UPDATE jobs SET apply_url = ? WHERE id = ? AND apply_url = ?', [change.url, change.id, change.before]);
          if (updated.changes !== 1) continue;
          done.push(change.id);
          if (change.kind === 'greenhouse') mark.rebuilt.greenhouse += 1;
          else mark.rebuilt.ashby += 1;
          // The board link's keys, and the company's page kept as one (with Greenhouse's ghjid when it names the id).
          const page = linkKey(change.before);
          const domain = change.kind === 'greenhouse' && ghJobIdOf(change.before) === change.posting ? registrableDomain(change.before) : null;
          const ghjid = domain ? ghjidKeyOf(domain, change.posting) : null;
          const keys = tidyKeys([
            ...keysOfAddress(change.url),
            page ? { kind: 'link' as const, key: page } : null,
            ghjid ? { kind: 'ghjid' as const, key: ghjid } : null,
          ]);
          if ((await addJobKeys(t, change.id, keys)) !== null) mark.keysHeldElsewhere += 1;
        }
        await projectJobs(t, done);
      },
      { label: 'embedded apply links: jobs' },
    );
  }
}

/** Steps 2 and 3 (see the top): jobs queued for one read through their board, by where they came from. */
async function queueEmbeddedPages(deps: AppDeps, mark: EmbeddedApplyMark): Promise<void> {
  for (let after = 0; ; ) {
    const rows = await deps.db.all<{ id: number; apply_url: string; added: boolean }>(EMBEDDED_PAGE_SQL, [
      ADDED_BY_AUTOFILL,
      after,
      ADDED_BY_AUTOFILL,
      PASS_BATCH,
    ]);
    if (rows.length === 0) return;
    after = Number(rows[rows.length - 1]!.id);
    const due = rows.filter((row) => embeddedLinkOf(row.apply_url) !== null);
    for (const [added, part] of [
      [true, due.filter((row) => deps.db.dialect.isTrue(row.added))],
      [false, due.filter((row) => !deps.db.dialect.isTrue(row.added))],
    ] as const) {
      const queued = await queueJobLinks(
        deps,
        part.map((row) => ({ jobId: Number(row.id), url: row.apply_url })),
        'recheck',
      );
      if (added) mark.queued.page += queued;
      else mark.queued.careerSite += queued;
    }
  }
}

/** One pass (see the top): answers how many jobs it rebuilt or queued and rows it converted; nothing once marked. */
export async function embeddedApplyLinksPass(deps: AppDeps): Promise<number> {
  if (await deps.db.one('SELECT 1 FROM app_settings WHERE key = ?', [EMBEDDED_APPLY_MARK])) return 0;
  // A new install (no job) has nothing to do and writes nothing.
  if (!(await deps.db.one('SELECT 1 FROM jobs LIMIT 1'))) return 0;
  const at = nowIso(deps);
  const mark: EmbeddedApplyMark = { done: at, rebuilt: { greenhouse: 0, ashby: 0 }, keysHeldElsewhere: 0, queued: { page: 0, careerSite: 0 }, converted: 0 };
  await rebuildCompanyPages(deps, mark);
  await queueEmbeddedPages(deps, mark);
  mark.converted = await convertForcedManualRows(deps);
  await deps.db.run(
    `INSERT INTO app_settings(key, value, updated_at) VALUES (?, CAST(? AS json), ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [EMBEDDED_APPLY_MARK, JSON.stringify(mark), at],
  );
  const rebuilt = mark.rebuilt.greenhouse + mark.rebuilt.ashby;
  const queued = mark.queued.page + mark.queued.careerSite;
  if (rebuilt + queued + mark.converted > 0) {
    deps.log.info(
      `[job-links] embedded boards: ${rebuilt} Apply link(s) set to their board's (Greenhouse ${mark.rebuilt.greenhouse}, Ashby ${mark.rebuilt.ashby}), ` +
        `${queued} job(s) queued to read through their board, ${mark.converted} manual queue row(s) now auto-apply`,
    );
  }
  return rebuilt + queued + mark.converted;
}

/** The daily step (see the top): its first pass on a server updated in place does the work, then nothing. */
export const embeddedApplyLinksStep: DailyStep = { name: 'embedded-apply-links', run: embeddedApplyLinksPass };
