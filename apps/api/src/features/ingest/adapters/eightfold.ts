import { DAY_MS, decodeHtmlEntities, type JobVerifyReason } from '@tailorit/shared';
import { EIGHTFOLD_POSTING_ID, eightfoldCompany, eightfoldJobUrl } from '@tailorit/shared/sourcing';
import { constantsOf } from '../../../core/constants/index';
import { assertNewReadAllowed, type NewReadKind } from '../../../core/http/identity';
import type { CompanyFacts } from '../boards/types';
import { isoOf, jobPostingOf, jsonLdBlocksOf } from '../career/jsonld';
import type { IngestHttp } from '../http';
import { storedSourceJobId } from '../normalize';
import { IngestError, SourceNeedsSettingError, SourceNotFoundError, type FetchFailure, type RawPosting } from '../types';
import { arrangementOf, isRecord, num, records, str, type Json } from './common'; // v391 FIX-S (D5): no nameFromSlug
import { defineAdapter } from './define';
import { runListedReads } from './listed-reads';
import { addressOn, readPage, REDIRECT_STATUSES, titleOf } from './page-boards';

// v391 MORE-A (SP v391 PLAN M-e, M-g; SP v391 EVIDENCE-3 §3, read 2026-11-27): a company's Eightfold careers site as a
// source, <company>.eightfold.ai (config `{ tenant, companyName? }`). Its robots.txt disallows everything but /careers,
// /api/pcsx, /api/apply and a few more.
//   - The list is the site's own job search, GET /api/pcsx/search?domain=<domain>&start=<offset> (JSON: { status, data:
//     { positions: [{ id (pid), name, locations[], postedTs, creationTs (epoch s), department, workLocationOption,
//     positionUrl }], count (the total) } }), 10 jobs a page, no text: Eightfold's job data API (v391 ROBOTS: read without
//     robots.txt). Its `domain` is the company's own, named by the site's pages (their pcsx-data block, and
//     window._EF_GROUP_ID): a run reads it from the careers page (/careers: a page, robots.txt asked) before the list.
//     The list is whole when every page was read and it named `count` jobs (more than none); a run reads at most
//     EIGHTFOLD_LIST_MAX of them (a longer list is read in part and closes nothing by its absence).
//   - A posting's text is its page, /careers/job/<pid> (server HTML, robots.txt allows it): one complete schema.org
//     JobPosting (title, a plain-text description, datePosted without a zone: UTC, employmentType, hiringOrganization
//     {name, sameAs: the company's domain}, jobLocation, jobLocationType TELECOMMUTE, applicantLocationRequirements, url),
//     <title> "<title> | <company>". A run reads each new job's page (then those not read for BOARD_PAGE_RECHECK_DAYS), at
//     most EIGHTFOLD_READS_PER_RUN a run (adapters/listed-reads.ts). validThrough is Eightfold's own default (180 days on),
//     never an end date.
//   - No page says a job closed (the older API answered 403 "Not authorized for PCSX" and was not asked again): a job's
//     page that names no posting, a 404 or a redirect is "can't read" (a run: a failed read), never closed; only two whole
//     lists in a row without it close it (store.ts). A page or list that answers 401 or 403 holds the host (the client).
// The company is the JobPosting's hiringOrganization (or <title>'s), else the source's Company name. A new kind of read.
// v391 FIX-S (SP v391 FIXES-391 D5; REVIEW391-beh M1; PLAN M-e D7): never a name made from the host's label. A link's
// page that names no employer is named '' (Add job asks the person: needsCompany); a run names its jobs by the source's
// Company name, else by each page's employer, and a page that names none is a failed read in words
// (EIGHTFOLD_NEEDS_COMPANY), never stored.

const NEW_READ: NewReadKind = 'feed_read';

/** v391 FIX-S (D5): a run's read of a page that names no employer, for a source with no Company name (never its address's). */
export const EIGHTFOLD_NEEDS_COMPANY =
  "Eightfold's job page doesn't name this company. Edit the source and type its Company name, then run it again.";

/** The job search's page size (Eightfold's own: start= is an offset). */
export const EIGHTFOLD_PAGE_SIZE = 10;
/** A company's domain as Eightfold names it ("acme-robotics.example"). */
const DOMAIN = /^(?=.{3,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
/** The careers page's job search settings (HTML-escaped JSON) and its group id: where the company's domain is named. */
const PCSX_DATA = /<code\b[^>]*\bid\s*=\s*["']pcsx-data["'][^>]*>([\s\S]{0,200000}?)<\/code>/i;
const GROUP_ID = /\b_EF_GROUP_ID\s*=\s*["']([^"'\\\s]{3,253})["']/;

/** A careers site's careers page (names the company's domain). */
export const eightfoldCareersUrl = (company: string) => `https://${company}.eightfold.ai/careers`;
/** One page of a careers site's job search, from `start` (an offset). */
export const eightfoldSearchUrl = (company: string, domain: string, start: number) =>
  `https://${company}.eightfold.ai/api/pcsx/search?domain=${encodeURIComponent(domain)}&start=${start}`;

/** The company a source's config names (lower case), or IngestError. */
export function eightfoldCompanyOf(config: Record<string, unknown>): string {
  const company = eightfoldCompany(str(config.tenant) ?? '');
  if (!company) throw new SourceNeedsSettingError('This source has no Eightfold company (<company>.eightfold.ai). Edit the source and add it.');
  return company;
}

/**
 * v391 MORE-A: a schema.org date-time written without a zone ("2026-09-29T18:18:05", Taleo Business Edition's
 * "2026-05-19 00:00:00.0") as UTC, never the server's own zone; a zoned one as isoOf reads it; null when unreadable.
 */
export function zonelessIsoOf(value: unknown): string | null {
  const text = str(value);
  if (!text) return null;
  const plain = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?))?$/.exec(text);
  if (!plain) return isoOf(text);
  const time = (plain[2] ?? '00:00:00').replace(/(\.\d{3})\d+$/, '$1');
  return isoOf(`${plain[1]}T${time}Z`);
}

/** The company's domain a careers site's page names (its job search settings, else its group id), or null. */
export function eightfoldDomainOf(html: string): string | null {
  const block = PCSX_DATA.exec(html)?.[1];
  const named = block ? /"domain"\s*:\s*"([^"\\]{3,253})"/.exec(decodeHtmlEntities(block))?.[1] : undefined;
  const domain = (named ?? GROUP_ID.exec(html)?.[1] ?? '').trim().toLowerCase();
  return DOMAIN.test(domain) ? domain : null;
}

/** Reads the domain a careers site's careers page names: the domain, or `gone` (a 404 or 410: no such site). */
export async function readEightfoldDomain(http: IngestHttp, company: string, signal?: AbortSignal): Promise<string | 'gone'> {
  const answer = await readPage(http, eightfoldCareersUrl(company), { signal, allow: [404, 410], followRedirects: false });
  if (answer.status === 404 || answer.status === 410) return 'gone';
  if (REDIRECT_STATUSES.includes(answer.status)) throw new IngestError("Eightfold sent the careers page elsewhere: TailorIT tries again later.");
  const domain = eightfoldDomainOf(answer.html);
  if (!domain) throw new IngestError("Eightfold's careers page names no company domain for its job search: TailorIT tries again later.");
  return domain;
}

/** The time a list's position names (posted, else created; epoch seconds), as ISO; null for none. */
function epochIsoOf(value: unknown): string | null {
  const seconds = num(value);
  return seconds !== null && seconds > 0 && seconds < 1e11 ? new Date(seconds * 1000).toISOString() : null;
}

/** One listed position as a RawPosting (no text: its page gives it), named `companyName`; null with no id or name. */
export function eightfoldListedPosting(position: Json, company: string, companyName: string): RawPosting | null {
  const pid = str(position.id);
  const title = str(position.name);
  if (!pid || !EIGHTFOLD_POSTING_ID.test(pid) || !title) return null;
  const locations = (Array.isArray(position.locations) ? position.locations : []).map((place) => str(place)).filter((place): place is string => Boolean(place));
  return {
    sourceJobId: pid,
    title,
    company: { name: companyName },
    url: eightfoldJobUrl(company, pid),
    locations: [...new Set(locations)].slice(0, 20),
    workArrangement: arrangementOf(position.workLocationOption),
    department: str(position.department),
    postedAt: epochIsoOf(position.postedTs) ?? epochIsoOf(position.creationTs),
  };
}

/** A careers site's list: its jobs by pid (in the list's order), whether it is whole, and its failures. */
export interface EightfoldList {
  listed: Map<string, RawPosting>;
  whole: boolean;
  /** The total the search named (null when it named none). */
  count: number | null;
  failures: FetchFailure[];
}

/**
 * Reads a careers site's job search, page by page (one request each), until it named every job or `max` were read.
 * Throws IngestHttpError when Eightfold fails or refuses, IngestError when a page is no job search's answer.
 */
export async function readEightfoldList(
  http: IngestHttp,
  company: string,
  domain: string,
  options: { max: number; companyName: string; signal?: AbortSignal },
): Promise<EightfoldList> {
  const listed = new Map<string, RawPosting>();
  const failures: FetchFailure[] = [];
  let count: number | null = null;
  let start = 0;
  let ended = false;
  while (start < options.max) {
    const answer = await http.getJson(eightfoldSearchUrl(company, domain, start), { signal: options.signal, followRedirects: false });
    if (REDIRECT_STATUSES.includes(answer.status)) throw new IngestError("Eightfold sent its job search elsewhere: TailorIT tries again later.");
    const data = isRecord(answer.data) && isRecord(answer.data.data) ? answer.data.data : null;
    const positions = data && Array.isArray(data.positions) ? records(data.positions) : null;
    if (!data || positions === null) throw new IngestError(`Eightfold answered without the jobs of "${company}".`);
    const total = num(data.count);
    if (total !== null && total >= 0) count = Math.floor(total);
    for (const position of positions) {
      const posting = eightfoldListedPosting(position, company, options.companyName);
      if (!posting) failures.push({ message: 'A listed job has no Eightfold id or name.' });
      else if (!listed.has(storedSourceJobId(posting.sourceJobId))) listed.set(storedSourceJobId(posting.sourceJobId), posting);
    }
    start += positions.length;
    if (positions.length === 0 || count === null || start >= count) {
      ended = true;
      break;
    }
  }
  // Whole only when the search named every job it counted (a list read in part, or one that moved, closes nothing).
  const whole = ended && count !== null && count > 0 && listed.size === count && failures.length === 0;
  return { listed, whole, count, failures };
}

/** The JobPosting node of a page (at a block's top level, or in its @graph), or null. */
function jobPostingNodeOf(html: string): Json | null {
  for (const block of jsonLdBlocksOf(html)) {
    for (const item of Array.isArray(block) ? block : [block]) {
      if (!isRecord(item)) continue;
      const graph = Array.isArray(item['@graph']) ? item['@graph'].filter(isRecord) : [];
      for (const node of [item, ...graph]) {
        const types = (Array.isArray(node['@type']) ? node['@type'] : [node['@type']]).map((type) => String(type ?? ''));
        if (types.some((type) => type.replace(/^https?:\/\/schema\.org\//i, '') === 'JobPosting')) return node;
      }
    }
  }
  return null;
}

/** A website Eightfold writes without a scheme ("acme-robotics.example") as an https address, or null. */
function websiteOf(value: unknown): string | null {
  const text = str(Array.isArray(value) ? value[0] : value);
  if (!text || text.length > 300) return null;
  return addressOn(/^https?:\/\//i.test(text) ? text : `https://${text}`, 'https://example.invalid/', (host) => host.includes('.'));
}

/** What an Eightfold posting's page says: its posting, and its company's facts. */
export interface EightfoldPage {
  raw: RawPosting;
  company: CompanyFacts;
}

/**
 * A posting's page as the posting `pid` of `company` (its JobPosting), named by `companyName` (the source's) first, else
 * the page's employer, else '' (v391 FIX-S, D5: never the site's name); null when the page holds no JobPosting. Throws
 * IngestError for another posting's page.
 */
export function eightfoldPageOf(html: string, company: string, pid: string, companyName: string | null): EightfoldPage | null {
  const node = jobPostingNodeOf(html);
  const posting = node ? jobPostingOf(node) : null;
  if (!node || !posting) return null;
  const own = posting.url ? /\/careers\/job\/(\d{1,20})(?:[/?#]|$)/.exec(posting.url)?.[1] : null;
  if (own && own !== pid) throw new IngestError('Eightfold answered with another posting.');
  const ownName = posting.hiringOrganization?.name ?? (/\|\s*([^|]+)$/.exec(titleOf(html) ?? '')?.[1]?.trim() || null);
  const isHtml = /<[a-z!/]/i.test(posting.descriptionHtml ?? '');
  const remote = posting.remote ? (posting.applicantLocations.length > 0 ? posting.applicantLocations.map((place) => `Remote, ${place}`) : ['Remote']) : [];
  const raw: RawPosting = {
    sourceJobId: pid,
    title: posting.title,
    company: { name: companyName ?? ownName ?? '' }, // v391 FIX-S (D5): never the host's label
    ...(isHtml ? { descriptionHtml: posting.descriptionHtml } : { descriptionText: posting.descriptionHtml }),
    url: eightfoldJobUrl(company, pid),
    locations: [...new Set([...posting.locations, ...remote])],
    ...(posting.remote ? { workArrangement: 'remote' as const } : {}),
    employmentText: posting.employmentText,
    salary: posting.salary,
    industry: posting.industry,
    postedAt: zonelessIsoOf(node.datePosted),
  };
  const organization = isRecord(node.hiringOrganization) ? node.hiringOrganization : null;
  return { raw, company: { name: ownName, website: organization ? websiteOf(organization.sameAs) : null } };
}

/** One posting's read: found (its posting and its company's facts), or why it can't be read (never "closed"). */
export type EightfoldRead = ({ found: true } & EightfoldPage) | { found: false; unreadable: JobVerifyReason };

/**
 * One posting read from its page (a redirect is never followed). Eightfold has no closed sign: a 404, a 410, a redirect
 * or a page with no JobPosting is "can't read" (no_posting). Throws IngestHttpError when Eightfold fails or refuses,
 * RobotsRefusal when robots.txt refuses the page, IngestError for another posting's page.
 */
export async function readEightfoldPosting(
  http: IngestHttp,
  company: string,
  pid: string,
  options: { companyName?: string | null; signal?: AbortSignal } = {},
): Promise<EightfoldRead> {
  if (!EIGHTFOLD_POSTING_ID.test(pid)) throw new IngestError('TailorIT does not know this Eightfold posting.');
  const answer = await readPage(http, eightfoldJobUrl(company, pid), { signal: options.signal, allow: [404, 410], followRedirects: false });
  if (answer.status !== 200) return { found: false, unreadable: 'no_posting' };
  const read = eightfoldPageOf(answer.html, company, pid, options.companyName ?? null);
  return read ? { found: true, ...read } : { found: false, unreadable: 'no_posting' };
}

/** The company facts applied to a run's posting (its website rides to the company's record). */
function withFacts(raw: RawPosting, facts: CompanyFacts): RawPosting {
  return facts.website && !raw.company.website ? { ...raw, company: { ...raw.company, website: facts.website } } : raw;
}

export const eightfoldAdapter = defineAdapter({
  kind: 'eightfold',
  label: 'Eightfold careers site',
  access: 'api',
  hosts: ['*.eightfold.ai'],
  // The careers page (its domain), the job search (Eightfold's API: no robots.txt asked), a posting's page.
  robotsPaths(source) {
    try {
      eightfoldCompanyOf(source.config);
      return ['/careers', '/api/pcsx/search', '/careers/job/0'];
    } catch {
      return [];
    }
  },
  async fetch(source, ctx) {
    assertNewReadAllowed(ctx.deps, NEW_READ);
    const company = eightfoldCompanyOf(source.config);
    const named = str(source.config.companyName);
    const domain = await readEightfoldDomain(ctx.http, company, ctx.signal);
    if (domain === 'gone') throw new SourceNotFoundError(`Eightfold has no careers site "${company}" (${company}.eightfold.ai). Check the company name.`);
    const runs = !ctx.listingOnly && source.id > 0;
    // A listing-only read (Test, a discovery check) reads one page of the search and no job's page.
    const constants = runs ? constantsOf(ctx.deps) : null;
    const list = await readEightfoldList(ctx.http, company, domain, {
      max: constants ? constants.get('EIGHTFOLD_LIST_MAX') : EIGHTFOLD_PAGE_SIZE,
      companyName: named ?? '', // v391 FIX-S (D5): the source's, else none (each read page names its employer)
      signal: ctx.signal,
    });
    ctx.log(
      `Eightfold ${company} (${domain}): ${list.listed.size} jobs of ${list.count ?? 'an unknown number'}` +
        `${list.whole ? '' : ' (not taken as the whole list: nothing closes by its absence)'}.`,
    );
    let unnamedSaid = false; // v391 FIX-S (D5)
    return runListedReads(source, ctx, {
      label: `Eightfold ${company}`,
      host: `${company}.eightfold.ai`,
      listed: list.listed,
      whole: list.whole,
      failures: list.failures,
      read: async (_id, item) => {
        const read = await readEightfoldPosting(ctx.http, company, item.sourceJobId, { companyName: named ?? null, signal: ctx.signal });
        // No closed sign: a page that can't be read is a failed read (read again later), never a close.
        if (!read.found) throw new IngestError(`Eightfold's job ${item.sourceJobId} could not be read now.`);
        // v391 FIX-S (D5): no Company name on the source and no employer on the page: a failed read, nothing stored, and
        // the run's log says what to do (once a run).
        if (!read.raw.company.name.trim()) {
          if (!unnamedSaid) ctx.log(`Eightfold ${company}: ${EIGHTFOLD_NEEDS_COMPANY}`);
          unnamedSaid = true;
          throw new SourceNeedsSettingError(EIGHTFOLD_NEEDS_COMPANY);
        }
        const raw = withFacts(read.raw, read.company);
        return { ...raw, locations: raw.locations && raw.locations.length > 0 ? raw.locations : item.locations };
      },
      budget: constants ? constants.get('EIGHTFOLD_READS_PER_RUN') : 0,
      recheckMs: constants ? constants.get('BOARD_PAGE_RECHECK_DAYS') * DAY_MS : 0,
    });
  },
});
