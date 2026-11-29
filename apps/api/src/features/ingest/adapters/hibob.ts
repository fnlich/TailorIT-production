import { hibobCompany, hibobJobUrl } from '@tailorit/shared/sourcing';
import { assertNewReadAllowed, type NewReadKind } from '../../../core/http/identity';
import { isoOf, placeOfParts } from '../career/jsonld';
import type { IngestHttp } from '../http';
import { IngestError, SourceNeedsSettingError, type FetchFailure, type RawPosting, type RawSalary } from '../types';
import { arrangementOf, isRecord, num, periodOf, records, str, type Json } from './common';
import { defineAdapter } from './define';
import { REDIRECT_STATUSES } from './page-boards';

// v391 MORE-A (SP v391 PLAN M-e, M-g; SP v391 EVIDENCE-3 §1, read 2026-11-27): a company's HiBob careers site as a source,
// <company>.careers.hibob.com (config `{ company, companyName? }`). Its job data is one keyless JSON list,
// GET https://<company>.careers.hibob.com/api/job-ad with the header `companyIdentifier: <company>` (the site's own
// subdomain, which HiBob's page sends with every call: a name, never a key). The answer holds every published job with its
// whole text (no paging, no total): { filterGroups, jobAdDetails: [{ id (uuid), title, department, employmentType,
// country, description, requirements, responsibilities, benefits (HTML), sectionLabels (their headings), publishedAt,
// workspaceTypeId, payTransparency{Min,Max}Salary, ...Currency, ...PayPeriod, hideLocationInformation,
// postingLocations: [{ city, region, country }] }], jobOpeningMetadata (field definitions: never read) }.
//   - A job missing from the list is not published: a run's list is whole (two whole lists without it close it:
//     store.ts), a link's read of it can't verify it (unlisted), never a close. There is no read of one job (its
//     /api/job-ad/<id> answers 404 for every id: no closed sign).
//   - 401 (no header, or a company HiBob doesn't know: its names all resolve) is a stop: the ingest client holds the host
//     and sends nothing more there.
//   - The list names no employer (its page's title is "Careers"): the source's Company name names its jobs (a run is
//     refused in words without one; a link's read leaves it empty, so Add job asks for it). Never the subdomain.
// The list is HiBob's job data API (v391 ROBOTS: read without robots.txt). A new kind of read: the identity guard first.

const NEW_READ: NewReadKind = 'feed_read';

/** The most of the list read (13 jobs with their text were 13 kB): 16 MB. Past it the run fails (413). */
export const HIBOB_LIST_MAX_BYTES = 16 * 1024 * 1024;
/** A job's id: a UUID. */
const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A run's refusal of a HiBob source with no Company name (Add source asks for it). */
export const HIBOB_NEEDS_COMPANY =
  "This HiBob source names no company, and HiBob's careers site doesn't name it. Edit the source and type its Company name.";

/** A company's list (HiBob's job data API). */
export const hibobListUrl = (company: string) => `https://${company}.careers.hibob.com/api/job-ad`;

/** The company a source's config names (lower case), or IngestError. */
export function hibobCompanyOf(config: Record<string, unknown>): string {
  const company = hibobCompany(str(config.company) ?? '');
  if (!company) throw new SourceNeedsSettingError('This source has no HiBob company (<company>.careers.hibob.com). Edit the source and add it.');
  return company;
}

/** A company's list as read: its jobs, by id in lower case, in the list's order. */
export interface HibobList {
  jobs: Map<string, Json>;
  /** Entries with no id (named in a run's failures). */
  failures: FetchFailure[];
}

/**
 * Reads a company's list (one request, the header HiBob's page sends; a redirect is never followed). Throws
 * IngestHttpError when HiBob fails or refuses (a 401 holds the host), IngestError when it answers no list.
 */
export async function readHibobList(http: IngestHttp, company: string, signal?: AbortSignal): Promise<HibobList> {
  const answer = await http.getJson(hibobListUrl(company), {
    signal,
    maxBytes: HIBOB_LIST_MAX_BYTES,
    followRedirects: false,
    headers: { companyIdentifier: company },
  });
  if (REDIRECT_STATUSES.includes(answer.status)) throw new IngestError("HiBob sent the company's job list elsewhere: TailorIT tries again later.");
  const details = isRecord(answer.data) ? answer.data.jobAdDetails : undefined;
  if (!Array.isArray(details)) throw new IngestError(`HiBob answered without the job list of "${company}".`);
  const jobs = new Map<string, Json>();
  const failures: FetchFailure[] = [];
  for (const item of records(details)) {
    const id = str(item.id);
    if (!id || !JOB_ID.test(id)) failures.push({ message: 'A listed job has no HiBob id.' });
    else if (!jobs.has(id.toLowerCase())) jobs.set(id.toLowerCase(), item);
  }
  return { jobs, failures };
}

/** Text as HTML text (a heading's words). */
const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A job's four text parts, in HiBob's order, each under its heading (the job's own, else the part's name). */
const PARTS: ReadonlyArray<readonly [key: string, heading: string | null]> = [
  ['description', null],
  ['requirements', 'Requirements'],
  ['responsibilities', 'Responsibilities'],
  ['benefits', 'Benefits'],
];

/** A job's text as one HTML document (see PARTS), or null when it has none. */
export function hibobDescriptionOf(item: Json): string | null {
  const labels = isRecord(item.sectionLabels) ? item.sectionLabels : {};
  const html = PARTS.map(([key, heading]) => {
    const body = str(item[key]);
    if (!body) return '';
    const label = str(labels[key]) ?? heading;
    return `${label ? `<h3>${escapeHtml(label)}</h3>` : ''}${body}`;
  }).join('');
  return html || null;
}

/** A job's pay (HiBob's pay transparency fields), or null. */
function salaryOf(item: Json): RawSalary | null {
  const min = num(item.payTransparencyMinSalary);
  const max = num(item.payTransparencyMaxSalary);
  if (min === null && max === null) return null;
  const currency = str(item.payTransparencySalaryCurrency)?.toUpperCase() ?? null;
  return { min, max, currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : null, period: periodOf(item.payTransparencySalaryPayPeriod) };
}

/** A job's places: each posting location (city, region, country), else its country; a remote job with none: Remote. */
function placesOf(item: Json, remote: boolean): string[] {
  const hidden = item.hideLocationInformation === true;
  const places = records(item.postingLocations)
    .map((place) => placeOfParts(hidden ? null : str(place.city), hidden ? null : str(place.region), str(place.country)))
    .filter((place): place is string => Boolean(place));
  const unique = [...new Set(places)];
  if (unique.length === 0 && str(item.country)) unique.push(str(item.country)!);
  return unique.length === 0 && remote ? ['Remote'] : unique;
}

/** One listed job as a RawPosting of `company`'s list, named `companyName` (the source's; '' for none); null without a title. */
export function hibobPosting(item: Json, company: string, companyName: string): RawPosting | null {
  const id = str(item.id)?.toLowerCase();
  const title = str(item.title);
  if (!id || !JOB_ID.test(id) || !title) return null;
  const workArrangement = arrangementOf(item.workspaceTypeId ?? item.workspaceType);
  return {
    sourceJobId: id,
    title,
    company: { name: companyName },
    descriptionHtml: hibobDescriptionOf(item),
    url: hibobJobUrl(company, id),
    locations: placesOf(item, workArrangement === 'remote'),
    workArrangement,
    employmentText: str(item.employmentType),
    department: str(item.department),
    salary: salaryOf(item),
    postedAt: isoOf(item.publishedAt),
  };
}

export const hibobAdapter = defineAdapter({
  kind: 'hibob',
  label: 'HiBob careers site',
  access: 'api',
  hosts: ['*.careers.hibob.com'],
  // Its list alone (HiBob's job data API).
  robotsPaths(source) {
    try {
      hibobCompanyOf(source.config);
      return ['/api/job-ad'];
    } catch {
      return [];
    }
  },
  async fetch(source, ctx) {
    assertNewReadAllowed(ctx.deps, NEW_READ);
    const company = hibobCompanyOf(source.config);
    // A run needs the source's Company name (nothing is sent without one); a listing-only read (Test, a discovery check)
    // stores nothing, so it names none.
    const companyName = str(source.config.companyName) ?? (ctx.listingOnly ? '' : null);
    if (companyName === null) throw new SourceNeedsSettingError(HIBOB_NEEDS_COMPANY);
    const list = await readHibobList(ctx.http, company, ctx.signal);
    const postings: RawPosting[] = [];
    const failures = [...list.failures];
    for (const [id, item] of list.jobs) {
      const posting = hibobPosting(item, company, companyName);
      if (posting) postings.push(posting);
      else failures.push({ sourceJobId: id, message: `Job ${id} has no title.` });
    }
    ctx.log(`HiBob ${company}: ${postings.length} jobs.`);
    // The list is every published job: one it no longer names closes after two whole lists (store.ts).
    return { postings, complete: true, failures };
  },
});
