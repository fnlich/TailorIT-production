import { DAY_MS, type JobVerifyReason } from '@tailorit/shared';
import { boardHostOf, boardUrlOf, isolvedHireBoardUrl, isolvedHireJobUrl, isolvedHirePostingOf, isolvedHireSite } from '@tailorit/shared/sourcing';
import { constantsOf } from '../../../core/constants/index';
import { assertNewReadAllowed, type NewReadKind } from '../../../core/http/identity';
import type { CompanyFacts } from '../boards/types';
import { jobPostingOf, jsonLdBlocksOf } from '../career/jsonld';
import type { IngestHttp } from '../http';
import { storedSourceJobId } from '../normalize';
import { IngestError, SourceNeedsSettingError, SourceNotFoundError, type FetchFailure, type RawPosting } from '../types';
import { isRecord, records, str, type Json } from './common';
import { defineAdapter } from './define';
import { runListedReads } from './listed-reads';
import { jsonLiteralAfter } from './page-data';
import { readPage, REDIRECT_STATUSES } from './page-boards';

// v391 MORE-B (SP v391 PLAN M-e, M-g "MORE-B", R0; SP v391 EVIDENCE-3.md §8): a company's isolved Hire site (ApplicantPro)
// as a source, <company>.isolvedhire.com or <company>.applicantpro.com (config `{ site, companyName? }`).
//   - The board page, /jobs/ (a page: robots.txt asked first; it allows /jobs), names the site's number and its list's
//     display settings in the script that mounts its job list (`componentData: { organizationId : <n>, domainId : <n>,
//     getParams : {…}, domainName : "isolvedhire.com", subdomainName : "<company>" }`), and the employer's name
//     (`courierCurrentRouteData = {"organization_name": …}`). The settings are display flags (the place's column, its
//     title...), never a key; `isInternal` is always sent 0 (internal jobs are never read). An unknown company's pages
//     redirect to notset.php (never followed): no such site.
//   - The list, GET /core/jobs/<domainId>?getParams=<the settings as JSON> (the job list API: no robots.txt):
//     `{ success: true, data: { jobs: [...], jobCount } }`, every open job without its text (id, title, city, state,
//     jobLocation, workplaceType, employmentType, orgTitle (its department), startDateRef "Nov 10, 2026", jobUrl); no
//     paging: whole when it holds jobCount jobs (more than none).
//   - Each posting's page, /jobs/<id> (a page: robots.txt asked first), carries one JSON-LD JobPosting: its HTML text,
//     its place, its employer (hiringOrganization.name) and its date written "2026-11-10 00:00:00" (no zone, not ISO:
//     read as that day, never in the server's own zone; validThrough, written "2031-11-10 00:00:00T23:59", the platform's
//     default end, is never read as one). A gone or unknown posting's page answers 404 ("Job Not Found").
// A run reads the board page, the list, then each job's page for its text (adapters/listed-reads.ts), at most
// ISOLVEDHIRE_READS_PER_RUN a run. A link is read from its page alone (the list has no text). The company's name: the
// source's Company name, else the site's or the posting's own employer; else none (a link asks the person; a run is
// refused in words). A new kind of read: the identity guard first ('feed_read'). No cookie is ever sent back.

const NEW_READ: NewReadKind = 'feed_read';

/** The most of the list read (38 jobs ran to 26 kB): 8 MB. */
export const ISOLVEDHIRE_LIST_MAX_BYTES = 8 * 1024 * 1024;

/** A run refused for want of the company's name (SP v391 PLAN M-e: never the host's). */
export const ISOLVEDHIRE_NEEDS_COMPANY =
  "The isolved Hire site doesn't name its employer. Edit the source and type its Company name, then run it again.";

/** A posting's id. */
const JOB_ID = /^\d{1,12}$/;
/** A site's number (domainId). */
const DOMAIN_ID = /^\d{1,12}$/;

/** The site a source's config names (its host, lower case), or IngestError. */
export function isolvedHireSiteOf(config: Record<string, unknown>): string {
  const site = isolvedHireSite(str(config.site) ?? '');
  if (!site) throw new SourceNeedsSettingError('This source has no isolved Hire site (<company>.isolvedhire.com). Edit the source and add it.');
  return site;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** A calendar day as an ISO time at its start (UTC), or null when it is no day. */
function dayOf(year: number, month: number, day: number): string | null {
  const ms = Date.UTC(year, month - 1, day);
  const date = new Date(ms);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString() : null;
}

/**
 * The day an isolved Hire date names, as an ISO time at its start (UTC): "2026-11-10 00:00:00" (JSON-LD's datePosted),
 * "2026-11-10", or "Nov 10, 2026" (the list's startDateRef); null for anything else. Never read in the server's own
 * zone (the platform writes none).
 */
export function isolvedHireDateOf(value: unknown): string | null {
  const text = str(value);
  if (!text) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?)?$/.exec(text);
  if (iso) return dayOf(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const written = /^([A-Za-z]{3})[a-z]*\.? (\d{1,2}), (\d{4})$/.exec(text);
  const month = written ? MONTHS.indexOf(written[1]!.toLowerCase()) + 1 : 0;
  return written && month > 0 ? dayOf(Number(written[3]), month, Number(written[2])) : null;
}

/** What a site's board page names: its number, its list's settings and its employer. */
export interface IsolvedHireBoard {
  domainId: string;
  getParams: Json;
  organizationName: string | null;
}

/** The script that mounts the site's job list (from its 'JobListings' component on), or null. */
function jobListingsScript(html: string): string | null {
  const at = html.search(/['"]JobListings['"]/);
  return at < 0 ? null : html.slice(at, at + 64 * 1024);
}

/** A site's board page (see the top), or null when it names no job list. */
export function isolvedHireBoardOf(html: string): IsolvedHireBoard | null {
  const script = jobListingsScript(html);
  if (!script) return null;
  const domainId = /\bdomainId\s*:\s*(\d{1,12})\b/.exec(script)?.[1];
  const marker = /\bgetParams\s*:\s*(?=\{)/.exec(script)?.[0];
  const params = marker ? jsonLiteralAfter(script, marker) : null;
  if (!domainId || !DOMAIN_ID.test(domainId) || !isRecord(params)) return null;
  const routeMarker = /\bcourierCurrentRouteData\s*=\s*(?=\{)/.exec(html)?.[0];
  const route = routeMarker ? jsonLiteralAfter(html, routeMarker) : null;
  // Internal jobs are never read, whatever the page's settings say.
  return { domainId, getParams: { ...params, isInternal: 0 }, organizationName: isRecord(route) ? str(route.organization_name) : null };
}

/** A site's list address: /core/jobs/<domainId> with its settings as JSON. */
export const isolvedHireListUrl = (site: string, board: Pick<IsolvedHireBoard, 'domainId' | 'getParams'>) =>
  `https://${site}/core/jobs/${board.domainId}?getParams=${encodeURIComponent(JSON.stringify(board.getParams))}`;

/** Whether a redirect leads to the platform's "no such site" page (notset.php on its own hosts). */
function isNotSet(location: string | null): boolean {
  const url = location ? boardUrlOf(location) : null;
  return Boolean(url && /\.(?:isolvedhire|applicantpro)\.com$/.test(boardHostOf(url)) && /^\/notset\.php$/i.test(url.pathname));
}

/** A site's board page, read: its list's settings, or `gone` (no such site: a 404, a 410 or the notset.php redirect). */
export type IsolvedHireBoardRead = { kind: 'board'; board: IsolvedHireBoard } | { kind: 'gone' };

/** Reads a site's board page (never following a redirect). Throws IngestHttpError when the site fails. */
export async function readIsolvedHireBoard(http: IngestHttp, site: string, signal?: AbortSignal): Promise<IsolvedHireBoardRead> {
  const answer = await readPage(http, isolvedHireBoardUrl(site), { signal, allow: [404, 410], followRedirects: false });
  if (answer.status === 404 || answer.status === 410 || (REDIRECT_STATUSES.includes(answer.status) && isNotSet(answer.location))) return { kind: 'gone' };
  if (REDIRECT_STATUSES.includes(answer.status)) throw new IngestError("isolved Hire sent the site's job list elsewhere: TailorIT tries again later.");
  const board = isolvedHireBoardOf(answer.html);
  if (!board) throw new IngestError("The site's job list page names no job list.");
  return { kind: 'board', board };
}

/** One job of a site's list as a RawPosting (no text: its page has it); null with no id or title. */
export function isolvedHireListedOf(job: Json, site: string, companyName: string): RawPosting | null {
  const id = str(job.id);
  const title = str(job.title);
  if (!id || !JOB_ID.test(id) || !title) return null;
  const place = str(job.jobLocation) ?? ([str(job.city), str(job.stateName) ?? str(job.abbreviation)].filter(Boolean).join(', ') || null);
  return {
    sourceJobId: id,
    title,
    company: { name: companyName },
    url: isolvedHireJobUrl(site, id),
    locations: place ? [place] : [],
    arrangementText: str(job.workplaceType),
    employmentText: str(job.employmentType),
    department: str(job.orgTitle),
    postedAt: isolvedHireDateOf(job.startDateRef),
  };
}

/** A site's list: its jobs by id (in its order, no text), whether it is whole, its failures. */
export function isolvedHireListOf(data: unknown, site: string, companyName: string): { listed: Map<string, RawPosting>; whole: boolean; failures: FetchFailure[] } {
  if (!isRecord(data) || data.success !== true || !isRecord(data.data) || !Array.isArray(data.data.jobs)) {
    throw new IngestError("isolved Hire answered without the site's job list.");
  }
  const listed = new Map<string, RawPosting>();
  const failures: FetchFailure[] = [];
  const jobs = records(data.data.jobs);
  for (const job of jobs) {
    const posting = isolvedHireListedOf(job, site, companyName);
    if (!posting) {
      failures.push({ ...(str(job.id) ? { sourceJobId: str(job.id)! } : {}), message: 'A listed job has no id or title.' });
      continue;
    }
    if (!listed.has(storedSourceJobId(posting.sourceJobId))) listed.set(storedSourceJobId(posting.sourceJobId), posting);
  }
  const count = data.data.jobCount;
  // No paging: the whole list when it holds jobCount jobs (and some: an empty answer closes nothing).
  const whole = typeof count === 'number' && count > 0 && count === data.data.jobs.length;
  return { listed, whole, failures };
}

/** Reads a site's list (an API request). Throws IngestHttpError when the site fails, IngestError when it holds no list. */
export async function readIsolvedHireList(http: IngestHttp, site: string, board: IsolvedHireBoard, companyName: string, signal?: AbortSignal) {
  const answer = await http.getJson(isolvedHireListUrl(site, board), {
    signal,
    maxBytes: ISOLVEDHIRE_LIST_MAX_BYTES,
    allowRedirectHost: (host) => host === site,
  });
  return isolvedHireListOf(answer.data, site, companyName);
}

/** The JSON-LD JobPosting nodes of a page (top level or in a @graph). */
function jobPostingNodes(html: string): Json[] {
  const nodes: Json[] = [];
  for (const block of jsonLdBlocksOf(html)) {
    for (const item of Array.isArray(block) ? block : [block]) {
      if (!isRecord(item)) continue;
      const graph = Array.isArray(item['@graph']) ? item['@graph'].filter(isRecord) : [];
      for (const node of [item, ...graph]) {
        const types = (Array.isArray(node['@type']) ? node['@type'] : [node['@type']]).map((type) => String(type ?? '').replace(/^https?:\/\/schema\.org\//i, ''));
        if (types.includes('JobPosting')) nodes.push(node);
      }
    }
  }
  return nodes;
}

/** The posting id a JobPosting names (identifier.sameAs / .value, or its url's /jobs/<id>), or null. */
function postingIdOf(node: Json): string | null {
  const identifier = isRecord(node.identifier) ? (str(node.identifier.sameAs) ?? str(node.identifier.value)) : null;
  if (identifier && JOB_ID.test(identifier)) return identifier;
  const url = str(node.url) ? boardUrlOf(str(node.url)!) : null;
  return url ? (isolvedHirePostingOf(url)?.id ?? null) : null;
}

/** What a posting's page says: its posting, and its company's facts. */
export interface IsolvedHirePage {
  raw: RawPosting;
  company: CompanyFacts;
}

/** A posting's page (its JSON-LD JobPosting) as the posting `id` of `site`; null when it holds none. */
export function isolvedHirePageOf(html: string, site: string, id: string, companyName: string | null): IsolvedHirePage | null {
  const node = jobPostingNodes(html)[0];
  const posting = node ? jobPostingOf(node) : null;
  if (!node || !posting) return null;
  const named = postingIdOf(node);
  if (named && named !== id) throw new IngestError('isolved Hire answered with another posting.');
  const employer = posting.hiringOrganization?.name ?? null;
  return {
    raw: {
      sourceJobId: id,
      title: posting.title,
      company: { name: companyName ?? employer ?? '' },
      descriptionHtml: posting.descriptionHtml,
      url: isolvedHireJobUrl(site, id),
      locations: posting.remote && posting.locations.length === 0 ? ['Remote'] : posting.locations,
      employmentText: posting.employmentText,
      // Read as the day it names (see the top); its validThrough is never an end.
      postedAt: isolvedHireDateOf(node.datePosted),
    },
    // Its sameAs is the site itself (never the company's own website).
    company: { name: employer },
  };
}

/** One posting's read: found, gone, or the site is unknown (no such site). */
export type IsolvedHireRead = ({ found: true } & IsolvedHirePage) | { found: false } | { found: false; unreadable: JobVerifyReason; noBoard?: true };

/**
 * One posting read from its page (/jobs/<id>; a redirect is never followed): gone on a 404 or 410; an unknown site's
 * notset.php redirect is no such site. Throws IngestHttpError when the site fails, RobotsRefusal when robots.txt refuses
 * the read, and IngestError when the page holds no posting (or another one) or sends the read elsewhere.
 */
export async function readIsolvedHirePosting(
  http: IngestHttp,
  site: string,
  id: string,
  options: { companyName?: string | null; signal?: AbortSignal } = {},
): Promise<IsolvedHireRead> {
  if (!JOB_ID.test(id)) throw new IngestError('TailorIT does not know this isolved Hire posting.');
  const answer = await readPage(http, isolvedHireJobUrl(site, id), { signal: options.signal, allow: [404, 410], followRedirects: false });
  if (answer.status === 404 || answer.status === 410) return { found: false };
  if (REDIRECT_STATUSES.includes(answer.status)) {
    if (isNotSet(answer.location)) return { found: false, unreadable: 'no_posting', noBoard: true };
    throw new IngestError("isolved Hire sent the posting's page elsewhere.");
  }
  const read = isolvedHirePageOf(answer.html, site, id, options.companyName ?? null);
  if (!read) throw new IngestError("The posting's page holds no JobPosting.");
  return { found: true, ...read };
}

export const isolvedHireAdapter = defineAdapter({
  kind: 'isolvedhire',
  label: 'isolved Hire site',
  access: 'page',
  hosts: ['*.isolvedhire.com', '*.applicantpro.com'],
  // The board page and a posting's page (each robots.txt's), and the list (an API request: no robots.txt).
  robotsPaths(source) {
    try {
      isolvedHireSiteOf(source.config);
      return ['/jobs/', '/core/jobs/0', '/jobs/0'];
    } catch {
      return [];
    }
  },
  async fetch(source, ctx) {
    assertNewReadAllowed(ctx.deps, NEW_READ);
    const site = isolvedHireSiteOf(source.config);
    const page = await readIsolvedHireBoard(ctx.http, site, ctx.signal);
    if (page.kind === 'gone') throw new SourceNotFoundError(`isolved Hire has no site ${site}. Check its address.`);
    const named = str(source.config.companyName);
    // SP v391 PLAN M-e: never the host's name. A listing-only read (Test, discovery's check) stores nothing.
    const companyName = named ?? page.board.organizationName ?? (ctx.listingOnly ? '' : null);
    if (companyName === null) throw new SourceNeedsSettingError(ISOLVEDHIRE_NEEDS_COMPANY);
    const { listed, whole, failures } = await readIsolvedHireList(ctx.http, site, page.board, companyName, ctx.signal);
    ctx.log(`isolved Hire ${site}: ${listed.size} jobs${whole ? '' : ' (not taken as the whole list: nothing closes by its absence)'}.`);
    const constants = constantsOf(ctx.deps);
    const runs = !ctx.listingOnly && source.id > 0;
    return runListedReads(source, ctx, {
      label: `isolved Hire ${site}`,
      host: site,
      listed,
      whole,
      failures,
      read: async (_id, item) => {
        const read = await readIsolvedHirePosting(ctx.http, site, item.sourceJobId, { companyName, signal: ctx.signal });
        if (!read.found) {
          if ('unreadable' in read) throw new IngestError(`isolved Hire's job ${item.sourceJobId} could not be read now.`);
          return null;
        }
        // The list's place, arrangement, department and date where the page gives none.
        return {
          ...read.raw,
          company: { ...read.raw.company, name: companyName },
          locations: read.raw.locations && read.raw.locations.length > 0 ? read.raw.locations : item.locations,
          arrangementText: item.arrangementText ?? null,
          department: item.department ?? null,
          postedAt: read.raw.postedAt ?? item.postedAt ?? null,
          employmentText: read.raw.employmentText ?? item.employmentText ?? null,
        };
      },
      budget: runs ? constants.get('ISOLVEDHIRE_READS_PER_RUN') : 0,
      recheckMs: runs ? constants.get('BOARD_PAGE_RECHECK_DAYS') * DAY_MS : 0,
    });
  },
});
