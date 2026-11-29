import { DAY_MS, type JobVerifyReason } from '@tailorit/shared';
import type { AutofillFieldKind } from '@tailorit/shared/autofill';
import { DOVER_API_HOST, doverClientId, doverCompany, doverJobUrl } from '@tailorit/shared/sourcing';
import { constantsOf } from '../../../core/constants/index';
import type { DbQueries } from '../../../core/db/types';
import { assertNewReadAllowed, type NewReadKind } from '../../../core/http/identity';
import { withCompanyFacts } from '../boards/company';
import type { CompanyFacts } from '../boards/types';
import type { IngestHttp } from '../http';
import { storedSourceJobId } from '../normalize';
import { IngestError, SourceNeedsSettingError, SourceNotFoundError, type AdapterContext, type FetchFailure, type RawPosting, type RawQuestion, type SourceRecord } from '../types';
import { arrangementOf, isRecord, nameFromSlug, num, periodOf, records, str, type Json } from './common';
import { defineAdapter } from './define';
import { LISTED_ELSEWHERE, runListedReads } from './listed-reads'; // v391 FIX-S (D4): LISTED_ELSEWHERE

// v391 DOVER (SP v391 PLAN K-dover, K-common; SP v391 EVIDENCE.md §3; the owner, 2026-11-27): a company's Dover jobs, read
// from Dover's job API alone (keyless JSON, Django REST Framework; the owner's named exception to robots.txt, which
// disallows /api/: TailorIT asks no robots.txt for a platform's declared API requests, the shared descriptor's
// apiEndpoints). Dover's job pages (jobs.dover.com, an empty script-drawn shell) are never read.
//   - A job: GET https://app.dover.com/api/v1/inbound/application-portal-job/{job uuid}: { id, client_id (the company's
//     Dover id), client_name, client_logo, client_domain, title, user_provided_description (HTML), locations [{
//     location_type, location_option { display_name, city, state, country }, name, is_primary }], workplace_type,
//     compensation { lower_bound, upper_bound, currency_code, open_to_sharing_comp, salary_range_type, employment_type },
//     created, active, is_private, application_questions [{ question, input_type, required, question_type,
//     multiple_choice_options, max_selections, hidden, order_index }], ... }. An unknown (or deleted) job answers 404
//     {"detail":"Not found."}: gone, as `active: false` is. `is_private: true`: not public: a new link can't be read, and
//     a stored job is never closed for it. Its `referrer_display_name` (a person) is never read; the questions are kept
//     as the job's form's questions (questions only: ingest/questions.ts); the record itself is never kept.
//   - A company's list: GET https://app.dover.com/api/v1/careers-page/{company id}/jobs?limit=300&offset={n}: { count, next,
//     previous, results [{ id, title, locations, workplace_type, is_published, is_sample }] } (no text, no date, no
//     `active`), paged by `next` (an absolute address: only its offset is taken, on the same list). An unknown company id
//     answers 404. A job the list leaves out may still be open (the owner's own job is, EVIDENCE §3): the list is never
//     whole, so nothing closes by its absence; a job closes on its own record's 404 or `active: false` alone.
// A run reads the list, then each job's own record (adapters/listed-reads.ts: new ones first, at most DOVER_READS_PER_RUN,
// a listed one again after BOARD_PAGE_RECHECK_DAYS), and the source's stored open jobs its list leaves out, when due, so
// they keep being verified. Add job, an import's link and the re-checks read one job the same way (readDoverJob).
//
// A source: config `{ company, clientId?, companyName? }`: `company` the slug its links write, `clientId` the company's
// Dover id, learnt from a job's record (a link's read keeps it: boards/dover.ts sourceConfig; Add source reads a job link
// once; a run of a source with none learns it from another Dover source of the company that has it, else from one of the
// company's stored jobs, else it is refused in words). A new kind of read: the identity guard first ('feed_read').
//
// v391 FIX-S (SP v391 FIXES-391 D4; REVIEW391-beh M2): Dover's record names its company by id alone (client_id), never by
// a slug, so a link's slug can name another company than its job's. A source that knows its company's id never files or
// lists a record of another client: a link's read under it answers can't read in words (DOVER_OTHER_BOARD) and adds
// nothing under its company (boards/dover.ts); a run drops a listed item or a read record of another client (neither
// kept nor closed: adapters/listed-reads.ts LISTED_ELSEWHERE). The first learning of a source's id (from any link, Add
// source's or a run's) keeps the company name the record gave (`clientName`) and how it came (`clientIdFrom`), which
// Admin › Sources shows so an admin checks it before turning the source on.

const NEW_READ: NewReadKind = 'feed_read';

/** A company list's page size (the owner's `limit=300`). */
export const DOVER_PAGE_SIZE = 300;
/** The most of one answer read (a job's record runs to some kilobytes, a list page of 300 jobs to some tens). */
export const DOVER_ANSWER_MAX_BYTES = 4 * 1024 * 1024;
/** The stored jobs a run of a source with no company id reads, at most, to learn it. */
export const DOVER_LEARN_TRIES = 3;

/** A job's id and a company's Dover id: uuids. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A job's record's address. */
export const doverJobApiUrl = (id: string) => `https://${DOVER_API_HOST}/api/v1/inbound/application-portal-job/${encodeURIComponent(id)}`;
/** A company list's page's path (its query: the page). */
const listPath = (clientId: string) => `/api/v1/careers-page/${encodeURIComponent(clientId)}/jobs`;
/** A company list's page's address. */
export const doverListUrl = (clientId: string, offset: number) => `https://${DOVER_API_HOST}${listPath(clientId)}?limit=${DOVER_PAGE_SIZE}&offset=${offset}`;

/** The company a source's config names (its slug, lower case), or IngestError. */
export function doverCompanyOf(config: Record<string, unknown>): string {
  const company = doverCompany(str(config.company) ?? '');
  if (!company) throw new SourceNeedsSettingError('This source has no Dover company (jobs.dover.com/<company>). Edit the source and add it.');
  return company;
}

/** v391 FIX-S (D4): a link's answer when its job's record names another company than its source's (see the top). */
export const DOVER_OTHER_BOARD = "This Dover link's job belongs to another company's board. Check the link.";

/** The refusal of a run whose source has no company id and could learn none (see the top). */
export const noDoverClientIdMessage = (company: string) =>
  `TailorIT doesn't know this Dover company's id yet (jobs.dover.com/${company}): it learns it from one of the company's jobs. ` +
  'Add one of its job links (Add job, or Add source with the job\'s link), then run the source again.';

// ---------------------------------------------------------------------------------------------------------- one job

/** Plain text of one line (a label, an option): markup out, spaces folded. */
function lineOf(value: unknown): string {
  return typeof value === 'string'
    ? value
        .replace(/<[^>]*>/g, ' ')
        .replace(/[\p{Cc}\s]+/gu, ' ')
        .trim()
    : '';
}

/** A question's options' labels (strings, or records with a label or value). */
function optionLabelsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const labels = value.map((option) => (isRecord(option) ? lineOf(option.label ?? option.value ?? option.option ?? option.text) : lineOf(option)));
  return [...new Set(labels.filter((label) => label !== ''))];
}

/** A Dover question's field kind, from its input_type and its options. */
function questionKindOf(question: Json, options: readonly string[]): AutofillFieldKind {
  const type = (str(question.input_type) ?? '').toUpperCase();
  if (type === 'FILE_UPLOAD' || type.includes('FILE')) return 'file';
  if (type.includes('LONG') || type.includes('PARAGRAPH')) return 'textarea';
  if (type.includes('DATE')) return 'date';
  if (options.length > 0) return (num(question.max_selections) ?? 1) > 1 || type.includes('MULTI_SELECT') ? 'checkbox-group' : 'select';
  if (type.includes('BOOL') || type.includes('YES_NO') || type.includes('CHECKBOX')) return 'checkbox';
  return 'text';
}

/**
 * A job's application questions (questions only: the labels, kinds, options' labels and required marks), in the form's
 * order (order_index; those with none after, as given); a hidden one is skipped.
 */
export function doverQuestionsOf(value: unknown): RawQuestion[] {
  const items = records(value)
    .map((question, index) => ({ question, index, order: num(question.order_index) }))
    .filter(({ question }) => question.hidden !== true && lineOf(question.question) !== '')
    .sort((a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) || a.index - b.index);
  return items.map(({ question }) => {
    const options = optionLabelsOf(question.multiple_choice_options);
    return { label: lineOf(question.question), kind: questionKindOf(question, options), options, section: '', required: question.required === true };
  });
}

/** A location's place line ("Springfield, IL"; a remote one "Remote" or "Remote, <place>"). */
function placeOf(location: Json): string | null {
  const option = isRecord(location.location_option) ? location.location_option : {};
  const name = str(location.name) ?? str(option.display_name);
  if ((str(location.location_type) ?? '').toUpperCase() !== 'REMOTE') return name;
  if (!name) return 'Remote';
  return /\bremote\b/i.test(name) ? name : `Remote, ${name}`;
}

/** A job's (or a list item's) places, its arrangement and a country hint. */
function placesOf(item: Json): { places: string[]; arrangement: RawPosting['workArrangement']; country: string | null } {
  const locations = records(item.locations);
  const places = [...new Set(locations.map(placeOf).filter((place): place is string => Boolean(place)))];
  const types = locations.map((location) => str(location.location_type)).filter(Boolean);
  const arrangement = arrangementOf(item.workplace_type) ?? (types.length > 0 && types.every((type) => type!.toUpperCase() === 'REMOTE') ? 'remote' : null);
  const primary = locations.find((location) => location.is_primary === true) ?? locations[0];
  const option = primary && isRecord(primary.location_option) ? primary.location_option : {};
  const country = str(option.country);
  return { places, arrangement, country: country && /^[A-Za-z]{2}$/.test(country) ? country.toUpperCase() : null };
}

/** An employment type's words ("FULL_TIME" -> "Full-time"). */
function employmentWordsOf(value: unknown): string | null {
  const text = str(value);
  if (!text) return null;
  const words: Record<string, string> = { FULL_TIME: 'Full-time', PART_TIME: 'Part-time', CONTRACT: 'Contract', INTERNSHIP: 'Internship', TEMPORARY: 'Temporary' };
  return words[text.toUpperCase()] ?? text.replace(/_/g, ' ').toLowerCase().replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
}

/** A job's pay, when the company shares it (compensation; else its words, compensation_details). */
function payOf(data: Json): Pick<RawPosting, 'salary' | 'salaryText'> {
  const pay = isRecord(data.compensation) ? data.compensation : null;
  const min = pay ? num(pay.lower_bound) : null;
  const max = pay ? num(pay.upper_bound) : null;
  if (pay && pay.open_to_sharing_comp !== false && (min !== null || max !== null)) {
    return { salary: { min, max, currency: str(pay.currency_code)?.toUpperCase() ?? null, period: periodOf(pay.salary_range_type) } };
  }
  const words = str(data.compensation_details);
  return words && words.length <= 200 ? { salaryText: words } : {};
}

/** What a job's record says about its company: its name, logo and website (client_domain, without a scheme). */
export function doverCompanyFacts(data: Json): CompanyFacts {
  const domain = str(data.client_domain);
  const website = domain && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain) ? `https://${domain.toLowerCase()}` : null;
  return { name: str(data.client_name), logoUrl: str(data.client_logo), website };
}

/** A job's record as a RawPosting of `company`'s job (its link on jobs.dover.com); null with no id or title. */
export function doverPostingOfRecord(data: Json, company: string): RawPosting | null {
  const id = str(data.id)?.toLowerCase() ?? null;
  const title = str(data.title);
  if (!id || !UUID.test(id) || !title) return null;
  const { places, arrangement, country } = placesOf(data);
  const questions = doverQuestionsOf(data.application_questions);
  return {
    sourceJobId: id,
    title,
    company: { name: nameFromSlug(company) },
    descriptionHtml: str(data.user_provided_description),
    url: doverJobUrl(company, id),
    locations: places,
    countryHint: country,
    workArrangement: arrangement,
    employmentText: employmentWordsOf(isRecord(data.compensation) ? data.compensation.employment_type : null),
    ...payOf(data),
    postedAt: str(data.created),
    ...(questions.length > 0 ? { questions } : {}),
  };
}

/** A job's record, or null when Dover has no such job (404). Throws IngestHttpError when Dover fails, IngestError for another answer. */
export async function readDoverJobRecord(http: IngestHttp, id: string, signal?: AbortSignal): Promise<Json | null> {
  if (!UUID.test(id)) throw new IngestError('TailorIT does not know this Dover job.');
  const answer = await http.getJson(doverJobApiUrl(id.toLowerCase()), { signal, allow: [404], maxBytes: DOVER_ANSWER_MAX_BYTES, followRedirects: false });
  if (answer.status === 404) return null;
  if (answer.status >= 300 && answer.status < 400) throw new IngestError("Dover sent the job's read elsewhere.");
  if (!isRecord(answer.data)) throw new IngestError('Dover answered without a job.');
  if (str(answer.data.id)?.toLowerCase() !== id.toLowerCase()) throw new IngestError('Dover answered with another job.');
  return answer.data;
}

/**
 * One job's read: found (its posting, its company's facts, its company's Dover id), gone, or not public (can't read).
 * v391 FIX-S (D4): or another company's (`otherClient`: its record names another client than the source knows).
 */
export type DoverJobRead =
  | { found: true; raw: RawPosting; company: CompanyFacts; clientId: string | null }
  | { found: false }
  | { found: false; unreadable: JobVerifyReason }
  | { found: false; otherClient: true };

/**
 * One job of `company` read from its record (see the top): gone on a 404 or `active: false`; can't read (`unlisted`)
 * when it is not public (`is_private`: never a close). Named by the source's companyName (fetchPosting and the run apply
 * the record's company facts after it), else the record's client_name, else the slug made readable. v391 FIX-S (D4):
 * `knownClientId`, the id its source knows: a record that names another client is `otherClient` (before any other
 * sign: another company's closed or private job says nothing about this company's board).
 */
export async function readDoverJob(
  http: IngestHttp,
  id: string,
  company: string,
  signal?: AbortSignal,
  knownClientId: string | null = null,
): Promise<DoverJobRead> {
  const data = await readDoverJobRecord(http, id, signal);
  const client = data ? doverClientId(data.client_id) : null; // v391 FIX-S (D4)
  if (knownClientId && client && client !== knownClientId) return { found: false, otherClient: true };
  if (!data || data.active === false) return { found: false };
  // v391 FIX-S (SP v391 FIXES-391 D9 ux-L6): `unlisted`, as HiBob's ("The posting is not on its board's public list."):
  // can't read, never a close.
  if (data.is_private === true) return { found: false, unreadable: 'unlisted' };
  const raw = doverPostingOfRecord(data, company);
  if (!raw) throw new IngestError("Dover's job has no title.");
  return { found: true, raw, company: doverCompanyFacts(data), clientId: client };
}

// ------------------------------------------------------------------------------------------------------- the list

/** A company's list as read: its jobs by id (in its order), whether it was read to its end, and its own failures. */
export interface DoverList {
  listed: Map<string, RawPosting>;
  /** The list's own count (Dover's `count`), or null. */
  count: number | null;
  /** Every page was read to the last (`next` null), under the run's cap. */
  toEnd: boolean;
  failures: FetchFailure[];
  /** v391 FIX-S (D4): items the list named of another client (dropped). */
  elsewhere: number;
}

/** A list item as a posting (its title and places: the list's own fields); null with no id or title. */
export function doverListPosting(item: Json, company: string, companyName: string | null): RawPosting | null {
  const id = str(item.id)?.toLowerCase() ?? null;
  const title = str(item.title);
  if (!id || !UUID.test(id) || !title) return null;
  const { places, arrangement, country } = placesOf(item);
  return {
    sourceJobId: id,
    title,
    company: { name: companyName ?? nameFromSlug(company) },
    url: doverJobUrl(company, id),
    locations: places,
    countryHint: country,
    workArrangement: arrangement,
  };
}

/** The offset a page's `next` names on the same list, past `offset`; null at the list's end, NaN for another address. */
function nextOffsetOf(next: unknown, clientId: string, offset: number): number | null {
  if (next === null || next === undefined) return null;
  try {
    const url = new URL(String(next));
    const value = Number(url.searchParams.get('offset'));
    const same = url.protocol === 'https:' && url.hostname === DOVER_API_HOST && url.pathname === listPath(clientId);
    return same && Number.isInteger(value) && value > offset ? value : Number.NaN;
  } catch {
    return Number.NaN;
  }
}

/**
 * A company's list (see the top), at most `max` jobs: 'gone' when Dover knows no such company id (its first page's 404).
 * Throws IngestHttpError when Dover fails, IngestError for an answer that is no list.
 */
export async function readDoverList(
  http: IngestHttp,
  clientId: string,
  company: string,
  companyName: string | null,
  max: number,
  signal?: AbortSignal,
): Promise<DoverList | 'gone'> {
  const listed = new Map<string, RawPosting>();
  const failures: FetchFailure[] = [];
  let count: number | null = null;
  let toEnd = false;
  let elsewhere = 0; // v391 FIX-S (D4): listed items that name another client
  for (let offset = 0, page = 0; page <= Math.ceil(max / DOVER_PAGE_SIZE); page += 1) {
    const answer = await http.getJson(doverListUrl(clientId, offset), { signal, allow: [404], maxBytes: DOVER_ANSWER_MAX_BYTES, followRedirects: false });
    if (answer.status === 404 && offset === 0) return 'gone';
    if (answer.status === 404) break; // a list that shrank meanwhile: read in part
    if (answer.status >= 300 && answer.status < 400) throw new IngestError("Dover sent the company's list elsewhere.");
    if (!isRecord(answer.data) || !Array.isArray(answer.data.results)) throw new IngestError("Dover's careers-page list answered with no jobs.");
    count = num(answer.data.count) ?? count;
    let added = 0;
    for (const item of records(answer.data.results)) {
      // A sample job (Dover's own demo) or one not published is none of the company's open jobs.
      if (item.is_sample === true || item.is_published === false) continue;
      // v391 FIX-S (D4): an item that names another client (the list names none as seen; if it ever does) is dropped.
      const client = doverClientId(item.client_id);
      if (client && client !== clientId.toLowerCase()) {
        elsewhere += 1;
        continue;
      }
      const posting = doverListPosting(item, company, companyName);
      if (!posting) {
        failures.push({ message: 'A listed Dover job has no id or title.' });
        continue;
      }
      const id = storedSourceJobId(posting.sourceJobId);
      if (listed.has(id)) continue;
      if (listed.size >= max) break;
      listed.set(id, posting);
      added += 1;
    }
    const next = nextOffsetOf(answer.data.next, clientId, offset);
    if (next === null) {
      toEnd = listed.size < max || count === listed.size;
      break;
    }
    // Another address, a page that named nothing new, or the run's cap: read in part.
    if (Number.isNaN(next) || added === 0 || listed.size >= max) break;
    offset = next;
  }
  return { listed, count, toEnd, failures, elsewhere };
}

// ------------------------------------------------------------------------------------------------- a company's id

/** What a source learnt of its company: its id, the company name its job's record gave, and how (v391 FIX-S, D4). */
interface DoverLearnt {
  clientId: string;
  clientName: string | null;
  clientIdFrom: string;
}

/**
 * Keeps a company id a run learnt on its source, where the source has none. v391 FIX-S (D4): with the company name the
 * record gave and how it came (`clientIdFrom`), together.
 */
async function keepDoverClientId(db: DbQueries, sourceId: number, learnt: DoverLearnt, now: string): Promise<void> {
  const values = { clientId: learnt.clientId, ...(learnt.clientName ? { clientName: learnt.clientName } : {}), clientIdFrom: learnt.clientIdFrom };
  await db.run(
    `UPDATE job_sources SET config = config || CAST(? AS jsonb), updated_at = CAST(? AS timestamptz)
     WHERE id = ? AND kind = 'dover' AND COALESCE(config->>'clientId', '') = ''`,
    [JSON.stringify(values), now, sourceId],
  );
}

/**
 * The company id a run reads the list by (see the top): the source's own, else another Dover source's of the same company,
 * else the one a stored job of the company names (at most DOVER_LEARN_TRIES job reads), kept on the source; else
 * IngestError in words (noDoverClientIdMessage). Throws as readDoverJobRecord for a read that failed.
 */
export async function doverClientIdOf(source: SourceRecord, ctx: AdapterContext, company: string): Promise<string> {
  const own = doverClientId(source.config.clientId);
  if (own) return own;
  const db = ctx.deps.db;
  const known = await db.one<{ client_id: string | null; client_name: string | null; client_from: string | null }>(
    `SELECT config->>'clientId' AS client_id, config->>'clientName' AS client_name, config->>'clientIdFrom' AS client_from FROM job_sources
     WHERE kind = 'dover' AND lower(config->>'company') = ? AND COALESCE(config->>'clientId', '') <> '' ORDER BY enabled DESC, id LIMIT 1`,
    [company],
  );
  // v391 FIX-S (D4): what was learnt, with the company name its record gave and how (another source's own, as it came).
  let learnt: DoverLearnt | null = null;
  const sibling = doverClientId(known?.client_id);
  if (sibling) learnt = { clientId: sibling, clientName: known?.client_name ?? null, clientIdFrom: known?.client_from || 'run' };
  let from = 'another Dover source of the company';
  if (!learnt) {
    const jobs = await db.all<{ source_job_id: string }>(
      `SELECT l.source_job_id FROM job_source_links l JOIN job_sources s ON s.id = l.source_id
       WHERE s.kind = 'dover' AND lower(s.config->>'company') = ? ORDER BY (l.missing_since IS NULL) DESC, l.last_seen_at DESC LIMIT ?`,
      [company, DOVER_LEARN_TRIES],
    );
    for (const job of jobs) {
      if (!UUID.test(job.source_job_id)) continue;
      const record = await readDoverJobRecord(ctx.http, job.source_job_id, ctx.signal);
      const clientId = doverClientId(record?.client_id);
      if (clientId) {
        learnt = { clientId, clientName: str(record?.client_name), clientIdFrom: 'run' };
        break;
      }
    }
    from = 'one of its jobs';
  }
  if (!learnt) throw new SourceNeedsSettingError(noDoverClientIdMessage(company));
  if (source.id > 0) await keepDoverClientId(db, source.id, learnt, ctx.deps.now().toISOString());
  ctx.log(`Dover ${company}: learnt the company's Dover id from ${from}.`);
  return learnt.clientId;
}

/** The source's stored open jobs (ids as stored), read again when due though its list leaves them out. */
async function storedOpenJobs(db: DbQueries, sourceId: number, limit: number): Promise<string[]> {
  const rows = await db.all<{ source_job_id: string }>(
    'SELECT source_job_id FROM job_source_links WHERE source_id = ? AND missing_since IS NULL ORDER BY source_job_id LIMIT ?',
    [sourceId, limit],
  );
  return rows.map((row) => row.source_job_id).filter((id) => UUID.test(id));
}

export const doverAdapter = defineAdapter({
  kind: 'dover',
  label: 'Dover company',
  access: 'api',
  hosts: [DOVER_API_HOST],
  // Its API requests alone (a job's record, the company's list): robots.txt is never asked of them (the kind's verdict is
  // not_applicable); a source that has no company id yet names the job's read.
  robotsPaths(source) {
    try {
      doverCompanyOf(source.config);
    } catch {
      return [];
    }
    const clientId = doverClientId(source.config.clientId);
    const job = '/api/v1/inbound/application-portal-job/00000000-0000-4000-8000-000000000000';
    return clientId ? [`${listPath(clientId)}?limit=${DOVER_PAGE_SIZE}&offset=0`, job] : [job];
  },
  async fetch(source, ctx) {
    assertNewReadAllowed(ctx.deps, NEW_READ);
    const company = doverCompanyOf(source.config);
    const named = str(source.config.companyName);
    const clientId = await doverClientIdOf(source, ctx, company);
    const constants = constantsOf(ctx.deps);
    const list = await readDoverList(ctx.http, clientId, company, named, constants.get('DOVER_LIST_MAX'), ctx.signal);
    if (list === 'gone') throw new SourceNotFoundError(`Dover has no careers page for this company's Dover id (jobs.dover.com/${company}).`);
    ctx.log(
      `Dover ${company}: ${list.listed.size} jobs listed${list.toEnd ? '' : ' (the list was read in part)'}; ` +
        'a job its list leaves out is never closed for it.',
    );
    if (list.elsewhere > 0) ctx.log(`Dover ${company}: ${list.elsewhere} listed jobs named another company's Dover id: left out.`); // v391 FIX-S (D4)
    const runs = !ctx.listingOnly && source.id > 0;
    // The source's stored open jobs its list leaves out are read again when due (a job off its company's list may be open).
    const listed = new Map(list.listed);
    if (runs) {
      for (const id of await storedOpenJobs(ctx.deps.db, source.id, constants.get('DOVER_LIST_MAX'))) {
        if (!listed.has(id)) listed.set(id, { sourceJobId: id, title: '', company: { name: named ?? nameFromSlug(company) }, url: doverJobUrl(company, id) });
      }
    }
    return runListedReads(source, ctx, {
      label: `Dover ${company}`,
      host: DOVER_API_HOST,
      listed,
      whole: false, // not listed is not closed (the owner's own job is off its list)
      failures: list.failures,
      read: async (_id, item) => {
        const read = await readDoverJob(ctx.http, item.sourceJobId, company, ctx.signal, clientId);
        // v391 FIX-S (D4): another company's job (its record names another client): neither kept here nor closed.
        if ('otherClient' in read) return LISTED_ELSEWHERE;
        if (!read.found) {
          if ('unreadable' in read) throw new IngestError(`Dover's job ${item.sourceJobId} is not public now: kept as it is.`);
          return null;
        }
        const raw = withCompanyFacts(read.raw, read.company, source.config);
        return raw.locations && raw.locations.length > 0 ? raw : { ...raw, locations: item.locations ?? [] };
      },
      budget: runs ? constants.get('DOVER_READS_PER_RUN') : 0,
      recheckMs: runs ? constants.get('BOARD_PAGE_RECHECK_DAYS') * DAY_MS : 0,
      readAllWhenDone: list.toEnd, // v391 DOVER (listed-reads.ts): a run that read all it planned succeeds
    });
  },
});
