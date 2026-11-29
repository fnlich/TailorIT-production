import { escapeHtml } from '@tailorit/shared';
import { parseAtsUrl } from '@tailorit/shared/autofill';
import { boardUrlOf, jibeCompany, jibeJobUrl } from '@tailorit/shared/sourcing';
import { constantsOf } from '../../../core/constants/index';
import { assertNewReadAllowed, type NewReadKind } from '../../../core/http/identity';
import type { CompanyFacts } from '../boards/types';
import { jobPostingOf, jsonLdBlocksOf } from '../career/jsonld';
import type { IngestHttp } from '../http';
import { atsKeyOf } from '../keys';
import { storedSourceJobId } from '../normalize';
import { IngestError, SourceNeedsSettingError, SourceNotFoundError, type FetchFailure, type RawPosting } from '../types';
import { isRecord, records, str, type Json } from './common';
import { defineAdapter } from './define';
import { canonicalLinkOf, readPage, REDIRECT_STATUSES } from './page-boards';

// v391 MORE-B (SP v391 PLAN M-e, M-g "MORE-B", R0; SP v391 EVIDENCE-3.md §5): a company's Jibe site as a source,
// <company>.jibeapply.com (config `{ company, companyName? }`), read through its job list API first (R6: API first):
//   - The list, GET /api/jobs?page=<n>&limit=50 (pages from 1; the limit is honoured): `{ jobs: [{ data: {...} }],
//     totalCount }`, each job's `data` whole: slug (= req_id, its iCIMS job number: the posting's id), title, description,
//     responsibilities and qualifications (HTML), its place (city, state, country, country_code, full_location),
//     employment_type, department, hiring_organization (the employer's name), posted_date ("2026-11-25T16:56:00+0000"),
//     update_date, internal (an employees-only job: never kept), and apply_url, the iCIMS application the job leads to
//     (https://application-<company>.icims.com/jobs/<id>/login). The list is whole when every page was read, its jobs
//     reach totalCount and totalCount is above 0 (an empty answer never closes anything). An API request asks no
//     robots.txt (the kind's apiEndpoints).
//   - The job's link is its Jibe page, https://<company>.jibeapply.com/jobs/<id> (its clean link: the job's identity and
//     where Apply opens; Jibe's page sends the applicant on to iCIMS). The iCIMS application the data names (apply_url, as
//     the data gives it: TailorIT never builds one from an id) becomes the job's `ats` key, so the same job read as an
//     iCIMS posting (an iCIMS source, the extension on that page) is one job.
//   - A link's read finds its posting in the company's list (through the read's feed cache: read once for a company's
//     links). Only a posting the list does not name is read from its own page (a page: robots.txt asked first): a 404 or
//     410 there is closed; its JSON-LD JobPosting is the posting the API did not list. A list that failed is never
//     replaced by a page read (try later).
//   - The company's name: the source's Company name, else the job's hiring_organization, else the list's one employer;
//     else none (a link asks the person; a run is refused in words): never the host's name.
// A new kind of read: the identity guard first ('feed_read'). No cookie is ever sent back (the ingest client keeps none).

const NEW_READ: NewReadKind = 'feed_read';

/** The jobs one list page asks for (honoured as evidenced; a page of 50 jobs with their text runs to about 1 MB). */
export const JIBE_PAGE_LIMIT = 50;
/** The most of one list page read: 8 MB (a page past it fails the read, never retried). */
export const JIBE_PAGE_MAX_BYTES = 8 * 1024 * 1024;
/** The most jobs a link's read of a company's list reads (a run reads at most JIBE_LIST_MAX). */
export const JIBE_LINK_LIST_MAX = 2000;

/** A run refused for want of the company's name (SP v391 PLAN M-e: never the host's). */
export const JIBE_NEEDS_COMPANY =
  "Jibe's list doesn't name this company's employer. Edit the source and type its Company name, then run it again.";

/** A posting's id on Jibe (its iCIMS job number). */
const JOB_ID = /^\d{1,15}$/;

/** A page of a company's list. */
export const jibeListUrl = (company: string, page: number) => `https://${company}.jibeapply.com/api/jobs?page=${page}&limit=${JIBE_PAGE_LIMIT}`;

/** The company a source's config names (lower case), or IngestError. */
export function jibeCompanyOf(config: Record<string, unknown>): string {
  const company = jibeCompany(str(config.company) ?? '');
  if (!company) throw new SourceNeedsSettingError('This source has no Jibe company (<company>.jibeapply.com). Edit the source and add it.');
  return company;
}

/**
 * A Jibe time ("2026-11-25T16:56:00+0000": its zone without a colon) as an ISO time; null when it is none. Only a whole
 * date-time with a zone (or Z) is read; anything else is no date (never read in the server's own zone).
 */
export function jibeTimeOf(value: unknown): string | null {
  const text = str(value);
  const match = text ? /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?)(Z|[+-]\d{2}:?\d{2})$/.exec(text) : null;
  if (!match) return null;
  const zone = match[2] === 'Z' ? 'Z' : `${match[2]!.slice(0, 3)}:${match[2]!.slice(-2)}`;
  const ms = Date.parse(`${match[1]}${zone}`);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** A job's text: its description, then its responsibilities and qualifications under their headings (HTML). */
function descriptionOf(data: Json): string | null {
  const parts: string[] = [];
  const description = str(data.description);
  if (description) parts.push(description);
  for (const [key, heading] of [
    ['responsibilities', 'Responsibilities'],
    ['qualifications', 'Qualifications'],
  ] as const) {
    const html = str(data[key]);
    if (html) parts.push(`<h3>${escapeHtml(heading)}</h3>\n${html}`);
  }
  return parts.length > 0 ? parts.join('\n') : null;
}

/** A job's place: "City, State, Country" from its parts, else its full_location. */
function placeOf(data: Json): string | null {
  const parts = [str(data.city), str(data.state), str(data.country)].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(', ') : str(data.full_location);
}

/**
 * The `ats` key of the iCIMS application a job names (its apply_url, as the data gives it, on an iCIMS portal), or null:
 * the same posting's identity as an iCIMS source and the extension read it (jobs/<id>/login and jobs/<id>/job alike).
 */
export function jibeIcimsKeyOf(applyUrl: unknown, id: string): string | null {
  const address = str(applyUrl);
  const url = address ? boardUrlOf(address) : null;
  if (!url || url.protocol !== 'https:' || !/\.icims\.com$/.test(url.hostname.toLowerCase())) return null;
  const parsed = parseAtsUrl(address!);
  return parsed?.kind === 'icims' && parsed.externalId === id ? atsKeyOf(address) : null;
}

/** One job of a company's list (`data`) as a RawPosting of `company`, named `companyName`; null with no id or title. */
export function jibePostingOf(data: Json, company: string, companyName: string): RawPosting | null {
  const id = str(data.slug) ?? str(data.req_id);
  const title = str(data.title);
  if (!id || !JOB_ID.test(id) || !title) return null;
  const country = str(data.country_code);
  const place = placeOf(data);
  const key = jibeIcimsKeyOf(data.apply_url, id);
  return {
    sourceJobId: id,
    title,
    company: { name: companyName },
    descriptionHtml: descriptionOf(data),
    url: jibeJobUrl(company, id),
    locations: place ? [place] : [],
    countryHint: country && /^[A-Za-z]{2}$/.test(country) ? country.toUpperCase() : null,
    employmentText: str(data.employment_type)?.replace(/_/g, ' ') ?? null,
    department: str(data.department),
    postedAt: jibeTimeOf(data.posted_date),
    updatedAt: jibeTimeOf(data.update_date),
    ...(key ? { keys: [{ kind: 'ats' as const, key }] } : {}),
  };
}

/** A company's list, read: its jobs' data by id (in its order), whether it is whole, its one employer, its failures. */
export interface JibeList {
  jobs: Map<string, Json>;
  whole: boolean;
  /** The list's one employer (every named job's hiring_organization the same), or null. */
  employer: string | null;
  /** totalCount as the first page gave it, or null. */
  total: number | null;
  failures: FetchFailure[];
}

/**
 * Reads a company's list, page after page, up to `max` jobs (a 404 of its first page: SourceNotFoundError, the company
 * has no list). Throws IngestHttpError when Jibe fails and IngestError when it answers with no list.
 */
export async function readJibeList(http: IngestHttp, company: string, options: { max: number; signal?: AbortSignal }): Promise<JibeList> {
  const jobs = new Map<string, Json>();
  const failures: FetchFailure[] = [];
  const employers = new Set<string>();
  let total: number | null = null;
  let received = 0;
  let ended = false;
  const pages = Math.max(1, Math.ceil(options.max / JIBE_PAGE_LIMIT));
  for (let page = 1; page <= pages; page += 1) {
    const answer = await http.getJson(jibeListUrl(company, page), {
      signal: options.signal,
      allow: [404],
      maxBytes: JIBE_PAGE_MAX_BYTES,
      allowRedirectHost: (host) => host === `${company}.jibeapply.com`,
    });
    if (answer.status === 404) {
      if (page === 1) throw new SourceNotFoundError(`Jibe has no company "${company}" (${company}.jibeapply.com). Check the company name.`);
      throw new IngestError(`Jibe's list of "${company}" ended early (page ${page} answered 404).`);
    }
    const data = isRecord(answer.data) ? answer.data : null;
    if (!data || !Array.isArray(data.jobs)) throw new IngestError(`Jibe answered without the job list of "${company}".`);
    if (page === 1) total = typeof data.totalCount === 'number' && Number.isInteger(data.totalCount) && data.totalCount >= 0 ? data.totalCount : null;
    const items = data.jobs;
    received += items.length;
    for (const item of records(items)) {
      const job = isRecord(item.data) ? item.data : null;
      const id = job ? (str(job.slug) ?? str(job.req_id)) : null;
      if (!job || !id || !JOB_ID.test(id)) {
        failures.push({ message: 'A listed job has no Jibe job number.' });
        continue;
      }
      // An employees-only job is never kept (the public site lists none: a slip of the data, read as no job).
      if (job.internal === true) continue;
      const key = storedSourceJobId(id);
      if (jobs.has(key)) continue;
      jobs.set(key, job);
      const employer = str(job.hiring_organization);
      if (employer) employers.add(employer);
    }
    if (items.length === 0 || items.length < JIBE_PAGE_LIMIT || (total !== null && received >= total)) {
      ended = true;
      break;
    }
  }
  const whole = ended && total !== null && total > 0 && received >= total;
  return { jobs, whole, employer: employers.size === 1 ? [...employers][0]! : null, total, failures };
}

/** The name a job of `list` is kept under: the source's, the job's own employer, the list's one employer, else null. */
export function jibeCompanyNameOf(job: Json, list: Pick<JibeList, 'employer'>, named: string | null): string | null {
  return named ?? str(job.hiring_organization) ?? list.employer;
}

/** A page's one JSON-LD JobPosting node (at a block's top level or in its @graph), or null for none or several. */
function jobPostingNodeOf(html: string): Json | null {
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
  return nodes.length === 1 ? nodes[0]! : null;
}

/** What a posting's own page says (a job the list does not name): its posting and its company's facts. */
export type JibePageRead = { found: true; raw: RawPosting; company: CompanyFacts } | { found: false };

/**
 * A posting read from its own page (only for a job the API does not list): gone on a 404 or 410; else its JSON-LD
 * JobPosting (robots.txt asked first: a page). Throws IngestHttpError when Jibe fails, RobotsRefusal when robots.txt
 * refuses the read, and IngestError when the page holds no posting (or another one) or sends the read elsewhere.
 */
export async function readJibePage(http: IngestHttp, company: string, id: string, options: { companyName?: string | null; signal?: AbortSignal } = {}): Promise<JibePageRead> {
  if (!JOB_ID.test(id)) throw new IngestError('TailorIT does not know this Jibe posting.');
  const page = jibeJobUrl(company, id);
  const answer = await readPage(http, page, { signal: options.signal, allow: [404, 410], followRedirects: false });
  if (answer.status === 404 || answer.status === 410) return { found: false };
  if (REDIRECT_STATUSES.includes(answer.status)) throw new IngestError("Jibe sent the posting's page elsewhere.");
  const canonical = canonicalLinkOf(answer.html);
  const named = canonical ? boardUrlOf(canonical) : null;
  if (named && /^\/jobs\/\d+\/?$/.test(named.pathname) && named.pathname.replace(/\/$/, '') !== `/jobs/${id}`) {
    throw new IngestError('Jibe answered with another posting.');
  }
  const node = jobPostingNodeOf(answer.html);
  const posting = node ? jobPostingOf(node) : null;
  if (!node || !posting) throw new IngestError("The posting's page holds no job.");
  const employer = posting.hiringOrganization?.name ?? null;
  // Its text as the list's (description, responsibilities, qualifications); its date as the list writes it (jibeTimeOf);
  // its pay never (Jibe writes 0 for none).
  const raw: RawPosting = {
    sourceJobId: id,
    title: posting.title,
    company: { name: options.companyName ?? employer ?? '' },
    descriptionHtml: descriptionOf(node),
    url: page,
    locations: posting.remote && posting.locations.length === 0 ? ['Remote'] : posting.locations,
    employmentText: posting.employmentText,
    postedAt: jibeTimeOf(node.datePosted),
  };
  return { found: true, raw, company: { name: employer } };
}

export const jibeAdapter = defineAdapter({
  kind: 'jibe',
  label: 'Jibe company',
  access: 'api',
  hosts: ['*.jibeapply.com'],
  // The list (an API request: no robots.txt) and a posting's page (read only for a job the list does not name).
  robotsPaths(source) {
    try {
      jibeCompanyOf(source.config);
      return [`/api/jobs?page=1&limit=${JIBE_PAGE_LIMIT}`, '/jobs/0'];
    } catch {
      return [];
    }
  },
  async fetch(source, ctx) {
    assertNewReadAllowed(ctx.deps, NEW_READ);
    const company = jibeCompanyOf(source.config);
    const named = str(source.config.companyName);
    const list = await readJibeList(ctx.http, company, { max: constantsOf(ctx.deps).get('JIBE_LIST_MAX'), signal: ctx.signal });
    const postings: RawPosting[] = [];
    const failures = [...list.failures];
    for (const job of list.jobs.values()) {
      const companyName = jibeCompanyNameOf(job, list, named);
      // SP v391 PLAN M-e: never the host's name. A listing-only read (Test, discovery's check) stores nothing.
      if (companyName === null && !ctx.listingOnly) throw new SourceNeedsSettingError(JIBE_NEEDS_COMPANY);
      const posting = jibePostingOf(job, company, companyName ?? '');
      if (posting) postings.push(posting);
      else failures.push({ sourceJobId: str(job.slug) ?? undefined, message: 'A listed job has no title.' });
    }
    ctx.log(
      `Jibe ${company}: ${postings.length} jobs${list.total !== null ? ` of ${list.total}` : ''}` +
        `${list.whole ? '' : ' (not taken as the whole list: nothing closes by its absence)'}.`,
    );
    return { postings, complete: list.whole, failures };
  },
});
