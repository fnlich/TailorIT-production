import { DAY_MS } from '@tailorit/shared';
import { ukgReadyJobUrl, ukgReadySiteOfConfig, type UkgReadySite } from '@tailorit/shared/sourcing';
import { constantsOf } from '../../../core/constants/index';
import { assertNewReadAllowed, type NewReadKind } from '../../../core/http/identity';
import { placeOfParts } from '../career/jsonld';
import type { IngestHttp } from '../http';
import { IngestError, SourceNeedsSettingError, PostingUnreadableError, SourceNotFoundError, type FetchFailure, type RawPosting } from '../types';
import { isRecord, num, records, str, type Json } from './common';
import { defineAdapter } from './define';
import { runListedReads } from './listed-reads';

// v391 NPLAT (SP v391 PLAN N-b, M-g; SP v391 EVIDENCE-2.md §3, EVIDENCE-3.md §4): a company's UKG Ready (Kronos Workforce
// Ready) careers page, on secure<n>.entertimeonline.com or secure<n>.saashr.com, read through the keyless JSON its own
// page asks for (the kind's API endpoints, on the tenant's host):
//   - the list, GET https://{host}/ta/rest/ui/recruitment/companies/%7C{company}/job-requisitions?offset={page}&size=20
//     &sort=desc&lang=en-US: `{ job_requisitions: [{ id, job_title, location {city, state, country...}, is_remote_job,
//     job_description (plain text cut to 256 characters)... }], _paging: { offset, size, total } }`. `offset` is a PAGE
//     NUMBER from 1 (0 answers page 1 again), `total` the jobs' count; at most UKGREADY_LIST_MAX jobs a run;
//   - one job, GET …/job-requisitions/{id}?showMap=1&lang=en-US: `{ id, job_title, location, is_remote_job,
//     employee_type {name}, job_preview (HTML: the company's pitch), job_description (HTML), job_requirement (HTML)... }`.
//     Its contact's name and email are never read or kept.
// Answers: a job no longer active is 400 code 40198 (closed: the platform's own sign); an id the company does not know
// is 400 code 40197 (closed only when the company's own list, read whole in the same read, does not name it: G4's rule;
// never for a job this run's list names); a company UKG Ready does not have is 410 code 410 (no such board / not found).
// Nothing names the employer (no company name in either answer): a source's companyName names it, else a run is refused
// in words (a link's read asks the person: never the company code). No date, no pay amounts.
// A run reads the list, then each new job's details as BambooHR's run reads its openings (adapters/listed-reads.ts), at
// most UKGREADY_READS_PER_RUN a run; a list read whole closes a job it no longer names after two misses (store.ts
// markMissing). The page itself (robots-disallowed) is never read; no cookie is ever sent (the page's `temp_token`,
// which carries the caller's address, is neither read nor kept).
// A source: config `{ site: "<host>/<company>", companyName? }`. A new kind of read: the identity guard first ('feed_read').

const NEW_READ: NewReadKind = 'feed_read';

/** The jobs one list page asks for (the page's own size). */
export const UKGREADY_PAGE_SIZE = 20;
/** The most of one answer read: a list page (20 jobs) or one job's details (its HTML runs to some tens of kilobytes). */
export const UKGREADY_ANSWER_MAX_BYTES = 2 * 1024 * 1024;
/** The list pages a link's read reads at most to judge an unknown job (40197): 50 pages of 20. */
export const UKGREADY_LINK_LIST_MAX = 1000;
/** UKG Ready's codes: a job no longer active, a job id it does not know, a company it does not have. */
export const UKGREADY_CLOSED_CODE = 40198;
export const UKGREADY_UNKNOWN_CODE = 40197;
export const UKGREADY_NO_COMPANY_CODE = 410;

const API = '/ta/rest/ui/recruitment/companies';
const JOB_ID = /^\d{1,15}$/;

/** A company's path part: its code after the "|" the page's own requests write as %7C. */
const companyPath = (site: UkgReadySite) => `${API}/%7C${encodeURIComponent(site.company)}/job-requisitions`;

/** One page of the company's list (pages from 1). */
export const ukgReadyListUrl = (site: UkgReadySite, page: number, size = UKGREADY_PAGE_SIZE): string =>
  `https://${site.host}${companyPath(site)}?offset=${page}&size=${size}&sort=desc&lang=en-US`;

/** One job's details (the request the careers page makes for a job). */
export const ukgReadyDetailUrl = (site: UkgReadySite, id: string): string => `https://${site.host}${companyPath(site)}/${id}?showMap=1&lang=en-US`;

/** A source's careers page, or the plain refusal for a config that names none. */
export function ukgReadySiteOfSource(config: Record<string, unknown>): UkgReadySite {
  const site = ukgReadySiteOfConfig(config);
  if (!site) {
    throw new SourceNeedsSettingError(
      'This source names no UKG Ready careers page (its host and company, such as secure5.entertimeonline.com/AcmeCo21401). Edit the source and add them.',
    );
  }
  return site;
}

/** A run's refusal of a UKG Ready source with no company name (UKG Ready's data names none). */
export const UKGREADY_NEEDS_COMPANY = "UKG Ready's job data doesn't name the company, and this source names none. Edit the source and type its Company name.";

/** The code of UKG Ready's error answer (`errors[0].code`), or null for any other answer. */
export function ukgReadyErrorCode(data: unknown): number | null {
  return isRecord(data) ? num(records(data.errors)[0]?.code) : null;
}

/** A job's id as UKG Ready writes it (a number), as text; null for none. */
const idOf = (row: Json): string | null => {
  const value = typeof row.id === 'number' && Number.isSafeInteger(row.id) ? String(row.id) : str(row.id);
  return value && JOB_ID.test(value) ? value : null;
};

/** A job's place line (its city, state and country), and Remote when the job says it is. */
function placesOf(row: Json): string[] {
  const location = isRecord(row.location) ? row.location : {};
  const place = placeOfParts(str(location.city), str(location.state), str(location.country));
  return place ? [place] : [];
}

/** A job's title, its doubled spaces made one. */
const titleOf = (row: Json): string | null => str(row.job_title)?.replace(/\s+/g, ' ').trim().slice(0, 300) || null;

/** One list row as a listing's posting (title, place, link); null without an id or a title. */
export function ukgReadyListedPosting(row: Json, site: UkgReadySite, companyName: string): RawPosting | null {
  const id = idOf(row);
  const title = titleOf(row);
  if (!id || !title) return null;
  return {
    sourceJobId: id,
    title,
    company: { name: companyName },
    url: ukgReadyJobUrl(site, id),
    locations: placesOf(row),
    workArrangement: row.is_remote_job === true ? 'remote' : null,
  };
}

/** An HTML part of a job, or null when it is empty. */
const html = (value: unknown) => {
  const text = str(value);
  return text && text.replace(/<[^>]*>|&nbsp;|\s/g, '') ? text : null;
};

/**
 * One job's details as a RawPosting of `id` (null without a title): its text (the company's pitch, the role, its
 * requirements, in that order), place, remote, and its employee type. Its contact is never read.
 */
export function ukgReadyDetailPosting(item: Json, site: UkgReadySite, id: string, companyName: string): RawPosting | null {
  const title = titleOf(item);
  if (!title) return null;
  const parts = [html(item.job_preview), html(item.job_description), html(item.job_requirement)].filter((part): part is string => Boolean(part));
  const type = isRecord(item.employee_type) ? str(item.employee_type.name) : null;
  return {
    sourceJobId: id,
    title,
    company: { name: companyName },
    descriptionHtml: parts.length > 0 ? parts.join('\n') : null,
    url: ukgReadyJobUrl(site, id),
    locations: placesOf(item),
    workArrangement: item.is_remote_job === true ? 'remote' : null,
    arrangementText: str(item.selected_loc_value_for_cp_display),
    employmentText: type,
  };
}

/** One job's read: open (its posting), closed (40198), unknown to the company (40197), or no such company (410). */
export type UkgReadyRead = { kind: 'open'; raw: RawPosting } | { kind: 'closed' } | { kind: 'unknown' } | { kind: 'no_company' };

/**
 * One job's details (at most UKGREADY_ANSWER_MAX_BYTES). Throws IngestHttpError when UKG Ready fails, RobotsRefusal never
 * (an API request), PostingUnreadableError `unavailable` for a 404 (no word on the job), IngestError for an answer that
 * is no job, another job, a redirect or another error code.
 */
export async function readUkgReadyPosting(
  http: IngestHttp,
  site: UkgReadySite,
  id: string,
  options: { companyName: string; signal?: AbortSignal },
): Promise<UkgReadyRead> {
  if (!JOB_ID.test(id)) throw new IngestError('TailorIT does not know this UKG Ready job.');
  const answer = await http.getJson(ukgReadyDetailUrl(site, id), {
    signal: options.signal,
    allow: [400, 404, 410],
    maxBytes: UKGREADY_ANSWER_MAX_BYTES,
    followRedirects: false,
  });
  const code = ukgReadyErrorCode(answer.data);
  if (answer.status === 400 && code === UKGREADY_CLOSED_CODE) return { kind: 'closed' };
  if (answer.status === 400 && code === UKGREADY_UNKNOWN_CODE) return { kind: 'unknown' };
  if (answer.status === 410) return { kind: 'no_company' };
  if (answer.status === 404) throw new PostingUnreadableError('unavailable');
  if (answer.status !== 200 || !isRecord(answer.data)) {
    throw new IngestError(`UKG Ready answered HTTP ${answer.status}${code !== null ? ` (code ${code})` : ''} instead of job ${id}.`);
  }
  if (idOf(answer.data) !== id) throw new IngestError('UKG Ready answered with another job.');
  const raw = ukgReadyDetailPosting(answer.data, site, id, options.companyName);
  if (!raw) throw new IngestError("UKG Ready's job has no title.");
  return { kind: 'open', raw };
}

/** The company's list as a run reads it: its rows by id in order, whether it is whole, and its count. */
export type UkgReadyList = { kind: 'list'; rows: ReadonlyMap<string, Json>; whole: boolean; total: number | null } | { kind: 'no_company' };

/**
 * The company's list (see the top), at most `max` jobs; the pages follow one another until `total` is read, a page is
 * empty, or `max` is reached. `no_company` when page 1 answers 404 or 410 (UKG Ready has no such company); throws
 * IngestError for any other answer that holds no list (a later page's error, a redirect, an error code: try later, and
 * nothing closes).
 */
export async function readUkgReadyList(http: IngestHttp, site: UkgReadySite, options: { max: number; signal?: AbortSignal }): Promise<UkgReadyList> {
  const rows = new Map<string, Json>();
  let total: number | null = null;
  let complete = false;
  for (let page = 1; rows.size < options.max; page += 1) {
    const answer = await http.getJson(ukgReadyListUrl(site, page), {
      signal: options.signal,
      allow: [400, 404, 410],
      maxBytes: UKGREADY_ANSWER_MAX_BYTES,
      followRedirects: false,
    });
    if ((answer.status === 404 || answer.status === 410) && page === 1) return { kind: 'no_company' };
    const list = answer.status === 200 && isRecord(answer.data) && Array.isArray(answer.data.job_requisitions) ? answer.data : null;
    if (!list) {
      const code = ukgReadyErrorCode(answer.data);
      throw new IngestError(`UKG Ready answered without the job list of "${site.company}" on ${site.host} (page ${page}, HTTP ${answer.status}${code !== null ? `, code ${code}` : ''}).`);
    }
    total = (isRecord(list._paging) ? num(list._paging.total) : null) ?? total;
    const items = records(list.job_requisitions);
    const before = rows.size;
    for (const row of items) {
      const id = idOf(row);
      if (id && !rows.has(id) && rows.size < options.max) rows.set(id, row);
    }
    if (items.length === 0 || (total !== null && page * UKGREADY_PAGE_SIZE >= total)) {
      complete = true;
      break;
    }
    // A page that names nothing new (UKG Ready answered page 1 again): the list stops here, not whole.
    if (rows.size === before) break;
  }
  return { kind: 'list', rows, whole: complete && total !== null && rows.size >= total, total };
}

export const ukgReadyAdapter = defineAdapter({
  kind: 'ukgready',
  label: 'UKG Ready careers page',
  access: 'api',
  hosts: ['*.entertimeonline.com', '*.saashr.com'],
  // The list and a job's details (API requests: the careers page itself is never read).
  robotsPaths(source) {
    try {
      const site = ukgReadySiteOfSource(source.config);
      return [`${companyPath(site)}?offset=1&size=${UKGREADY_PAGE_SIZE}&sort=desc&lang=en-US`, `${companyPath(site)}/0?showMap=1&lang=en-US`];
    } catch {
      return [];
    }
  },
  async fetch(source, ctx) {
    assertNewReadAllowed(ctx.deps, NEW_READ);
    const site = ukgReadySiteOfSource(source.config);
    const constants = constantsOf(ctx.deps);
    const runs = !ctx.listingOnly && source.id > 0;
    // UKG Ready names no employer: a run needs its source's Company name (a listing-only read stores nothing).
    const companyName = str(source.config.companyName) ?? (runs ? null : '');
    if (companyName === null) throw new SourceNeedsSettingError(UKGREADY_NEEDS_COMPANY);
    const list = await readUkgReadyList(ctx.http, site, { max: runs ? constants.get('UKGREADY_LIST_MAX') : UKGREADY_PAGE_SIZE, signal: ctx.signal });
    if (list.kind === 'no_company') throw new SourceNotFoundError(`UKG Ready has no company "${site.company}" on ${site.host}. Check the careers page's address.`);
    const failures: FetchFailure[] = [];
    const listed = new Map<string, RawPosting>();
    for (const row of list.rows.values()) {
      const posting = ukgReadyListedPosting(row, site, companyName);
      if (!posting) failures.push({ sourceJobId: idOf(row) ?? undefined, message: 'A job of the list has no id or title.' });
      else listed.set(posting.sourceJobId, posting);
    }
    ctx.log(
      `UKG Ready ${site.company} on ${site.host}: ${listed.size} jobs${list.whole ? '' : ` of ${list.total ?? 'an unknown number'} (the list was not read whole)`}.`,
    );
    return runListedReads(source, ctx, {
      label: `UKG Ready ${site.company} on ${site.host}`,
      host: site.host,
      listed,
      whole: list.whole,
      failures,
      read: async (id) => {
        const read = await readUkgReadyPosting(ctx.http, site, id, { companyName, signal: ctx.signal });
        if (read.kind === 'open') return read.raw;
        if (read.kind === 'closed') return null; // 40198: the platform's own word
        // An id the company does not know (40197) while this run's own list names it, or the company gone mid-run: no
        // word on the job (a failed read, read again next run), never closed.
        throw new IngestError(`UKG Ready did not answer job ${id}, which its list names (${read.kind === 'unknown' ? 'an unknown id' : 'no such company'}).`);
      },
      budget: runs ? constants.get('UKGREADY_READS_PER_RUN') : 0,
      recheckMs: runs ? constants.get('LISTED_POSTINGS_RECHECK_DAYS') * DAY_MS : 0,
    });
  },
});
