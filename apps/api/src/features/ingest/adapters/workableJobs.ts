import {
  WORKABLE_JOBS_HOST,
  workableJobsCompanyOf,
  workableJobsCompanyUrl,
  workableJobsViewOf,
  workableJobsViewUrl,
  workableViewId,
  workableViewIdOfUuid,
  boardUrlOf,
} from '@tailorit/shared/sourcing';
import type { DbQueries } from '../../../core/db/types';
import { constantsOf } from '../../../core/constants/index';
import { assertNewReadAllowed, type NewReadKind } from '../../../core/http/identity';
import { withCompanyFacts } from '../boards/company';
import type { CompanyFacts } from '../boards/types';
import { pageJobPosting, placeOfParts } from '../career/jsonld';
import { IngestHttpError, type IngestHttp } from '../http';
import { IngestError, SourceNeedsSettingError, SourceNotFoundError, type FetchFailure, type RawPosting, type RawSalary } from '../types';
import { arrangementOf, isRecord, num, periodOf, records, str, type Json } from './common';
import { defineAdapter } from './define';
import { jsonLiteralAfter, PAGE_ACCEPT } from './page-data';

// v39 WORK (SP v39 PLAN W1, W3; EVIDENCE §B): Workable's job search site, jobs.workable.com, read from its own pages
// (robots.txt allows /view/, /company/ and /api/; it disallows only /search…, /profile… and /company-login-unauthorized,
// never asked). Each page carries the answer of the site's own API in `window.jobBoard = { …, initialState: {…} }`:
//   - a job's page, GET https://jobs.workable.com/view/{viewId}: initialState["api/v1/jobs/{viewId}"] = { status, data: {
//     id (the job's UUID), title, state ("published" while open), description, requirementsSection, benefitsSection
//     (HTML), employmentType ("Full-time", "Contract"), department, location { city, subregion, countryName },
//     locations ([…, "TELECOMMUTE"]), workplace ("remote", "hybrid", "on_site"), created, updated, url, salaryFrom,
//     salaryTo, salaryCurrencyIsoCode, salaryFrequency, company { id (its Workable uid), title, website, image,
//     description, url (its page here) } } }, and a JSON-LD JobPosting (the fallback). An unknown or removed job is the
//     site's 404 page (HTTP 404, initialState status 404, "This job can't be found"): closed. A state other than
//     published is closed; anything else (a 200 page with neither, a 404 that is not the site's own page) is can't read.
//   - a company's page, GET https://jobs.workable.com/company/{companyViewId}: initialState["api/v1/companies/{id}"] =
//     { status, data: { id, title, website, image, description, workableUid, totalSize, jobs [20, the job's shape],
//     nextPageToken } }. Its next pages are the site's own API, as the page asks them (its app's
//     getPaginatedCompanyById): GET https://jobs.workable.com/api/v1/companies/{companyViewId}?pageToken={token}, the
//     same answer as JSON. A run reads at most WORKABLE_JOBS_PAGES_PER_RUN pages (20 jobs each); a list it did not read
//     whole closes nothing by absence.
// A new kind of read ('feed_read': only once BOT_USER_AGENT is set, and with it), one request at a time to the site (its
// lane, `workablejobs.lane`). Never a cookie, a form, a search or a sign-in.

const NEW_READ: NewReadKind = 'feed_read';

/** The most of one page or answer read (a company's page with its 20 jobs is about 120 KB): 4 MB. */
export const WORKABLE_JOBS_PAGE_MAX_BYTES = 4 * 1024 * 1024;

/** The words before the page's state: its jobBoard object, then its initialState. */
const BOARD_MARKER = 'window.jobBoard';
const STATE_MARKER = 'initialState:';

/** The site's answers a page carries (initialState), or null when the page has none. */
export function workableJobsStateOf(html: string): Json | null {
  const at = html.indexOf(BOARD_MARKER);
  if (at < 0) return null;
  const state = jsonLiteralAfter(html.slice(at), STATE_MARKER);
  return isRecord(state) ? state : null;
}

/** One of the state's answers: `{status, data}` under `api/v1/<what>/<id>` (the only one of its kind when the id differs). */
function answerOf(state: Json | null, what: 'jobs' | 'companies', id: string): Json | null {
  if (!state) return null;
  const own = state[`api/v1/${what}/${id}`];
  if (isRecord(own)) return own;
  const others = Object.entries(state).filter(([key, value]) => key.startsWith(`api/v1/${what}/`) && !key.slice(`api/v1/${what}/`.length).includes('/') && isRecord(value));
  return others.length === 1 ? (others[0]![1] as Json) : null;
}

/** A page of the site (on jobs.workable.com only): its status and HTML. */
async function readSitePage(http: IngestHttp, url: string, signal?: AbortSignal): Promise<{ status: number; html: string }> {
  const answer = await http.getJson(url, {
    signal,
    text: true,
    accept: PAGE_ACCEPT,
    allow: [404, 410],
    maxBytes: WORKABLE_JOBS_PAGE_MAX_BYTES,
    allowRedirectHost: (host) => host === WORKABLE_JOBS_HOST,
  });
  return { status: answer.status, html: typeof answer.data === 'string' ? answer.data : '' };
}

/** A job's pay (salaryFrom/To, their currency and frequency); null when it names none. */
export function workableJobsSalaryOf(job: Json): RawSalary | null {
  const positive = (value: unknown) => {
    const amount = num(value);
    return amount !== null && amount > 0 ? amount : null;
  };
  const min = positive(job.salaryFrom);
  const max = positive(job.salaryTo);
  if (min === null && max === null) return null;
  const currency = str(job.salaryCurrencyIsoCode)?.toUpperCase() ?? null;
  return { min: min ?? max, max: max ?? min, currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : null, period: periodOf(job.salaryFrequency) ?? 'year' };
}

/** A job's places: its listed places (TELECOMMUTE dropped), else its location's parts; "Remote - <place>" when remote. */
function placesOf(job: Json, remote: boolean): string[] {
  const listed = (Array.isArray(job.locations) ? job.locations : [])
    .map((value) => str(value))
    .filter((value): value is string => Boolean(value) && value!.toUpperCase() !== 'TELECOMMUTE');
  const location = isRecord(job.location) ? job.location : null;
  const own = location ? placeOfParts(str(location.city), str(location.subregion), str(location.countryName)) : null;
  const places = listed.length > 0 ? listed : own ? [own] : [];
  const lines = places.map((place) => (remote && !/remote/i.test(place) ? `Remote - ${place}` : place));
  return [...new Set(lines.length > 0 ? lines : remote ? ['Remote'] : [])];
}

/** The job's view id: its UUID's, else its own link's. */
function viewIdOf(job: Json): string | null {
  const fromId = workableViewIdOfUuid(str(job.id) ?? '');
  if (fromId) return fromId;
  const url = boardUrlOf(str(job.url) ?? '');
  return url ? workableJobsViewOf(url) : null;
}

/**
 * One job of the site (a job's page, or a company's list) as a RawPosting named `companyName`; null without an id or a
 * title. Its text is the description, then the requirements and the benefits, as the site shows them.
 */
export function workableJobsPosting(job: Json, companyName: string): RawPosting | null {
  const viewId = viewIdOf(job);
  const title = str(job.title);
  if (!viewId || !title) return null;
  const html = [str(job.description), str(job.requirementsSection), str(job.benefitsSection)].filter(Boolean).join('');
  const arrangement = arrangementOf(job.workplace) ?? ((Array.isArray(job.locations) && job.locations.includes('TELECOMMUTE')) ? 'remote' : null);
  return {
    sourceJobId: viewId,
    title,
    company: { name: companyName },
    descriptionHtml: html || null,
    url: workableJobsViewUrl(viewId),
    locations: placesOf(job, arrangement === 'remote'),
    workArrangement: arrangement,
    employmentText: str(job.employmentType)?.replace(/-/g, ' ') ?? null,
    department: str(job.department),
    salary: workableJobsSalaryOf(job),
    postedAt: str(job.created),
    updatedAt: str(job.updated),
  };
}

/** What the site says of a job's company (its name, website, logo and about text); null when it names nothing. */
export function workableJobsCompanyFacts(company: unknown): CompanyFacts | null {
  if (!isRecord(company)) return null;
  const name = str(company.title)?.slice(0, 200) ?? null;
  const website = str(company.website);
  const logoUrl = str(company.image);
  const about = str(company.description);
  return name || website || logoUrl || about ? { name, website, logoUrl, about } : null;
}

/** The company a job names: its view id (from its page's link, else its UUID) and its uid on Workable. */
function companyIdsOf(company: unknown): { board: string | null; uid: string | null } {
  if (!isRecord(company)) return { board: null, uid: null };
  const uid = str(company.id) ?? str(company.workableUid);
  const fromUrl = workableJobsCompanyOf(str(company.url) ?? '');
  return { board: fromUrl || workableViewIdOfUuid(uid ?? '') || null, uid: uid && /^[0-9a-f-]{8,64}$/i.test(uid) ? uid.toLowerCase() : null };
}

/** A job's read on the site: found (its posting, its company's facts, view id and uid), or gone. */
export type WorkableJobsRead =
  // v39 FIX-W (D2): `place.region`, the page's subregion (W2's place rule compares it with the account list's state).
  | { found: true; raw: RawPosting; company: CompanyFacts | null; board: string | null; uid: string | null; place: { city: string | null; region: string | null; country: string | null } }
  | { found: false };

/**
 * One job read from its page (at most WORKABLE_JOBS_PAGE_MAX_BYTES, on jobs.workable.com only; see the top): found,
 * named `companyName`, else the company the page names; or gone (the site's own 404 page, or a state other than
 * published). Throws IngestHttpError when the site fails, RobotsRefusal when robots.txt refuses the read, and IngestError
 * when the page holds no job (a check page, an error page, a 404 that is not the site's own), or another job.
 */
export async function readWorkableJobsPosting(
  http: IngestHttp,
  viewId: string,
  options: { companyName?: string | null; signal?: AbortSignal } = {},
): Promise<WorkableJobsRead> {
  const page = await readSitePage(http, workableJobsViewUrl(viewId), options.signal);
  const own = answerOf(workableJobsStateOf(page.html), 'jobs', viewId);
  if (page.status === 404 || page.status === 410) {
    // Closed only on the site's own word: its page's answer for this job is a 404.
    if (own && (num(own.status) === 404 || num(own.status) === 410)) return { found: false };
    throw new IngestError('Workable job search answered without its own page for this job.');
  }
  if (own) {
    if (num(own.status) === 404 || num(own.status) === 410) return { found: false };
    const job = isRecord(own.data) ? own.data : null;
    if (num(own.status) === 200 && job) {
      if (viewIdOf(job) !== viewId) throw new IngestError('The Workable job search page holds another job.');
      const state = str(job.state)?.toLowerCase() ?? null;
      if (state === null) throw new IngestError('The Workable job search page names no state for this job.');
      if (state !== 'published') return { found: false };
      const company = workableJobsCompanyFacts(job.company);
      const name = options.companyName?.trim() || company?.name || '';
      const raw = workableJobsPosting(job, name);
      if (!raw) throw new IngestError('The Workable job search page holds no title for this job.');
      const location = isRecord(job.location) ? job.location : null;
      return {
        found: true,
        raw,
        company,
        ...companyIdsOf(job.company),
        place: { city: str(location?.city), region: str(location?.subregion), country: str(location?.countryName) }, // v39 FIX-W: region
      };
    }
  }
  // No answer of the site's API on the page: its JobPosting (EVIDENCE: the site's job pages carry one).
  const posting = pageJobPosting(page.html, workableJobsViewUrl(viewId));
  const identifier = posting?.identifier ? workableViewIdOfUuid(posting.identifier) : null;
  if (!posting || (identifier !== null && identifier !== viewId)) throw new IngestError('The Workable job search page holds no job.');
  const org = posting.hiringOrganization;
  const board = org?.sameAs.map((link) => workableJobsCompanyOf(link)).find(Boolean) ?? null;
  const name = options.companyName?.trim() || org?.name || '';
  return {
    found: true,
    raw: {
      sourceJobId: viewId,
      title: posting.title,
      company: { name },
      descriptionHtml: posting.descriptionHtml,
      url: workableJobsViewUrl(viewId),
      locations: [...posting.locations, ...(posting.remote ? (posting.applicantLocations.length > 0 ? posting.applicantLocations.map((place) => `Remote - ${place}`) : ['Remote']) : [])],
      workArrangement: posting.remote ? 'remote' : null,
      employmentText: posting.employmentText,
      salary: posting.salary,
      postedAt: posting.datePosted,
    },
    company: org ? { name: org.name, website: org.url, logoUrl: org.logo } : null,
    board,
    uid: null,
    place: { city: null, region: null, country: posting.applicantLocations[0] ?? null },
  };
}

/** A company's list, one page: its jobs, the next page's token, and the company's facts and uid. */
export interface WorkableJobsListPage {
  jobs: Json[];
  next: string | null;
  company: CompanyFacts | null;
  uid: string | null;
  total: number | null;
}

/** A company's answer (a page's state's, or the API's JSON) as one list page; null when it is no company's list. */
function listPageOf(data: unknown): WorkableJobsListPage | null {
  const body = isRecord(data) && isRecord(data.data) && !Array.isArray(data.jobs) ? data.data : data;
  if (!isRecord(body) || !Array.isArray(body.jobs)) return null;
  const next = str(body.nextPageToken);
  const uid = str(body.workableUid) ?? str(body.id);
  return {
    jobs: records(body.jobs),
    next: next && next.length <= 4096 ? next : null,
    company: workableJobsCompanyFacts(body),
    uid: uid && /^[0-9a-f-]{8,64}$/i.test(uid) ? uid.toLowerCase() : null,
    total: num(body.totalSize),
  };
}

/** The company's first page of jobs (its page on the site): null when the site has no such company (404). */
async function readCompanyFirstPage(http: IngestHttp, company: string, signal?: AbortSignal): Promise<WorkableJobsListPage | null> {
  const page = await readSitePage(http, workableJobsCompanyUrl(company), signal);
  const own = answerOf(workableJobsStateOf(page.html), 'companies', company);
  if (page.status === 404 || page.status === 410) {
    if (own && (num(own.status) === 404 || num(own.status) === 410)) return null;
    throw new IngestError('Workable job search answered without its own page for this company.');
  }
  const list = own && num(own.status) === 200 ? listPageOf(own.data) : null;
  if (!list) throw new IngestError("Workable job search answered without the company's jobs.");
  return list;
}

/** The company's next page of jobs, as the site's own page asks it (its API, with the token the last page gave). */
export const workableJobsNextPageUrl = (company: string, token: string) =>
  `https://${WORKABLE_JOBS_HOST}/api/v1/companies/${encodeURIComponent(company)}?pageToken=${encodeURIComponent(token)}`;

async function readCompanyNextPage(http: IngestHttp, company: string, token: string, signal?: AbortSignal): Promise<WorkableJobsListPage> {
  const answer = await http.getJson(workableJobsNextPageUrl(company, token), { signal, maxBytes: WORKABLE_JOBS_PAGE_MAX_BYTES });
  const list = listPageOf(answer.data);
  if (!list) throw new IngestError("Workable job search answered a page of the company's jobs without its jobs.");
  return list;
}

/** A source's company on the job search (its view id), or the plain refusal for a config that names none. */
export function workableJobsCompanyOfSource(config: Record<string, unknown>): string {
  const company = workableJobsCompanyOf(str(config.company) ?? '');
  if (!company) throw new SourceNeedsSettingError('This source names no company on Workable job search (jobs.workable.com/company/<id>). Edit the source and add it.');
  return company;
}

/**
 * v39 WORK (W2, W3): keeps a source's uid (the company's id on Workable) where it has none, or a different one; a read
 * that learns it once. In the caller's transaction or none.
 */
export async function keepSourceUid(db: DbQueries, sourceId: number, uid: string, now: string): Promise<void> {
  await db.run(
    `UPDATE job_sources SET config = jsonb_set(config, '{uid}', to_jsonb(CAST(? AS text))), updated_at = CAST(? AS timestamptz)
     WHERE id = ? AND COALESCE(config->>'uid', '') <> ?`,
    [uid, now, sourceId, uid],
  );
}

export const workableJobsAdapter = defineAdapter({
  kind: 'workable_jobs',
  label: 'Workable job search company',
  access: 'page',
  hosts: [WORKABLE_JOBS_HOST],
  robotsPaths(source) {
    try {
      const company = workableJobsCompanyOfSource(source.config);
      return [`/company/${company}`, `/api/v1/companies/${company}`];
    } catch {
      return [];
    }
  },
  async fetch(source, ctx) {
    assertNewReadAllowed(ctx.deps, NEW_READ);
    const company = workableJobsCompanyOfSource(source.config);
    const first = await readCompanyFirstPage(ctx.http, company, ctx.signal);
    if (!first) throw new SourceNotFoundError(`Workable job search has no company "${company}". Check the company's page address.`);
    const companyName = str(source.config.companyName) ?? first.company?.name ?? null;
    if (!companyName) throw new IngestError('Workable job search names no company for this source: add its name to the source.');
    // The company's id on Workable, kept on the source (a Workable account with that uid is the same company).
    if (first.uid && source.id > 0 && str(source.config.uid) !== first.uid) {
      await keepSourceUid(ctx.deps.db, source.id, first.uid, ctx.deps.now().toISOString());
    }
    const facts = first.company ? { ...first.company, name: null } : null;
    const failures: FetchFailure[] = [];
    const listed = new Map<string, RawPosting>();
    let unpublished = 0;
    const take = (jobs: readonly Json[]) => {
      for (const job of jobs) {
        const state = str(job.state)?.toLowerCase();
        if (state && state !== 'published') {
          unpublished += 1;
          continue;
        }
        const posting = workableJobsPosting(job, companyName);
        if (!posting) failures.push({ message: 'A listed job has no id or title.' });
        else if (!listed.has(posting.sourceJobId)) listed.set(posting.sourceJobId, facts ? withCompanyFacts(posting, facts, undefined) : posting);
      }
    };
    take(first.jobs);
    const limit = ctx.listingOnly ? 1 : constantsOf(ctx.deps).get('WORKABLE_JOBS_PAGES_PER_RUN');
    let pages = 1;
    let next = first.next;
    let failed = false;
    while (next && pages < limit) {
      try {
        const page = await readCompanyNextPage(ctx.http, company, next, ctx.signal);
        pages += 1;
        take(page.jobs);
        // A token seen again would read the same page for ever.
        next = page.next && page.next !== next ? page.next : null;
      } catch (error) {
        if (ctx.signal.aborted) throw error;
        const status = error instanceof IngestHttpError ? ` (HTTP ${error.status})` : '';
        failures.push({ message: `Page ${pages + 1} of the company's jobs could not be read${status}: the run stopped there, and nothing was closed.` });
        failed = true;
        break;
      }
    }
    const whole = !failed && next === null;
    ctx.log(
      `Workable job search ${company}: ${listed.size} jobs on ${pages} ${pages === 1 ? 'page' : 'pages'}` +
        `${first.total !== null ? ` of ${first.total}` : ''}${unpublished ? `, ${unpublished} not published` : ''}` +
        `${whole ? '' : ' (not the whole list: nothing closes by its absence)'}.`,
    );
    return { postings: [...listed.values()], complete: whole, failures };
  },
});

/** v39 WORK (W2): a job's view id as written (22 base58 characters) or a UUID's; null for anything else. */
export { workableViewId };
