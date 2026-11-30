import { addablePosting, parseAtsUrl } from '@tailorit/shared/autofill';
import { constantsOf } from '../../../core/constants/index';
import { nowIso, type AppDeps } from '../../../core/context';
import type { DbQueries } from '../../../core/db/types';
import { assertNewReadAllowed, type NewReadKind } from '../../../core/http/identity';
import { OutboundRefusedError } from '../../../core/http/outbound';
import { WORKDAY_LIST_CEILING, WORKDAY_LIST_OFFSET_MAX, WORKDAY_LIST_PAGE_LIMIT } from '../../../core/http/post-endpoints'; // v392 WDLIST
// The one close function (core/seams re-exports it from here; a test's vi.mock of this path reaches this import too).
import { closeLink } from '../close';
import { HostHeldError, IngestHttpError, type HttpAnswer, type IngestHttp } from '../http';
import { holdOf } from '../hosts'; // v37 LANE
import { storedSourceJobId } from '../normalize';
import { IngestError, SourceNeedsSettingError, SourceNotFoundError, type AdapterContext, type FetchFailure, type RawPosting, type SourceRecord } from '../types';
import { isRecord, str } from './common';
import { defineAdapter } from './define';
import { boardOfAddress, workdaySiteConfig } from '@tailorit/shared/sourcing'; // v35 ADMIN; v38 FRAME: the board registry's reading
import { isWorkdayHost, readWorkdayPosting, WORKDAY_ANSWER_MAX_BYTES, workdayLinkPosting, workdayTenant, type WorkdayRef } from './workday';

// v30 S3: a Workday career site, a source of its own (docs/design/part2/12-job-sourcing.md §3.2, §8.1, §8.3, §11 phase 3).
// v392 WDLIST (SP v392 PLAN W; the owner, 2026-11-29: "In regards to workday job list fetch, job description fetch,
// don't rely on robots.txt"): its jobs are listed by Workday's own job list, the search its career site's page makes,
// and each is read by Workday's own posting read; neither asks robots.txt of its own, and the sitemap is read no more
// (no fallback: another way in after Workday refused the list would be a way around the refusal).
//
// A source is one career site of one tenant: config `{ host, tenant, careerSite, companyName? }` (host
// <tenant>.wd<n>.myworkdayjobs.com, its first label the tenant, or wd<n>.myworkdaysite.com with the tenant in the
// path), and `listTotal`, learnt by its runs (never typed, imported or exported: the 2,000 warning below). Its board
// alias is the tenant's (`workday:<tenant>`: companies/aliases.ts reads config.tenant, so every site of a tenant is one
// company's). Its host is the tenant's (sources.ts feedHostOf): one pace for every site of it.
//
// A run, after the identity guard (a new kind of read: BOT_USER_AGENT, assertNewReadAllowed 'feed_read'):
//   1. the site's job list (readWorkdayList): POST https://<host>/wday/cxs/<tenant>/<site>/jobs with
//      {"appliedFacets":{},"limit":20,"offset":N,"searchText":""}, the one POST TailorIT sends
//      (core/http/post-endpoints.ts), page by page from offset 0. Its `total` is page 1's (a later page may say 0). It
//      stops at the end (offset + 20 reaches the total), an empty or short page, a page that adds no new posting (a
//      tenant that pays no heed to the offset), WORKDAY_SITE_LIST_MAX postings (2,000 at most: Workday's list stops
//      there), or a stop; a 404 on page 1 is a site that is gone (SourceNotFoundError); a pause of the Workday lane, a
//      held host, a 429, 401 or 403 stops the run (as on page 1); any other failure past page 1 cuts the list short
//      (what it listed is kept). Each posting's id and address come from its `externalPath` (/job/<location>/<slug>_<id>):
//      the ids the sitemap gave before, so links made then match.
//   2. A list of 2,000 or more (its total) is said: in the run's log (Admin › Runs), on the source (config.listTotal:
//      Admin › Sources shows "Workday lists only 2,000 of its N jobs") and in discovery's log.
//   3. each posting read on its own, through the per-posting read (adapters/workday.ts readWorkdayPosting: the answer
//      capped and checked), WORKDAY_SITE_READS_PER_RUN at most, in turn: new postings (and closed ones the list names
//      again, after WORKDAY_SITE_UNLISTED_RECHECK_HOURS), then live ones the list no longer names, then listed ones not
//      read for WORKDAY_SITE_RECHECK_DAYS (so every live posting is read within the unverified window, 12 §8.3). Which
//      unlisted ones are due depends on the list: a whole list (every page read, under 2,000) makes them due at once; a
//      capped one (2,000 or more, or WORKDAY_SITE_LIST_MAX) after WORKDAY_SITE_RECHECK_DAYS, with the stale ones (past
//      the cap, absence says nothing); a list cut short, not this run.
//   4. a live answer is a posting the run stores; each link read (live or gone) gets liveness_checked_at (the unverified
//      sweep reads it); a gone answer (404/410, an error code, `posted: false`) closes its link through closeLink
//      (reason `gone`), and its job once no live link is left (12 §8.1: "Workday postings close by their reads").
// The list is never taken as complete (FetchResult.complete stays false): a posting closes only on its own read's
// positive sign, never by its absence from the list. A held host stops the reads (the run keeps what it read).
// v37 FIX-37A (SP v37 FIXES-37 E9): a run that read every posting it planned (none failed, none due left past the cap,
// v392: and a list not cut short) ends `succeeded` (FetchResult.readAll), any other `partial`.
// v37 LANE (SP v37 PLAN W4): every Workday request takes the one Workday lane (hosts.ts), and a 429 pauses it. The run
// stops at the first pause it meets (a HostHeldError, or a 429 the lane could not record), keeps what it read, and
// answers the pause's end (FetchResult.heldUntil): its next run is due after it (scheduler.ts nextScheduleOf). It never
// grinds on through its plan while Workday asks it to wait.

/** This kind's new read (core/http/identity.ts; scheduler.ts NEW_READ_KIND_OF maps the kind to it). */
const NEW_READ: NewReadKind = 'feed_read';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** A career site's name as Workday's addresses write it. */
const CAREER_SITE = /^[A-Za-z0-9_-]{1,100}$/;

/** A Workday career site as a source's config names it. */
export interface WorkdaySite {
  host: string;
  /** Lower case: the host's first label, or the path's on myworkdaysite.com. */
  tenant: string;
  /** As written (Workday reads it in any case). */
  careerSite: string;
  /** '' on a tenant's own host; /recruiting/<tenant> on myworkdaysite.com. */
  prefix: string;
  companyName: string | null;
}

/** The career site a source's config names; throws IngestError for one TailorIT does not read. */
export function workdaySiteOf(config: Record<string, unknown>): WorkdaySite {
  const host = (str(config.host) ?? '').toLowerCase();
  if (!isWorkdayHost(host)) {
    throw new SourceNeedsSettingError('This source has no Workday host (<tenant>.wd<n>.myworkdayjobs.com). Edit the source and add it.');
  }
  const careerSite = str(config.careerSite) ?? '';
  if (!CAREER_SITE.test(careerSite)) throw new SourceNeedsSettingError('This source has no Workday career site name. Edit the source and add it.');
  const shared = host.endsWith('.myworkdaysite.com');
  // The tenant is named in the config even where the host names it: the source's board alias reads it there.
  const tenant = workdayTenant(str(config.tenant) ?? '');
  if (!tenant || (!shared && host.slice(0, host.indexOf('.')) !== tenant)) {
    throw new SourceNeedsSettingError("This source has no Workday tenant, or not its host's. Edit the source and add it.");
  }
  return { host, tenant, careerSite, prefix: shared ? `/recruiting/${tenant}` : '', companyName: str(config.companyName) };
}

/**
 * v35 ADMIN (PLAN H7): the career site any page of it names (Admin › Sources › Add source, "Workday career site"): its
 * host, tenant (lower case) and site (as written), or null. A posting's page (and its apply pages) is read by the shared
 * Workday parser (@tailorit/shared/autofill addablePosting, as Add job and the extension read it); any other page of the
 * site (its home, a search, a /details or /login page, with or without a locale) by discovery's reading of a Workday
 * address (discovery/boards.ts boardOfUrl; v38 FRAME: the board registry's, @tailorit/shared/sourcing boardOfAddress). Checked as a source's config is (workdaySiteOf).
 */
export function workdaySiteOfPage(address: string): { host: string; tenant: string; careerSite: string } | null {
  const posting = addablePosting(parseAtsUrl(address));
  let config: Record<string, unknown> | null = null;
  if (posting?.kind === 'workday' && posting.workday) {
    config = { host: posting.workday.host, tenant: posting.board, careerSite: posting.workday.site };
  } else {
    const board = boardOfAddress(address);
    if (board?.kind === 'workday_site') config = workdaySiteConfig(board.name);
  }
  if (!config) return null;
  try {
    const site = workdaySiteOf(config);
    return { host: site.host, tenant: site.tenant, careerSite: site.careerSite };
  } catch {
    return null;
  }
}

/**
 * The posting an address names when it is one of this tenant's on this host (any of its career sites when `anySite`,
 * else this one), with the read's parts; null otherwise.
 */
export function workdaySiteRef(address: string, site: WorkdaySite, anySite = false): WorkdayRef | null {
  // v392 WDLIST: a posting the list names without a location (/job/<slug>_<id>) is read as Add job reads one
  // (workday.ts workdayLinkPosting); the shared parser reads located ones.
  const posting = addablePosting(parseAtsUrl(address)) ?? workdayLinkPosting(address);
  if (posting?.kind !== 'workday' || !posting.workday) return null;
  if (posting.workday.host !== site.host || posting.board !== site.tenant) return null;
  if (!anySite && posting.workday.site.toLowerCase() !== site.careerSite.toLowerCase()) return null;
  return { ...posting.workday, tenant: site.tenant, reqId: posting.externalId };
}

/** A posting's title as its address's slug writes it ("Senior-Engineer--Platform_R123" -> "Senior Engineer Platform"). */
function titleOfSlug(posting: string): string {
  let slug = posting.slice(0, posting.lastIndexOf('_'));
  try {
    slug = decodeURIComponent(slug);
  } catch {
    /* kept as written */
  }
  return slug.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim() || posting;
}

// v392 WDLIST (SP v392 PLAN W-c) ------------------------------------------------------------------- Workday's job list

/** A posting's `externalPath` in the list: /job/[<location>/]<slug>_<id> (its page under the site, as Workday writes it). */
const EXTERNAL_PATH = /^\/job\/(?:[^/?#]+\/)?[^/?#]+_[^/?#_]+$/;

/** The site's job list (the one allowed POST: core/http/post-endpoints.ts). */
export const workdayListUrl = (site: WorkdaySite) =>
  `https://${site.host}/wday/cxs/${encodeURIComponent(site.tenant)}/${encodeURIComponent(site.careerSite)}/jobs`;

/** The list's body for the page at `offset` (the owner's: no facet, no search words, 20 a page). */
export const workdayListBody = (offset: number) => ({ appliedFacets: {}, limit: WORKDAY_LIST_PAGE_LIMIT, offset, searchText: '' });

/** One posting the list names: the read's parts, its title and its page. */
export interface WorkdayListed {
  ref: WorkdayRef;
  title: string;
  url: string;
}

/**
 * How much of the site the list gave: `whole`, every page to its end, under 2,000 postings; `capped`, Workday's list
 * names 2,000 or more (it stops at 2,000) or the run's WORKDAY_SITE_LIST_MAX was reached; `cut_short`, a page failed
 * past page 1, a page added nothing new, or the pages gave fewer postings than the list's total.
 */
export type WorkdayListState = 'whole' | 'capped' | 'cut_short';

/** A site's list, read (readWorkdayList). */
export interface WorkdayList {
  /** The postings it names, by their stored ids, in its order. */
  listed: Map<string, WorkdayListed>;
  /** The list's own count of the site's open postings, as page 1 gave it (null: none given). */
  total: number | null;
  /** Pages read. */
  pages: number;
  /** Postings it named whose address TailorIT does not read (another site's, an address that is none). */
  foreign: number;
  state: WorkdayListState;
  /** Why it was cut short (a page's failure, in words), or null. */
  cutShort: string | null;
}

/** Failures that stop the run wherever they come (Workday asked TailorIT to wait or refused it: never a way around). */
function stopsTheRun(error: unknown): boolean {
  if (error instanceof HostHeldError || error instanceof OutboundRefusedError) return true;
  return error instanceof IngestHttpError && (error.status === 401 || error.status === 403 || error.status === 429);
}

/** A list page's postings and total, or null when the answer is no list page. */
function listPageOf(answer: HttpAnswer): { total: number | null; postings: unknown[] } | null {
  if (!isRecord(answer.data) || !Array.isArray(answer.data.jobPostings)) return null;
  const total = answer.data.total;
  return { total: typeof total === 'number' && Number.isSafeInteger(total) && total >= 0 ? total : null, postings: answer.data.jobPostings };
}

/** A listed posting's read and page, when its externalPath is one of this site's postings; null otherwise. */
function listedOf(site: WorkdaySite, item: unknown): WorkdayListed | null {
  const path = isRecord(item) ? str(item.externalPath) : null;
  if (!path || !EXTERNAL_PATH.test(path)) return null;
  const url = `https://${site.host}${site.prefix}/${site.careerSite}${path}`;
  const ref = workdaySiteRef(url, site);
  if (!ref) return null;
  return { ref, title: (isRecord(item) ? str(item.title) : null) ?? titleOfSlug(ref.posting), url };
}

/**
 * The site's job list, read page by page (see the top): at most `max` postings (WORKDAY_SITE_LIST_MAX, never past
 * Workday's 2,000), page 1 alone when `firstPageOnly` (the admin's Test, discovery's check). Throws SourceNotFoundError
 * when page 1 answers 404 (no such site), IngestError when page 1 is no list, and any failure of page 1 as it is; past
 * page 1, a stop (a held host or a paused lane, a 429, 401 or 403, a refused request) is thrown as it is, and any other
 * failure cuts the list short.
 */
export async function readWorkdayList(
  http: IngestHttp,
  site: WorkdaySite,
  options: { max: number; signal?: AbortSignal; firstPageOnly?: boolean },
): Promise<WorkdayList> {
  if (!http.postJson) throw new IngestError("This client sends no POST, so it cannot read Workday's job list.");
  const url = workdayListUrl(site);
  const max = workdayListReadCap(options.max); // v392 FIX-T (DT3): the one cap, as the warning names it
  const listed = new Map<string, WorkdayListed>();
  let total: number | null = null;
  let foreign = 0;
  let pages = 0;
  let cutShort: string | null = null;
  /** Why the paging ended. */
  let ended: 'end' | 'short' | 'empty' | 'first' | 'repeat' | 'max' | 'failed' = 'end';
  for (let offset = 0; ; offset += WORKDAY_LIST_PAGE_LIMIT) {
    if (options.signal?.aborted) throw new IngestError('The run was stopped before it finished.');
    let answer: HttpAnswer;
    try {
      answer = await http.postJson(url, workdayListBody(offset), {
        signal: options.signal,
        allow: offset === 0 ? [404] : [],
        maxBytes: WORKDAY_ANSWER_MAX_BYTES,
      });
    } catch (error) {
      if (offset === 0 || options.signal?.aborted || stopsTheRun(error)) throw error;
      cutShort = messageOf(error);
      ended = 'failed';
      break;
    }
    if (offset === 0 && answer.status === 404) {
      // v392 FIX-T (SP v392 FIXES-392 DT4; REVIEW392-ux L6): with the next step, as Oracle's sister error says it.
      throw new SourceNotFoundError(`Workday has no career site "${site.careerSite}" on ${site.host}. Check the site's address.`);
    }
    const page = listPageOf(answer);
    if (!page) {
      if (offset === 0) throw new IngestError("Workday's job list answered without its jobs.");
      cutShort = `page ${pages + 1} answered without its jobs`;
      ended = 'failed';
      break;
    }
    pages += 1;
    // The total is page 1's: a later page may answer 0.
    if (offset === 0) total = page.total;
    let added = 0;
    for (const item of page.postings) {
      if (listed.size >= max) break;
      const found = listedOf(site, item);
      if (!found) {
        foreign += 1;
        continue;
      }
      const id = storedSourceJobId(found.ref.reqId);
      if (listed.has(id)) continue;
      listed.set(id, found);
      added += 1;
    }
    if (page.postings.length === 0) ended = 'empty';
    else if (page.postings.length < WORKDAY_LIST_PAGE_LIMIT) ended = 'short';
    else if (total !== null && total > 0 && offset + WORKDAY_LIST_PAGE_LIMIT >= total) ended = 'end';
    else if (options.firstPageOnly) ended = 'first';
    else if (added === 0) ended = 'repeat';
    else if (listed.size >= max || offset + WORKDAY_LIST_PAGE_LIMIT >= max || offset + WORKDAY_LIST_PAGE_LIMIT > WORKDAY_LIST_OFFSET_MAX) ended = 'max';
    else continue;
    break;
  }
  const state: WorkdayListState =
    ended === 'failed' || ended === 'repeat' || ended === 'first'
      ? 'cut_short'
      : (total ?? 0) >= WORKDAY_LIST_CEILING || (total !== null && total > max) || ended === 'max'
        ? 'capped'
        : total !== null && total > 0 && listed.size + foreign < total
          ? 'cut_short'
          : 'whole';
  return { listed, total, pages, foreign, state, cutShort };
}

/** "2,345". */
const countText = (n: number) => n.toLocaleString('en-US');

/**
 * v392 FIX-T (SP v392 FIXES-392 DT3; REVIEW392-ux L1): the most postings a run's list reads: WORKDAY_SITE_LIST_MAX (an
 * admin's 20..2,000), never under one page nor past Workday's 2,000.
 */
export function workdayListReadCap(max: number): number {
  return Math.min(Math.max(Math.trunc(max) || WORKDAY_LIST_CEILING, WORKDAY_LIST_PAGE_LIMIT), WORKDAY_LIST_CEILING);
}

/**
 * The owner's warning ("The list tops out around 2,000 jobs. Warn when total >= 2000"), for the run's log, the admin's
 * Test and discovery's log: null under 2,000 (or no total). v392 FIX-T (DT3; REVIEW392-ux L1): "TailorIT reads the
 * first N" names the run's real cap (`max`: WORKDAY_SITE_LIST_MAX, workdayListReadCap), not a fixed 2,000.
 */
export function workdayListWarning(site: Pick<WorkdaySite, 'tenant' | 'careerSite'>, total: number | null, max: number): string | null {
  if (total === null || total < WORKDAY_LIST_CEILING) return null;
  return (
    `Workday lists ${countText(total)} jobs on ${site.tenant}/${site.careerSite}, but its list stops at ${countText(WORKDAY_LIST_CEILING)}: ` +
    `TailorIT reads the first ${countText(workdayListReadCap(max))}, and a job past them is added only from its own link.`
  );
}

/**
 * v392 FIX-T (SP v392 FIXES-392 DT3; REVIEW392-ux L7): a list cut short, in the run's log: one plain sentence, its cause
 * the failure's first clause ("acme.wd5.myworkdayjobs.com answered HTTP 500"), never a sentence in brackets.
 */
export function workdayCutShortLine(cutShort: string | null): string {
  const cause = (cutShort ?? '').split(/[;.](?:\s|$)/)[0]!.trim();
  return `The list was cut short${cause ? ` because ${cause}` : ''}, so its new and stale postings are read and those it did not name wait for a whole list.`;
}

/**
 * Keeps the list's total on the source (config.listTotal, learnt: never typed, imported or exported) when it is 2,000 or
 * more, for Admin › Sources' "Workday lists only 2,000 of its N jobs"; drops it once the list is under 2,000 again. Not
 * written when unchanged, nor when page 1 gave no total. Not a settings change (updated_at stays).
 */
export async function keepWorkdayListTotal(db: DbQueries, source: Pick<SourceRecord, 'id' | 'config'>, total: number | null): Promise<void> {
  if (total === null || source.id <= 0) return;
  const kept = typeof source.config.listTotal === 'number' ? source.config.listTotal : null;
  const next = total >= WORKDAY_LIST_CEILING ? total : null;
  if (next === kept) return;
  if (next === null) {
    await db.run(`UPDATE job_sources SET config = config - 'listTotal' WHERE id = ? AND kind = 'workday_site'`, [source.id]);
  } else {
    await db.run(`UPDATE job_sources SET config = jsonb_set(config, '{listTotal}', to_jsonb(CAST(? AS integer))) WHERE id = ? AND kind = 'workday_site'`, [
      next,
      source.id,
    ]);
  }
}
// end v392 WDLIST

/** One of the source's links as the run reads it. */
interface KnownLink {
  source_job_id: string;
  job_id: number;
  live: boolean;
  /** When it was last read or seen: its first sighting, its last liveness read, its close (the latest of them). */
  read_at: string;
  apply_url: string | null;
}

/** A posting this run reads: its id as links keep it, the read's parts, its link when the source has one. */
interface Planned {
  id: string;
  ref: WorkdayRef;
  link: KnownLink | null;
}

type RunDeps = Pick<AppDeps, 'db'>;

/**
 * The source's links a run plans with, the longest unread first: every live one, and the closed ones the list names
 * again (planWorkdayReads reads no other closed link). A link's job address only where the plan reads it: a live link
 * the list no longer names.
 *
 * v30 FIX-PERF (PG-LOAD PGL-11): it read every link the source ever had, closed ones included (they are never
 * deleted), each with its job, sorted: 52,761 links for the largest Workday source at mix B's size (13,605 of them
 * live), 652 ms a run and growing every month. Now the live links on idx_jsl_live, and each listed posting's closed
 * link by the primary key (one probe each: LIMIT 1 keeps the planner from joining the source's whole history).
 */
async function knownLinks(deps: RunDeps, sourceId: number, listed: readonly string[]): Promise<KnownLink[]> {
  const db = deps.db;
  return db.all<KnownLink>(
    `WITH listed AS MATERIALIZED (SELECT value AS id FROM ${db.dialect.jsonEach('@listed')})
     SELECT k.source_job_id, k.job_id, k.live, k.read_at, k.apply_url FROM (
       SELECT l.source_job_id, l.job_id, true AS live, GREATEST(l.first_seen_at, l.liveness_checked_at) AS read_at,
         CASE WHEN l.source_job_id IN (SELECT id FROM listed) THEN NULL
              ELSE (SELECT j.apply_url FROM jobs j WHERE j.id = l.job_id) END AS apply_url
       FROM job_source_links l
       WHERE l.source_id = @sourceId AND l.missing_since IS NULL
       UNION ALL
       SELECT c.source_job_id, c.job_id, false, c.read_at, NULL
       FROM listed CROSS JOIN LATERAL (
         SELECT l.source_job_id, l.job_id, GREATEST(l.first_seen_at, l.liveness_checked_at, l.missing_since) AS read_at
         FROM job_source_links l
         WHERE l.source_id = @sourceId AND l.source_job_id = listed.id AND l.missing_since IS NOT NULL
         LIMIT 1) c
     ) k
     ORDER BY k.read_at, k.source_job_id`,
    { sourceId, listed: JSON.stringify(listed) },
  );
}

/** How long a planned read waits (planWorkdayReads). */
export interface WorkdayPlanOptions {
  now: number;
  budget: number;
  /** A listed live posting is read again after this long (WORKDAY_SITE_RECHECK_DAYS). */
  recheckMs: number;
  /** A live posting the list no longer names is read again after this long (Infinity: not this run). */
  unlistedMs: number;
  /**
   * v392 WDLIST: a closed posting the list names again is read again after this long (WORKDAY_SITE_UNLISTED_RECHECK_HOURS);
   * absent, `unlistedMs` (as before v3.9.2).
   */
  relistedMs?: number;
  /**
   * v392 WDLIST: the unlisted ones are planned with the stale listed ones, the longest unread first (a capped list: past
   * its 2,000, absence says nothing), not before them.
   */
  unlistedAsStale?: boolean;
}

/**
 * Which postings this run reads (see the top), at most `budget`: new ones in the list's order (and closed ones it names
 * again), then live ones the list no longer names, then listed ones read too long ago (each group the longest unread
 * first). Answers the plan and the live links it could not read again (no Workday address of this tenant on their job).
 */
export function planWorkdayReads(
  listed: ReadonlyMap<string, WorkdayRef>,
  known: readonly KnownLink[],
  site: WorkdaySite,
  options: WorkdayPlanOptions,
): { plan: Planned[]; unreadable: number; left: number } {
  const byId = new Map(known.map((link) => [link.source_job_id, link]));
  const due = (link: KnownLink, wait: number) => options.now - Date.parse(link.read_at) >= wait;
  const relistedMs = options.relistedMs ?? options.unlistedMs;
  const fresh: Planned[] = [];
  for (const [id, ref] of listed) {
    const link = byId.get(id) ?? null;
    if (!link) fresh.push({ id, ref, link });
    else if (!link.live && due(link, relistedMs)) fresh.push({ id, ref, link });
  }
  const unlisted: Planned[] = [];
  const stale: Planned[] = [];
  let unreadable = 0;
  for (const link of known) {
    if (!link.live) continue;
    const ref = listed.get(link.source_job_id);
    if (ref) {
      if (due(link, options.recheckMs)) stale.push({ id: link.source_job_id, ref, link });
      continue;
    }
    if (!due(link, options.unlistedMs)) continue;
    const own = link.apply_url ? workdaySiteRef(link.apply_url, site, true) : null;
    if (own && storedSourceJobId(own.reqId).toLowerCase() === link.source_job_id.toLowerCase()) {
      (options.unlistedAsStale ? stale : unlisted).push({ id: link.source_job_id, ref: own, link });
    } else {
      unreadable += 1;
    }
  }
  const reads = [...fresh, ...unlisted, ...stale];
  const budget = Math.max(0, options.budget);
  // v37 FIX-37A (E9): `left`, the due postings past the budget (later runs read them).
  return { plan: reads.slice(0, budget), unreadable, left: Math.max(0, reads.length - budget) };
}

/** A read's failure as a sentence. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** v392 WDLIST (W-c): the waits of a run's unlisted postings, by how much of the site its list gave. */
function unlistedWaits(state: WorkdayListState, recheckMs: number): Pick<WorkdayPlanOptions, 'unlistedMs' | 'unlistedAsStale'> {
  if (state === 'whole') return { unlistedMs: 0 }; // a whole list: an unlisted posting is due at once (its own read decides)
  if (state === 'capped') return { unlistedMs: recheckMs, unlistedAsStale: true }; // past the 2,000, absence says nothing
  return { unlistedMs: Number.POSITIVE_INFINITY }; // cut short: not this run
}

/** v392 WDLIST: the list's line in the run's log. */
function listLine(site: WorkdaySite, list: WorkdayList, max: number, firstPageOnly: boolean): string {
  const named = list.total !== null ? `its list names ${countText(list.total)} jobs` : 'its list names no total';
  const read = firstPageOnly
    ? `page 1 read (${list.listed.size} postings)`
    : `${list.listed.size} postings read from ${list.pages} ${list.pages === 1 ? 'page' : 'pages'}`;
  const skipped = list.foreign ? ` (${list.foreign} other addresses skipped)` : '';
  const capped =
    !firstPageOnly && list.state === 'capped' && (list.total ?? 0) < WORKDAY_LIST_CEILING
      ? `; WORKDAY_SITE_LIST_MAX (${countText(max)}) ends a run's list`
      : '';
  return `Workday site ${site.tenant}/${site.careerSite}: ${named}; ${read}${skipped}${capped}.`;
}

export const workdaySiteAdapter = defineAdapter({
  kind: 'workday_site',
  label: 'Workday career site',
  access: 'page',
  hosts: ['*.myworkdayjobs.com', '*.myworkdaysite.com'],
  // v392 INT: no robotsPaths: every Workday source is `not_applicable` (ROBOTS2, SP v392 PLAN R-c), read by no verdict.
  async fetch(source, ctx: AdapterContext) {
    assertNewReadAllowed(ctx.deps, NEW_READ);
    const site = workdaySiteOf(source.config);
    const signal = ctx.signal;
    const deps = ctx.deps;
    const constants = constantsOf(deps);
    // v392 WDLIST (W-e): the admin's Test and discovery's check (they store nothing) read page 1 alone: one POST.
    const listingOnly = ctx.listingOnly === true || source.id <= 0;
    const max = constants.get('WORKDAY_SITE_LIST_MAX');
    // 1. The site's job list (v392 WDLIST: Workday's own, page by page).
    const list = await readWorkdayList(ctx.http, site, { max, signal, firstPageOnly: listingOnly });
    ctx.log(listLine(site, list, max, listingOnly));
    // 2. v392 WDLIST (W-d): a list of 2,000 or more, said.
    const warning = workdayListWarning(site, list.total, max); // v392 FIX-T (DT3): the real cap
    if (warning) ctx.log(warning);

    // The admin's Test and discovery's check: the first page alone, titles from the list.
    if (listingOnly) {
      const postings: RawPosting[] = [...list.listed.values()].map((posting) => ({
        sourceJobId: posting.ref.reqId,
        title: posting.title,
        company: { name: site.companyName ?? site.tenant },
        url: posting.url,
      }));
      return { postings, complete: false, failures: [], listTotal: list.total, ...(warning ? { warning } : {}) };
    }
    await keepWorkdayListTotal(deps.db, source, list.total);
    if (list.state === 'cut_short') ctx.log(workdayCutShortLine(list.cutShort)); // v392 FIX-T (DT3): one plain sentence

    // 3. Each planned posting read on its own.
    const listed = new Map([...list.listed].map(([id, posting]) => [id, posting.ref]));
    const known = await knownLinks(deps, source.id, [...listed.keys()]);
    const recheckMs = constants.get('WORKDAY_SITE_RECHECK_DAYS') * DAY;
    const { plan, unreadable, left } = planWorkdayReads(listed, known, site, {
      now: deps.now().getTime(),
      budget: constants.get('WORKDAY_SITE_READS_PER_RUN'),
      recheckMs,
      relistedMs: constants.get('WORKDAY_SITE_UNLISTED_RECHECK_HOURS') * HOUR,
      ...unlistedWaits(list.state, recheckMs),
    });
    const postings: RawPosting[] = [];
    const failures: FetchFailure[] = [];
    const checked: string[] = [];
    const gone: KnownLink[] = [];
    let goneUnstored = 0;
    let read = 0;
    let stopped: string | null = null;
    let heldUntil: string | null = null; // v37 LANE (W4)
    for (const item of plan) {
      if (signal.aborted) throw new IngestError('The run was stopped before it finished.');
      read += 1;
      try {
        const answer = await readWorkdayPosting(ctx.http, item.ref, site.companyName, signal);
        if (item.link) checked.push(item.id);
        if (answer.found) postings.push(answer.raw);
        else if (item.link?.live) gone.push(item.link);
        else goneUnstored += 1;
      } catch (error) {
        if (signal.aborted) throw error;
        const rateLimited = error instanceof IngestHttpError && !(error instanceof HostHeldError) && error.status === 429;
        // v392 WDLIST: Workday asks no robots.txt of its own any more (v3.9.1 stopped here on an unreadable one).
        if (error instanceof HostHeldError || rateLimited) {
          if (!rateLimited) read -= 1;
          stopped = messageOf(error);
          // v37 LANE (W4): the pause's end, for the next run (a 429 the lane did not record: the lane's or host's hold, if any).
          if (error instanceof HostHeldError) heldUntil = error.until;
          else if (rateLimited) heldUntil = (await holdOf(deps.db, site.host, nowIso(deps)))?.until ?? null;
          break;
        }
        failures.push({ sourceJobId: item.ref.reqId, message: `Posting ${item.ref.reqId}: ${messageOf(error)}` });
      }
    }

    // 4. The links read get their liveness time; the gone ones close (their jobs once no live link is left).
    // v31 RUNS: a run paused (or stopped) once its postings were read closes nothing (its next run reads them again).
    if (signal.aborted) throw new IngestError('The run was stopped before it finished.');
    const at = nowIso(deps);
    if (checked.length > 0) {
      await deps.db.run(
        `UPDATE job_source_links SET liveness_checked_at = CAST(? AS timestamptz)
         WHERE source_id = ? AND source_job_id IN (SELECT value FROM ${deps.db.dialect.jsonEach('?')})`,
        [at, source.id, JSON.stringify(checked)],
      );
    }
    let jobsClosed = 0;
    if (gone.length > 0) {
      await deps.db.tx(
        async (t) => {
          for (const link of gone) {
            const closed = await closeLink(deps, t, {
              jobId: link.job_id,
              link: { sourceId: source.id, sourceJobId: link.source_job_id },
              reason: 'gone',
              at,
            });
            if (closed.jobClosed) jobsClosed += 1;
          }
        },
        { label: 'workday site: postings gone' },
      );
    }
    ctx.log(
      `Read ${read} of ${plan.length} planned postings: ${postings.length} live, ${gone.length} gone (${jobsClosed} jobs closed)` +
        `${goneUnstored ? `, ${goneUnstored} new ones already gone` : ''}${failures.length ? `, ${failures.length} failed` : ''}.`,
    );
    if (unreadable) ctx.log(`${unreadable} live postings the list no longer names have no Workday address to read them by.`);
    if (stopped) ctx.log(`The reads stopped early: ${stopped}`);
    if (left) ctx.log(`${left} more postings are due: later runs read them.`); // v37 FIX-37A (E9)
    // v37 FIX-37A (E9): every planned posting read, none failed and none left for later: the run succeeded (the list
    // still closes nothing by its absence). v392 WDLIST: and the list was not cut short (a capped one may succeed: its
    // warning is no failure).
    const readAll = !stopped && failures.length === 0 && left === 0 && read === plan.length && list.state !== 'cut_short';
    return {
      postings,
      complete: false,
      failures,
      closedByRead: jobsClosed,
      ...(readAll ? { readAll: true } : {}),
      ...(heldUntil ? { heldUntil } : {}),
    };
  },
});
