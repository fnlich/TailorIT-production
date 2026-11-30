import { decodeHtmlEntities, htmlToText, linkKey, type SalaryPeriod } from '@tailorit/shared'; // v39 GH: linkKey
import { greenhouseEmbedUrl, greenhouseToken } from '@tailorit/shared/sourcing'; // v38 FRAME: the board registry's normaliser; v39 GH: greenhouseEmbedUrl
import { companySourceText } from '../../companies/about';
import { registrableDomain } from '../../companies/domain'; // v39 GH (G6)
import { ghJobIdOf } from '../career/keys'; // v39 GH (G6)
import { ghjidKeyOf, tidyKeys } from '../keys'; // v39 GH (G6)
import { IngestHttpError } from '../http';
import { IngestError, SourceNotFoundError, type FetchFailure, type ListingValidators, type RawPosting, type RawSalary } from '../types';
import { arrangementOf, configText, isRecord, num, periodOf, records, str, type Json } from './common';
import { conditionalOf, defineAdapter, notModifiedResult } from './define';

// Greenhouse job boards: GET boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true (content is entity-escaped
// HTML). Pay ranges are only on the per-job endpoint (?pay_transparency=true): asked for postings never checked
// before, at most PAY_CHECKS_PER_RUN a run.

export const GREENHOUSE_API = 'https://boards-api.greenhouse.io/v1/boards';
export const PAY_CHECKS_PER_RUN = 50;

/** v38 FRAME: the board token as typed (the shared board registry's GREENHOUSE_BOARD normaliser). */
export { greenhouseToken };

interface MetadataReading {
  arrangement: string | null;
  employment: string | null;
  salary: RawSalary | null;
  salaryText: string | null;
}

function metadataValueText(value: unknown): string | null {
  if (Array.isArray(value)) return value.map(str).filter(Boolean).join(', ') || null;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return str(value);
}

/** What a board's custom fields say about pay, arrangement and type (names vary by board). */
function readMetadata(metadata: Json[]): MetadataReading {
  const out: MetadataReading = { arrangement: null, employment: null, salary: null, salaryText: null };
  for (const entry of metadata) {
    const name = str(entry.name)?.toLowerCase() ?? '';
    const value = entry.value;
    if (/salary|compensation|pay\b|pay range|base pay|wage/.test(name)) {
      if (isRecord(value) && (num(value.min_value) !== null || num(value.max_value) !== null)) {
        out.salary = { min: num(value.min_value), max: num(value.max_value), currency: str(value.unit), period: null };
      } else if (isRecord(value) && num(value.value) !== null) {
        out.salary = { min: num(value.value), max: num(value.value), currency: str(value.unit), period: null };
      } else {
        out.salaryText ??= metadataValueText(value);
      }
    } else if (/workplace|remote|location type|work type|arrangement|work model|work location/.test(name)) {
      out.arrangement ??= metadataValueText(value);
    } else if (/employment|job type|time type|commitment|position type|schedule/.test(name)) {
      out.employment ??= metadataValueText(value);
    }
  }
  return out;
}

/** A pay period a range's blurb states in so many words ("Contract day rate", "per hour", "annual base"). */
const BLURB_PERIODS: ReadonlyArray<readonly [SalaryPeriod, RegExp]> = [
  ['hour', /\bhour(?:ly)?\b|\bper\s+hour\b/i],
  ['day', /\b(?:day|daily)\s+rate\b|\bper\s+day\b|\bdaily\b|\bper\s+diem\b/i],
  ['week', /\bweek(?:ly)?\s+rate\b|\bper\s+week\b|\bweekly\b/i],
  ['month', /\bmonth(?:ly)?\s+rate\b|\bper\s+month\b|\bmonthly\b/i],
  ['year', /\bper\s+(?:year|annum)\b|\bannual(?:ly)?\b|\byearly\b/i],
];

/** The period the blurb names first (by where it is written), or null when it names none. */
function blurbPeriod(blurb: string): SalaryPeriod | null {
  let first: { period: SalaryPeriod; at: number } | null = null;
  for (const [period, pattern] of BLURB_PERIODS) {
    const at = blurb.search(pattern);
    if (at >= 0 && (!first || at < first.at)) first = { period, at };
  }
  return first?.period ?? null;
}

/**
 * The pay range of a per-job answer: the first range's currency, its lowest minimum and highest maximum. Its period is
 * the range's title's ("Day rate", "Hourly"), else the one its blurb names first, else read from its size (under 1,000
 * an hour, else a year): a £500-£650 day rate is a day's pay, never an hour's.
 */
export function payRangeOf(detail: unknown): RawSalary | null {
  if (!isRecord(detail)) return null;
  const ranges = records(detail.pay_input_ranges);
  if (ranges.length === 0) return null;
  const currency = str(ranges[0]!.currency_type) ?? 'USD';
  const same = ranges.filter((range) => (str(range.currency_type) ?? 'USD') === currency);
  const mins = same.map((range) => num(range.min_cents)).filter((value): value is number => value !== null && value > 0);
  const maxes = same.map((range) => num(range.max_cents)).filter((value): value is number => value !== null && value > 0);
  if (mins.length === 0 && maxes.length === 0) return null;
  const min = mins.length ? Math.min(...mins) / 100 : null;
  const max = maxes.length ? Math.max(...maxes) / 100 : null;
  const blurb = htmlToText(decodeHtmlEntities(String(same[0]!.blurb ?? '')));
  const top = max ?? min ?? 0;
  const period = periodOf(same[0]!.title) ?? blurbPeriod(blurb) ?? (top < 1000 ? 'hour' : 'year');
  const title = str(same[0]!.title);
  return { min, max, currency, period, raw: title ? `${title}` : null };
}

/** v392 FIX-T (DT1): a board's region as greenhouseEmbedUrl takes it: '' for Greenhouse's global boards, 'eu.' for its EU ones. */
export type GreenhouseRegion = '' | 'eu.';

/** v392 FIX-T (DT1): a Greenhouse EU board's own address (job-boards.eu.greenhouse.io, boards.eu.greenhouse.io). */
const GREENHOUSE_EU_ADDRESS = /^https:\/\/(?:job-)?boards\.eu\.greenhouse\.io\//i;

/** v392 FIX-T (DT1): the region a board's own address names ('eu.' on an EU board's host, else ''). */
export function greenhouseRegionOf(address: string | null | undefined): GreenhouseRegion {
  return GREENHOUSE_EU_ADDRESS.test(address ?? '') ? 'eu.' : '';
}

/** v39 GH (G6): Greenhouse's own hosts (a posting's absolute_url there is the board's own page of it). */
const GREENHOUSE_HOST = /(?:^|\.)greenhouse\.io$/;

/** Whether an absolute_url is on Greenhouse's own hosts (false for a company's site, or no address). */
function onGreenhouse(address: string): boolean {
  try {
    return GREENHOUSE_HOST.test(new URL(address).hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * v39 GH (SP v39 PLAN G6; the owner's "report embedded link (not full career link)"): a posting whose absolute_url is on
 * the company's own site (a board on its domain: https://www.acme.com/job/<id>?gh_jid=<id>) is applied to on the board's
 * embed form, built from the board the read asked (`board`: a run's source token, a link read's board, both answered by
 * Greenhouse's API) and the posting's id, never from a link a person gave; the company page is kept as its keys (`link`,
 * and `ghjid` when it names the id in ?gh_jid=) and as `pageUrl`. A Greenhouse-hosted absolute_url is the Apply link
 * as before. Without `board`, absolute_url as before. v392 FIX-T (SP v392 FIXES-392 DT1; REVIEW392-beh MEDIUM-1): the
 * form on the board's region's host (`region` 'eu.': job-boards.eu.greenhouse.io, as the board's own links write it).
 */
function applyLinkOf(absolute: string, id: string, board: string | undefined, region: GreenhouseRegion = ''): Pick<RawPosting, 'url' | 'pageUrl' | 'keys'> {
  const token = board ? greenhouseToken(board) : '';
  if (!token || onGreenhouse(absolute)) return { url: absolute };
  const domain = ghJobIdOf(absolute) === id ? registrableDomain(absolute) : null;
  const page = linkKey(absolute);
  const ghjid = domain ? ghjidKeyOf(domain, id) : null;
  const keys = tidyKeys([page ? { kind: 'link', key: page } : null, ghjid ? { kind: 'ghjid', key: ghjid } : null]);
  return { url: greenhouseEmbedUrl(token, id, region), pageUrl: absolute, ...(keys.length > 0 ? { keys } : {}) };
}

/**
 * One listed job as a RawPosting (the company name and pay come from the caller). v39 GH (G6): `board`, the board the
 * read asked, makes a company-site posting's Apply link the board's embed form (applyLinkOf). v392 FIX-T (DT1): on the
 * board's region's host (`region`).
 */
export function greenhousePosting(job: Json, companyName: string, board?: string, region: GreenhouseRegion = ''): RawPosting | null {
  const id = str(job.id);
  const title = str(job.title);
  const url = str(job.absolute_url);
  if (!id || !title || !url) return null;
  const metadata = readMetadata(records(job.metadata));
  const location = isRecord(job.location) ? str(job.location.name) : null;
  const offices = records(job.offices)
    .map((office) => str(office.location) ?? str(office.name))
    .filter((name): name is string => Boolean(name));
  return {
    sourceJobId: id,
    title,
    company: { name: str(job.company_name) ?? companyName },
    descriptionHtml: decodeHtmlEntities(String(job.content ?? '')),
    ...applyLinkOf(url, id, board, region), // v39 GH (G6): url, and a company page's pageUrl and keys; v392 FIX-T (DT1): region
    // The location line names the places; offices only when it is empty.
    locations: location ? [location] : offices,
    workArrangement: arrangementOf(metadata.arrangement),
    arrangementText: metadata.arrangement,
    employmentText: metadata.employment,
    department: records(job.departments).map((department) => str(department.name)).find(Boolean) ?? null,
    salary: metadata.salary,
    salaryText: metadata.salaryText,
    postedAt: str(job.first_published) ?? str(job.updated_at),
    updatedAt: str(job.updated_at),
    salaryPending: true,
  };
}

export const greenhouseAdapter = defineAdapter({
  kind: 'greenhouse',
  label: 'Greenhouse job board',
  access: 'api',
  hosts: ['boards-api.greenhouse.io'],
  // v392 ROBOTS2 (SP v392 PLAN R-c): no robotsPaths: a job platform's host, so its sources have no robots.txt verdict.
  async fetch(source, ctx) {
    const token = greenhouseToken(configText(source.config, 'token', 'Greenhouse board token'));
    const base = `${GREENHOUSE_API}/${encodeURIComponent(token)}`;
    let validators: ListingValidators | null = null;
    const listing = await ctx.http.getJson(`${base}/jobs?content=true`, {
      signal: ctx.signal,
      allow: [404],
      ...conditionalOf(ctx),
      meta: (meta) => (validators = { etag: meta.etag, lastModified: meta.lastModified }),
    });
    // v30 S1-API: unchanged since the last complete listing: nothing else is read (no board name, no pay checks).
    if (listing.status === 304) return notModifiedResult();
    if (listing.status === 404) {
      throw new SourceNotFoundError(`Greenhouse has no job board "${token}". Check the board token (boards.greenhouse.io/<token>).`);
    }
    if (!isRecord(listing.data) || !Array.isArray(listing.data.jobs)) {
      throw new IngestError(`Greenhouse board "${token}" answered without a job list.`);
    }
    // The board's display name, for postings that carry none (best effort: the listing is what matters). v30 INT-3 (E0-API's
    // note, 13 §3.2): its intro too, the company's own words: every posting carries it as its company's about text, which
    // resolveCompany keeps in the board's source row as the summary (source_text).
    let boardName: string | null = null;
    let boardIntro: string | null = null;
    try {
      const board = await ctx.http.getJson(base, { signal: ctx.signal, allow: [404] });
      if (isRecord(board.data)) {
        boardName = str(board.data.name);
        boardIntro = companySourceText(decodeHtmlEntities(String(board.data.content ?? '')));
      }
    } catch (error) {
      if (ctx.signal.aborted) throw error;
    }
    const companyName = str(source.config.companyName) ?? boardName ?? token;
    // v392 FIX-T (DT1): a board whose own postings' links are on Greenhouse's EU host is an EU board: its postings on the
    // company's site take the EU host's embed form, as its link reads do (a source keeps no region).
    const region: GreenhouseRegion = records(listing.data.jobs).some((job) => greenhouseRegionOf(str(job.absolute_url)) === 'eu.') ? 'eu.' : '';

    const failures: FetchFailure[] = [];
    const postings: RawPosting[] = [];
    for (const job of records(listing.data.jobs)) {
      const posting = greenhousePosting(job, companyName, token, region); // v39 GH (G6): the board the run reads; v392 FIX-T (DT1): its region
      if (posting) {
        if (str(source.config.companyName)) posting.company.name = companyName;
        if (boardIntro && !posting.company.about) posting.company.about = boardIntro;
        postings.push(posting);
      } else {
        failures.push({ sourceJobId: str(job.id) ?? undefined, message: 'A listed job has no id, title or link.' });
      }
    }
    ctx.log(`Greenhouse board ${token}: ${postings.length} listed jobs.`);

    const toCheck: typeof postings = [];
    for (const posting of postings) {
      if (toCheck.length >= PAY_CHECKS_PER_RUN) break;
      if (await ctx.needsPayCheck(posting.sourceJobId)) toCheck.push(posting);
    }
    let checked = 0;
    for (const posting of toCheck) {
      try {
        const detail = await ctx.http.getJson(`${base}/jobs/${encodeURIComponent(posting.sourceJobId)}?pay_transparency=true`, {
          signal: ctx.signal,
          allow: [404],
        });
        if (detail.status === 404) continue;
        posting.supplement = { salary: payRangeOf(detail.data) };
        checked += 1;
      } catch (error) {
        if (ctx.signal.aborted) throw error;
        const status = error instanceof IngestHttpError ? ` (HTTP ${error.status})` : '';
        ctx.log(`Pay range of job ${posting.sourceJobId} could not be read${status}; it is asked for again next run.`);
      }
    }
    if (toCheck.length) ctx.log(`Checked pay ranges of ${checked} of ${toCheck.length} new jobs.`);
    return { postings, complete: true, failures, validators };
  },
});
