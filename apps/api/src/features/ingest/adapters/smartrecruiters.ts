import { DAY_MS, escapeHtml, linkKey, type WorkArrangement } from '@tailorit/shared';
import {
  boardUrlOf,
  SMARTRECRUITERS_API_HOST,
  SMARTRECRUITERS_HOST,
  SMARTRECRUITERS_POSTING_ID,
  SMARTRECRUITERS_UUID,
  smartRecruitersCompany,
  smartRecruitersJobUrl,
  smartRecruitersLinkOf,
} from '@tailorit/shared/sourcing';
import { constantsOf } from '../../../core/constants/index';
import { assertNewReadAllowed, type NewReadKind } from '../../../core/http/identity';
import { placeOfParts } from '../career/jsonld';
import type { IngestHttp } from '../http';
import { atsKeyOf, type JobKey } from '../keys';
import { IngestError, SourceNeedsSettingError, PostingUnreadableError, type FetchFailure, type RawPosting, type RawSalary } from '../types';
import { withCompanyFacts } from '../boards/company';
import type { CompanyFacts } from '../boards/types';
import { isRecord, num, periodOf, records, str, type Json } from './common';
import { defineAdapter } from './define';
import { runListedReads } from './listed-reads';

// v391 SR (SP v391 PLAN K-sr; SP v391 EVIDENCE.md §1; the owner, 2026-11-27: "fetch job description:
// https://api.smartrecruiters.com/v1/companies/{company}/postings/{postingId}", "fetch the other jobs: .../postings?limit=100
// (limit max 100; totalFound is the total) ...&offset=N"): SmartRecruiters, read through its Posting API (keyless JSON on
// api.smartrecruiters.com, the owner's named exception to its robots.txt: core/http/robots-exemptions.ts asks none for
// these two paths), never a page (jobs.smartrecruiters.com is no host of this adapter: the recorded-answer harness fails a
// read of it).
//   - One posting: GET /v1/companies/{company}/postings/{id or uuid} (either id answers, the company in any case):
//     `{ id (its number), uuid, name, company { name, identifier }, location { city, region, country, remote, hybrid },
//     releasedDate, jobAd { sections { companyDescription, jobDescription, qualifications, additionalInformation: { title,
//     text (HTML) } } }, compensation? { min, max, currency, period }, typeOfEmployment { label }, department { label },
//     industry { label }, active, ... }`. Closed: `active: false` (200), or 404 with code RESOURCE_NOT_FOUND. Any other
//     answer is no word on the posting (a 404 without that code: try later; an answer that is no posting, or another
//     posting or company's: can't read). Its `creator` (a person) is never read.
//   - A company's list: GET /v1/companies/{company}/postings?limit=100&offset=N: `{ offset, limit, totalFound, content:
//     [summaries: id, uuid, name, company, location, releasedDate, department, typeOfEmployment, industry] }`, no text and
//     no `active`. Paged until offset reaches totalFound, at most SMARTRECRUITERS_LIST_MAX jobs a run; whole only when
//     every page was read and totalFound > 0 (an unknown company answers totalFound 0, as a company with no open jobs
//     does: never whole, so nothing closes by absence). A run then reads each job's details (adapters/listed-reads.ts),
//     new jobs first, at most SMARTRECRUITERS_READS_PER_RUN a run, a listed one again after BOARD_PAGE_RECHECK_DAYS.
//   - Identity (K8): a posting is kept by its number (`id`) whichever link named it; its job's link is the link's own clean
//     form (a one-click link's https://jobs.smartrecruiters.com/<Company>/<uuid>, per the owner), a run's
//     https://jobs.smartrecruiters.com/<identifier>/<id>; the posting's other forms ride along as its keys (link and ats),
//     so its number's link, its uuid's link and its one-click application are one job.
// A new kind of read ('feed_read': BOT_USER_AGENT), one request at a time on SmartRecruiters' lane, GET only.

const NEW_READ: NewReadKind = 'feed_read';
const API = `https://${SMARTRECRUITERS_API_HOST}/v1/companies`;

/** The most of one posting's answer read (its HTML sections run to some tens of kilobytes): 2 MB. */
export const SMARTRECRUITERS_POSTING_MAX_BYTES = 2 * 1024 * 1024;
/** The most of one list page read (100 summaries, ~3.4 KB each with their custom fields): 4 MB. */
export const SMARTRECRUITERS_LIST_MAX_BYTES = 4 * 1024 * 1024;
/** The jobs one list page asks for (the owner: "limit max 100"). */
export const SMARTRECRUITERS_LIST_PAGE_SIZE = 100;

/** One posting's API address (by its number or its uuid). */
export const smartRecruitersPostingUrl = (company: string, id: string) => `${API}/${encodeURIComponent(company)}/postings/${encodeURIComponent(id)}`;

/** One page of a company's list, from `offset`. */
export const smartRecruitersListUrl = (company: string, offset: number, limit = SMARTRECRUITERS_LIST_PAGE_SIZE) =>
  `${API}/${encodeURIComponent(company)}/postings?limit=${limit}&offset=${offset}`;

/** A source's company (as written), or the plain refusal for a config that names none. */
export function smartRecruitersCompanyOfSource(config: Record<string, unknown>): string {
  const company = smartRecruitersCompany(typeof config.company === 'string' ? config.company : '');
  if (!company) throw new SourceNeedsSettingError('This source names no SmartRecruiters company (its name in jobs.smartrecruiters.com/<Company>). Edit the source and add it.');
  return company;
}

/** Whether two company names are one (SmartRecruiters reads them in any case). */
const sameCompany = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The sections' default headings, by key (an answer's own title comes first). */
const SECTION_TITLES: Readonly<Record<string, string>> = {
  companyDescription: 'Company Description',
  jobDescription: 'Job Description',
  qualifications: 'Qualifications',
  additionalInformation: 'Additional Information',
};

/** A section's HTML, or null when it holds no text. */
function sectionHtml(value: unknown): string | null {
  const text = isRecord(value) ? str(value.text) : null;
  return text && text.replace(/<[^>]*>|&nbsp;|\s/g, '') ? text : null;
}

/** The posting's text: every section of its job ad in the answer's order, each under its heading. */
function descriptionOf(posting: Json): string | null {
  const sections = isRecord(posting.jobAd) && isRecord(posting.jobAd.sections) ? posting.jobAd.sections : {};
  const parts = Object.entries(sections).flatMap(([key, value]) => {
    const html = sectionHtml(value);
    if (!html) return [];
    const heading = (isRecord(value) ? str(value.title) : null) ?? SECTION_TITLES[key] ?? null;
    return [heading ? `<h3>${escapeHtml(heading)}</h3>\n${html}` : html];
  });
  return parts.length > 0 ? parts.join('\n') : null;
}

/** A labelled value's label ({ id, label }), or null. */
const labelOf = (value: unknown) => (isRecord(value) ? str(value.label) : null);

/** The posting's place line, its country's code and its work arrangement. */
function placeOf(location: unknown): { locations: string[]; countryHint: string | null; workArrangement: WorkArrangement | null } {
  if (!isRecord(location)) return { locations: [], countryHint: null, workArrangement: null };
  const country = str(location.country);
  const place = placeOfParts(str(location.city), str(location.region), country);
  const arrangement: WorkArrangement | null =
    location.remote === true ? 'remote' : location.hybrid === true ? 'hybrid' : location.remote === false && location.hybrid === false ? 'onsite' : null;
  return { locations: place ? [place] : [], countryHint: country && /^[a-z]{2}$/i.test(country) ? country.toUpperCase() : null, workArrangement: arrangement };
}

/** Its pay (`compensation`), or null. */
function salaryOf(value: unknown): RawSalary | null {
  if (!isRecord(value)) return null;
  const min = num(value.min);
  const max = num(value.max);
  if (min === null && max === null) return null;
  const currency = str(value.currency)?.toUpperCase() ?? null;
  return { min, max, currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : null, period: periodOf(value.period) };
}

/**
 * The keys of a posting's other forms (K8): the clean links of its number and of its uuid (in the company's spelling and
 * in the link's), and the ats keys of its number's link and of its one-click application (the extension's identity).
 */
export function smartRecruitersKeys(companies: readonly string[], id: string, uuid: string | null): JobKey[] {
  const keys: JobKey[] = [];
  for (const company of new Set(companies.filter(Boolean))) {
    for (const each of [id, uuid]) {
      const link = each ? linkKey(smartRecruitersJobUrl(company, each)) : null;
      if (link) keys.push({ kind: 'link', key: link });
    }
  }
  const company = companies.find(Boolean);
  if (company) {
    const number = atsKeyOf(smartRecruitersJobUrl(company, id));
    if (number) keys.push({ kind: 'ats', key: number });
    const oneClick = uuid ? atsKeyOf(`https://${SMARTRECRUITERS_HOST}/oneclick-ui/company/${company}/publication/${uuid}`) : null;
    if (oneClick) keys.push({ kind: 'ats', key: oneClick });
  }
  return keys;
}

/** A listed or read posting's fields shared by both answers (its link built from the company's identifier). */
function postingFields(item: Json, company: string, companyName: string): RawPosting | null {
  const id = str(item.id);
  const title = str(item.name);
  if (!id || !SMARTRECRUITERS_POSTING_ID.test(id) || !title) return null;
  const identifier = (isRecord(item.company) ? str(item.company.identifier) : null) ?? company;
  const uuid = str(item.uuid)?.toLowerCase() ?? null;
  return {
    sourceJobId: id,
    title,
    company: { name: companyName },
    url: smartRecruitersJobUrl(identifier, id),
    ...placeOf(item.location),
    employmentText: labelOf(item.typeOfEmployment),
    department: labelOf(item.department),
    industry: labelOf(item.industry),
    postedAt: str(item.releasedDate),
    keys: smartRecruitersKeys([identifier, company], id, uuid && SMARTRECRUITERS_UUID.test(uuid) ? uuid : null),
  };
}

/** The company's own name in an answer (company.name), or null. */
const companyNameOf = (item: Json) => (isRecord(item.company) ? str(item.company.name) : null);

/** A posting a read named: its company (as the link or the source writes it), its id (number or uuid) and its own link. */
export interface SmartRecruitersRef {
  company: string;
  id: string;
  /** The job's own link (a link's read, a stored job's): kept as the posting's link when it is this posting's clean form. */
  link?: string | null;
}

/** One posting's read: found (its posting and what SmartRecruiters says of its company), or gone. */
export type SmartRecruitersRead = { found: true; raw: RawPosting; company: CompanyFacts } | { found: false };

/**
 * One posting read from the Posting API (see the top). Throws IngestHttpError when SmartRecruiters fails (a 401, 403 or
 * a challenge holds the lane: the ingest client), PostingUnreadableError `unavailable` for a 404 that is not the API's
 * own not-found, and IngestError when the answer holds no posting, or another posting or company's.
 */
export async function readSmartRecruitersPosting(
  http: IngestHttp,
  ref: SmartRecruitersRef,
  options: { companyName?: string | null; signal?: AbortSignal } = {},
): Promise<SmartRecruitersRead> {
  const byUuid = SMARTRECRUITERS_UUID.test(ref.id);
  if (!byUuid && !SMARTRECRUITERS_POSTING_ID.test(ref.id)) throw new IngestError('TailorIT does not know this SmartRecruiters posting.');
  const answer = await http.getJson(smartRecruitersPostingUrl(ref.company, ref.id.toLowerCase()), {
    signal: options.signal,
    allow: [404],
    maxBytes: SMARTRECRUITERS_POSTING_MAX_BYTES,
    allowRedirectHost: (to) => to === SMARTRECRUITERS_API_HOST,
  });
  if (answer.status === 404) {
    // Closed only on the API's own word: its not-found code. Any other 404 (a proxy's, a moved resource) says nothing.
    if (isRecord(answer.data) && answer.data.code === 'RESOURCE_NOT_FOUND') return { found: false };
    throw new PostingUnreadableError('unavailable');
  }
  const item = isRecord(answer.data) ? answer.data : null;
  if (!item || !str(item.id)) throw new IngestError('SmartRecruiters answered without the posting.');
  const named = byUuid ? str(item.uuid)?.toLowerCase() === ref.id.toLowerCase() : str(item.id) === ref.id;
  if (!named) throw new IngestError('SmartRecruiters answered with another posting.');
  const identifier = isRecord(item.company) ? str(item.company.identifier) : null;
  if (identifier && !sameCompany(identifier, ref.company)) throw new IngestError("SmartRecruiters answered with another company's posting.");
  if (item.active === false) return { found: false };
  const platformName = companyNameOf(item);
  const fields = postingFields(item, ref.company, options.companyName ?? platformName ?? '');
  if (!fields) throw new IngestError("SmartRecruiters' posting has no number or title.");
  // The job's link: the link's own clean form when it names this posting (its number or its uuid), else its company's.
  const own = ref.link ? boardUrlOf(ref.link) : null;
  const read = own ? smartRecruitersLinkOf(own) : null;
  const uuid = str(item.uuid)?.toLowerCase() ?? null;
  const ownLink = read && sameCompany(read.company, ref.company) && (read.id === fields.sourceJobId || read.id === uuid) ? read : null;
  const raw: RawPosting = {
    ...fields,
    url: ownLink?.clean ?? fields.url,
    descriptionHtml: descriptionOf(item),
    salary: salaryOf(item.compensation),
    keys: smartRecruitersKeys([identifier ?? ref.company, ownLink?.company ?? '', ref.company], fields.sourceJobId, uuid && SMARTRECRUITERS_UUID.test(uuid) ? uuid : null),
  };
  const sections = isRecord(item.jobAd) && isRecord(item.jobAd.sections) ? item.jobAd.sections : {};
  return { found: true, raw, company: { name: platformName, about: sectionHtml(sections.companyDescription) } };
}

/** A company's list as a run reads it: its summaries in order, whether it is whole, and its total. */
export interface SmartRecruitersList {
  rows: Json[];
  whole: boolean;
  total: number | null;
}

/**
 * A company's list (see the top), at most `max` jobs: the pages follow one another until the total is read, a page is
 * empty, or `max` is reached. Throws IngestError for an answer that holds no list (a 404, an error, a check page: no word
 * on the company, nothing closes), IngestHttpError when SmartRecruiters fails.
 */
export async function readSmartRecruitersList(
  http: IngestHttp,
  company: string,
  options: { max: number; signal?: AbortSignal; pageSize?: number },
): Promise<SmartRecruitersList> {
  const rows = new Map<string, Json>();
  let total: number | null = null;
  let offset = 0;
  let complete = false;
  let pages = 0;
  while (rows.size < options.max) {
    const limit = Math.min(options.pageSize ?? SMARTRECRUITERS_LIST_PAGE_SIZE, Math.max(1, options.max - rows.size));
    const answer = await http.getJson(smartRecruitersListUrl(company, offset, limit), {
      signal: options.signal,
      maxBytes: SMARTRECRUITERS_LIST_MAX_BYTES,
      allowRedirectHost: (to) => to === SMARTRECRUITERS_API_HOST,
    });
    pages += 1;
    const data = answer.status === 200 && isRecord(answer.data) ? answer.data : null;
    const found = data ? num(data.totalFound) : null;
    if (!data || found === null || !Array.isArray(data.content)) {
      throw new IngestError(`SmartRecruiters answered without the job list of company "${company}" (page ${pages}).`);
    }
    total = found;
    const page = records(data.content);
    const before = rows.size;
    for (const row of page) {
      const id = str(row.id);
      if (id && !rows.has(id)) rows.set(id, row);
    }
    offset += page.length;
    if (page.length === 0 || offset >= found) {
      complete = true;
      break;
    }
    // A page that names nothing new (the offset was not honoured): the list stops here, not whole.
    if (rows.size === before) break;
  }
  // An unknown company answers as a company with no open jobs (totalFound 0): never whole.
  const whole = complete && total !== null && total > 0 && rows.size >= total;
  return { rows: [...rows.values()].slice(0, options.max), whole, total };
}

export const smartRecruitersAdapter = defineAdapter({
  kind: 'smartrecruiters',
  label: 'SmartRecruiters company',
  access: 'api',
  hosts: [SMARTRECRUITERS_API_HOST], // v391 SR: the Posting API only (no page is read)
  robotsPaths(source) {
    try {
      return [`/v1/companies/${encodeURIComponent(smartRecruitersCompanyOfSource(source.config))}/postings?limit=${SMARTRECRUITERS_LIST_PAGE_SIZE}&offset=0`];
    } catch {
      return [];
    }
  },
  async fetch(source, ctx) {
    assertNewReadAllowed(ctx.deps, NEW_READ);
    const company = smartRecruitersCompanyOfSource(source.config);
    const constants = constantsOf(ctx.deps);
    const runs = !ctx.listingOnly && source.id > 0;
    const list = await readSmartRecruitersList(ctx.http, company, {
      max: runs ? constants.get('SMARTRECRUITERS_LIST_MAX') : SMARTRECRUITERS_LIST_PAGE_SIZE,
      signal: ctx.signal,
    });
    const named = str(source.config.companyName);
    const failures: FetchFailure[] = [];
    const listed = new Map<string, RawPosting>();
    for (const row of list.rows) {
      const identifier = isRecord(row.company) ? str(row.company.identifier) : null;
      if (identifier && !sameCompany(identifier, company)) {
        failures.push({ sourceJobId: str(row.id) ?? undefined, message: "A listed job is another company's." });
        continue;
      }
      const posting = postingFields(row, company, named ?? companyNameOf(row) ?? '');
      if (!posting) failures.push({ sourceJobId: str(row.id) ?? undefined, message: 'A listed job has no number or title.' });
      else listed.set(posting.sourceJobId, posting);
    }
    ctx.log(
      `SmartRecruiters company ${company}: ${listed.size} jobs${list.whole ? '' : ` of ${list.total ?? 'an unknown number'} (the list was not read whole)`}.`,
    );
    return runListedReads(source, ctx, {
      label: `SmartRecruiters company ${company}`,
      host: SMARTRECRUITERS_API_HOST,
      listed,
      whole: list.whole,
      failures,
      // Its details, with what SmartRecruiters says of its company (as a link's read applies it: boards/company.ts).
      read: async (id, item) => {
        const read = await readSmartRecruitersPosting(ctx.http, { company, id }, { companyName: named ?? (item.company.name || null), signal: ctx.signal });
        return read.found ? withCompanyFacts(read.raw, read.company, source.config) : null;
      },
      budget: runs ? constants.get('SMARTRECRUITERS_READS_PER_RUN') : 0,
      recheckMs: runs ? constants.get('BOARD_PAGE_RECHECK_DAYS') * DAY_MS : 0,
    });
  },
});
