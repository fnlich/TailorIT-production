import { linkKey } from '@tailorit/shared';
import { WORKABLE_JOBS_BOARD, workableJobsCompanyOf, workableJobsViewUrl, workableViewId } from '@tailorit/shared/sourcing';
import { str } from '../adapters/common';
import { readWorkableAccountList, readWorkablePosting, type WorkableListedPosting } from '../adapters/workable';
import { readWorkableJobsPosting, workableJobsAdapter, type WorkableJobsRead } from '../adapters/workableJobs'; // v39 FIX-W: WorkableJobsRead
import type { IngestHttp } from '../http';
import { readSharedFeed } from './feed-cache';
import { configString } from './read-json';
import type { ApiBoardDescriptor, PostingAnswer, PostingReadOptions, PostingRef } from './types';

// v39 WORK (SP v39 PLAN W1-W3): Workable's job search (jobs.workable.com)'s API part (its shared part:
// @tailorit/shared/sourcing WORKABLE_JOBS_BOARD). A run lists a company's jobs (adapters/workableJobs.ts); a job's link
// (https://jobs.workable.com/view/<viewId>) is read from its page, a new kind of read (BOT_USER_AGENT, its lane), every
// path's (jobs/add/board-link.ts: Add job, the extension's add, MCP, imports, the link queue, Retry read):
//   - W2: the page names its company's id on Workable (company.id), which is a Workable account's uid (that account's own
//     record names it). When a Workable account source learnt that uid (adapters/workable.ts keepWorkableUid), the job is
//     looked for in that account's list (read once through the links' feed cache): the one posting of the same title
//     (its place breaking a tie) is the job, read from Workable's own API and kept under that account's source (link and
//     Apply link apply.workable.com/<account>/j/<shortcode>), the job search link kept as one of its `link` keys, so a
//     later add of it lands on the same job. No such posting, or several: it stays the job search's job. An account's
//     name is never guessed from the company's.
//   - W3: otherwise the job is the job search's, kept under its company's source (kind workable_jobs, config {company:
//     <companyViewId>, uid}), made off and waiting for an admin (board-link's markFoundByLink, as every link-made source).
// v39 FIX-W (SP v39 FIXES-39 D2; REVIEW39-beh M1, M2): W2 switches only when exactly ONE posting of the account has the
// job's title and, when the job names a place (country, region or city), that posting is listed there too (an agency's
// "via platform" job, or one the account's list lacks, is never taken for another posting of the same title); and the
// whole W2 step is best effort: any failure, 404 or 410 of the account's list or of its posting keeps the job search's
// job (W2 never closes a job the job search said is open; a stop of the read is passed on).

/** v39 WORK (SP v39 PLAN W3): the kind's recorded terms note (job_sources.terms_note, at most 1,000 characters). */
export const WORKABLE_JOBS_TERMS_NOTE =
  "2026-11-27: the owner asked TailorIT to read job links on Workable job search (jobs.workable.com) and to keep their " +
  'companies as sources. Checked that day: robots.txt allows /view/, /company/ and /api/ (it disallows /search, ' +
  '/profile and /company-login-unauthorized; its Content-Signal says search=yes, ai-input=yes, ai-train=no); a job\'s ' +
  "page and a company's page carry the site's own answer (window.jobBoard.initialState), and an unknown job is the site's " +
  '404 page. Conditions: one request at a time to jobs.workable.com (its lane), with the bot user agent (BOT_USER_AGENT); ' +
  "a run reads at most WORKABLE_JOBS_PAGES_PER_RUN pages of a company's jobs; never a search, a form, a sign-in or a " +
  "cookie; a Workable account's name is never guessed (a job becomes an account's only once that account's source " +
  "learnt the company's id).";

/** A title as compared: lower case, its spaces one. */
const titleKey = (title: string) => title.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
/** A place's part as compared (empty for none). */
const placeKey = (value: string | null | undefined) => (value ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

/** A job search job's place, as its page names it (each part null when it names none). */
export interface WorkableJobPlace {
  city: string | null;
  region?: string | null;
  country: string | null;
}

/** The parts of a place compared, the broadest first. */
const PLACE_PARTS = ['country', 'region', 'city'] as const;

/**
 * v39 FIX-W (D2): whether a listed place is the job's: the broadest part the job names (its country, else its region,
 * else its city) is the entry's too, and no part both name differs (an entry listed in a whole country, its city left
 * empty, is listed in that country's cities). A job that names no place is anywhere.
 */
function listedAt(entry: WorkableListedPosting, place: WorkableJobPlace): boolean {
  const named = PLACE_PARTS.filter((part) => placeKey(place[part]) !== '');
  if (named.length === 0) return true;
  const broadest = named[0]!;
  if (placeKey(entry[broadest]) !== placeKey(place[broadest])) return false;
  return named.every((part) => placeKey(entry[part]) === '' || placeKey(entry[part]) === placeKey(place[part]));
}

/**
 * The shortcode of the account's posting that is the job, or null (see the top; v39 FIX-W D2): exactly one posting
 * (one shortcode, listed once per place) has the job's title, and, when the job names a place, it is listed there.
 * Two postings of one title, or one listed elsewhere: none.
 */
export function matchedShortcode(listed: readonly WorkableListedPosting[], job: { title: string } & WorkableJobPlace): string | null {
  const title = titleKey(job.title);
  const byCode = new Map<string, WorkableListedPosting[]>();
  for (const entry of listed) {
    if (titleKey(entry.title) !== title) continue;
    byCode.set(entry.shortcode, [...(byCode.get(entry.shortcode) ?? []), entry]);
  }
  if (byCode.size !== 1) return null;
  const [code, entries] = [...byCode.entries()][0]!;
  return entries.some((entry) => listedAt(entry, job)) ? code : null;
}

/** The account's list, read once a while through the read's feed cache (keyed by the account). */
function accountListOf(http: IngestHttp, account: string, options: PostingReadOptions): Promise<WorkableListedPosting[] | null> {
  return readSharedFeed(options, `workable:${account}`, (signal) => readWorkableAccountList(http, account, signal));
}

/**
 * W2's step (see the top): the known account's posting that is the job search's job `read`, or null for none. Best
 * effort (v39 FIX-W D2): a failure of the account's list or of its posting (an error, a 404, a 410, a held host) is
 * null, never the job's verdict; only a stop of the read (its signal) is passed on.
 */
async function accountPostingOf(
  http: IngestHttp,
  ref: PostingRef,
  read: Extract<WorkableJobsRead, { found: true }>,
  known: { board: string; companyName: string | null },
  options: PostingReadOptions,
): Promise<PostingAnswer | null> {
  try {
    const listed = await accountListOf(http, known.board, options);
    const shortcode = listed ? matchedShortcode(listed, { title: read.raw.title, ...read.place }) : null;
    const companyName = known.companyName ?? read.company?.name ?? read.raw.company.name;
    const posting = shortcode && companyName ? await readWorkablePosting(http, known.board, shortcode, companyName, options.signal) : null;
    if (!posting) return null;
    // The job search's link names this posting too: a later add of it lands here.
    const viewKey = linkKey(workableJobsViewUrl(ref.externalId));
    return {
      found: true,
      raw: { ...posting, keys: [...(posting.keys ?? []), ...(viewKey ? [{ kind: 'link' as const, key: viewKey }] : [])] },
      kind: 'workable',
      board: known.board,
      ...(read.company ? { company: { ...read.company, name: known.companyName ? null : read.company.name } } : {}),
    };
  } catch (error) {
    if (options.signal?.aborted) throw error;
    return null;
  }
}

/** A job search job's read, W2 then W3 (see the top). */
async function workableJobsPostingOf(http: IngestHttp, ref: PostingRef, options: PostingReadOptions): Promise<PostingAnswer> {
  const named = str(options.config?.companyName);
  const read = await readWorkableJobsPosting(http, ref.externalId, { companyName: named, signal: options.signal });
  if (!read.found) return { found: false };
  const known = read.uid && options.knownAccount ? await options.knownAccount('workable', read.uid) : null;
  const switched = known ? await accountPostingOf(http, ref, read, known, options) : null; // v39 FIX-W (D2): best effort
  if (switched) return switched;
  return {
    found: true,
    raw: read.raw,
    ...(read.company ? { company: read.company } : {}),
    ...(read.board ? { board: read.board } : {}),
    ...(read.uid ? { sourceConfig: { uid: read.uid } } : {}),
  };
}

export const WORKABLE_JOBS: ApiBoardDescriptor<'workable_jobs'> = {
  board: WORKABLE_JOBS_BOARD,
  adapter: workableJobsAdapter,
  readKind: 'feed_read',
  terms: { status: 'allowed_with_conditions', url: null, note: WORKABLE_JOBS_TERMS_NOTE },
  transferKeys: ['company'],
  importable: true,
  posting: {
    refOf: ({ source, sourceJobId }) => {
      const company = workableJobsCompanyOf(configString(source.config, 'company'));
      return company && workableViewId(sourceJobId) === sourceJobId ? { kind: 'workable_jobs', board: company, externalId: sourceJobId, region: 'global' } : null;
    },
    // A job's link names no company (board ''): its page does.
    refOfLink: (read) => {
      const viewId = workableViewId(read.externalId);
      return viewId ? { kind: 'workable_jobs', board: read.board ?? '', externalId: viewId, region: 'global', page: workableJobsViewUrl(viewId) } : null;
    },
    apiUrl: (ref) => workableJobsViewUrl(ref.externalId),
    read: workableJobsPostingOf,
  },
};
