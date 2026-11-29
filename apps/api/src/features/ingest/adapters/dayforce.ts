import { DAY_MS, parseSalary } from '@tailorit/shared';
import {
  boardUrlOf,
  DAYFORCE_HOST,
  DAYFORCE_POSTING_ID,
  dayforceBoardName,
  dayforcePostingOf,
  dayforcePostingUrl,
  dayforceSiteOfConfig,
  type DayforceSite,
} from '@tailorit/shared/sourcing';
import { constantsOf } from '../../../core/constants/index';
import type { AppDeps } from '../../../core/context';
import { assertNewReadAllowed } from '../../../core/http/identity';
import type { CompanyFacts } from '../boards/types';
import { placeOfParts } from '../career/jsonld';
import { getJsonOneRedirect, type IngestHttp } from '../http';
import { storedSourceJobId } from '../normalize';
import { RobotsRefusal } from '../robots';
import { IngestError, SourceNeedsSettingError, type FetchFailure, type RawPosting, type RawSalary } from '../types';
import { isRecord, num, records, str, type Json } from './common';
import { defineAdapter } from './define';
import { runListedReads } from './listed-reads';
import { nextDataOf, PAGE_ACCEPT, pathOf } from './page-data';

// v38 ATS-B (SP v38 REQUEST.md 17, EVIDENCE.md §17, PLAN "Final coverage" 17): a Dayforce posting, read from its own page's
// Next.js data (robots.txt has no rules; no headless browser): GET https://jobs.dayforcehcm.com/[<locale>/]<namespace>/
// <portal>/jobs/<id>, `<script id="__NEXT_DATA__">` props.pageProps.jobData { jobPostingId (the link's id; jobReqId is
// the page's "Req #"), jobTitle, postingStartTimestampUTC, postingExpiryTimestampUTC, jobPostingContent {
// jobDescriptionHeader (its "About" part), jobDescription, jobDescriptionFooter } (HTML), postingLocations [{ cityName,
// stateCode, isoCountryCode }], hasVirtualLocation, jobPostingAttributes [{ name PayType|HiringMinRate|HiringMaxRate,
// value }], isoCurrencyRegion }, and its site's info (dehydratedState's "site-info" query: candidateCorrespondenceClientName,
// the employer's name; largeLogo). A posting that is gone answers 404 ("Page Not Found", no jobData), as does a past
// expiry. The client's correspondence mailbox is never read.
//
// v391 DAYFORCE (SP v391 PLAN K-dayforce, R0, R-j, "Wave-2 settlements" 2; EVIDENCE.md §2 "Dayforce JobFeeds, followed"):
// a client's job site ("{company}/{site}") is a source, read API first.
//   - Its job feed: GET https://www.dayforcehcm.com/api/{company}/V1/JobFeeds?internalJobBoardCode={site}&
//     includeActivePostingOnly=true, the owner's named exception to robots.txt (a platform's job data API: the ingest
//     client asks no robots.txt for it). www answers a known client with a redirect to its regional server
//     (https://<region>-services.dayforcehcm.com, the same path and query), followed once and only so (http.ts
//     getJsonOneRedirect), every read (no region is kept); an unknown client is answered by www itself with `[]`. The
//     answer is an array of the site's open jobs, no paging: Title, Description (plain text), CompanyName, JobDetailsUrl
//     (the posting's clean link, its locale), ReferenceNumber (the posting's id), DatePosted, LastUpdated (no time zone:
//     read as UTC), MinHiringRate / MaxHiringRate (no currency, no period: the period from the amounts' size),
//     JobFamily, IsVirtualLocation. A job with a virtual place and a physical one is listed twice (once each): one job,
//     Remote among its places. No places: those are its page's.
//   - A run (runListedReads): the feed, then each new job's page for its places (and its pay's currency and period, its
//     employer's logo), at most DAYFORCE_READS_PER_RUN a run (new jobs first, then those not read for
//     BOARD_PAGE_RECHECK_DAYS, the oldest first); a new job past the budget is stored as the feed gives it (no places,
//     Remote when virtual), its page read on a later run. A job's page that is gone (404, Dayforce's own "not found"
//     page, a past expiry) closes it; a page robots.txt refuses leaves the feed's job as it is. The feed is never the
//     whole list: a job it no longer names is not closed by its absence, nor by an empty feed; its own page is read
//     (when due, under the same budget) and closes it only when gone.
//   - A link (boards/dayforce.ts): the feed first (through the read's feed cache), then the job's page for its places;
//     a job the feed does not list is read from its page alone.
// A new kind of read: the identity guard first ('feed_read'); BOT_USER_AGENT; one request at a time to all of Dayforce
// (its lane: jobs., www. and every regional server).

/** The most of one posting's page read: 4 MB (they run to about 450 kB, mostly their words in every language). */
export const DAYFORCE_PAGE_MAX_BYTES = 4 * 1024 * 1024;

// v391 DAYFORCE ---------------------------------------------------------------------------------------- the site's job feed
/** The most of one job feed read: 16 MB (about 9 kB a job: some 1,800 jobs). */
export const DAYFORCE_FEED_MAX_BYTES = 16 * 1024 * 1024;
/** The host a job feed is asked of first. */
export const DAYFORCE_FEED_HOST = 'www.dayforcehcm.com';
/** The one host a feed's read may be sent on to: the client's regional server (the owner's exception). */
export const DAYFORCE_REGIONAL_HOST = /^[a-z0-9]+-services\.dayforcehcm\.com$/;
/** A locale as Dayforce writes it (CultureCode, a link's first segment). */
const LOCALE = /^[A-Za-z]{2,3}-[A-Za-z]{2}$/;

/** A job site's feed address: its company and site as written. */
export const dayforceFeedUrl = (site: DayforceSite) =>
  `https://${DAYFORCE_FEED_HOST}/api/${encodeURIComponent(site.company)}/V1/JobFeeds?internalJobBoardCode=${encodeURIComponent(site.site)}&includeActivePostingOnly=true`;

/** One job of a site's feed (its items for one id, merged). */
export interface DayforceFeedJob {
  id: string;
  title: string;
  /** Plain text. */
  description: string | null;
  /** The posting's clean link (the feed's JobDetailsUrl, its locale as written). */
  url: string;
  /** The employer the feed names (CompanyName). */
  companyName: string | null;
  /** One of its items is a virtual place (Remote); `remoteOnly`: every one is. */
  virtual: boolean;
  remoteOnly: boolean;
  salary: RawSalary | null;
  postedAt: string | null;
  updatedAt: string | null;
  department: string | null;
}

/** A site's feed, read: its jobs by stored id (in the feed's order), its items TailorIT could not read, and where it came from. */
export interface DayforceFeed {
  jobs: Map<string, DayforceFeedJob>;
  failures: FetchFailure[];
  /** The regional server's address the read was sent on to, or null when www answered itself (an unknown client's `[]`). */
  redirectedTo: string | null;
}

/** A feed's time (ISO, no time zone: read as UTC), or null. */
function utcOf(value: unknown): string | null {
  const text = str(value);
  if (!text) return null;
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(text) ? `${text}Z` : text;
}

/**
 * A feed job's pay: its hiring rates (MinHiringRate, MaxHiringRate), with no currency (the job's place names it) and the
 * period their size says (parseSalary's rule: an hourly 24, a yearly 145000); null for none.
 */
export function dayforceFeedSalaryOf(item: Json): RawSalary | null {
  const positive = (value: unknown) => {
    const amount = num(value);
    return amount !== null && amount > 0 ? amount : null;
  };
  const low = positive(item.MinHiringRate);
  const high = positive(item.MaxHiringRate);
  if (low === null && high === null) return null;
  const min = low ?? high!;
  const max = high ?? low!;
  const parsed = parseSalary(min === max ? `${min}` : `${Math.min(min, max)} - ${Math.max(min, max)}`);
  return { min: Math.min(min, max), max: Math.max(min, max), currency: null, period: parsed?.period ?? null };
}

/**
 * A feed item's clean link when it is this site's posting `id`: its JobDetailsUrl (its locale as written), else (none, or
 * no posting link of Dayforce's) the site's posting link in the item's culture; null when it names another site's posting.
 */
function feedJobUrl(item: Json, site: DayforceSite, id: string): string | null {
  const link = str(item.JobDetailsUrl);
  const url = link ? boardUrlOf(link) : null;
  const posting = url ? dayforcePostingOf(url) : null;
  if (posting) {
    const same = posting.id === id && posting.namespace.toLowerCase() === site.company.toLowerCase() && posting.portal.toLowerCase() === site.site.toLowerCase();
    return same ? dayforcePostingUrl(posting) : null;
  }
  const culture = str(item.CultureCode);
  return dayforcePostingUrl({ locale: culture && LOCALE.test(culture) ? culture : null, namespace: site.company, portal: site.site, id });
}

/** A site's feed answer (an array) as its jobs (see DayforceFeed). Throws IngestError for an answer that is no array. */
export function dayforceFeedOf(data: unknown, site: DayforceSite, redirectedTo: string | null): DayforceFeed {
  if (!Array.isArray(data)) throw new IngestError("Dayforce's job feed answered something that is not a list of jobs.");
  const jobs = new Map<string, DayforceFeedJob>();
  const failures: FetchFailure[] = [];
  for (const item of data) {
    if (!isRecord(item)) {
      failures.push({ message: 'A job of the feed is not a record.' });
      continue;
    }
    const id = str(item.ReferenceNumber);
    if (!id || !DAYFORCE_POSTING_ID.test(id)) {
      failures.push({ message: 'A job of the feed has no Dayforce job number.' });
      continue;
    }
    const virtual = item.IsVirtualLocation === true;
    const known = jobs.get(storedSourceJobId(id));
    if (known) {
      // One job with a virtual place and a physical one: listed once each.
      known.virtual ||= virtual;
      known.remoteOnly &&= virtual;
      continue;
    }
    const title = str(item.Title);
    if (!title) {
      failures.push({ sourceJobId: id, message: `Job ${id} has no title.` });
      continue;
    }
    const url = feedJobUrl(item, site, id);
    if (!url) {
      failures.push({ sourceJobId: id, message: `Job ${id}'s link names another job site.` });
      continue;
    }
    jobs.set(storedSourceJobId(id), {
      id,
      title,
      description: str(item.Description),
      url,
      companyName: str(item.CompanyName)?.slice(0, 200) ?? null,
      virtual,
      remoteOnly: virtual,
      salary: dayforceFeedSalaryOf(item),
      postedAt: utcOf(item.DatePosted),
      updatedAt: utcOf(item.LastUpdated),
      department: str(item.JobFamily)?.slice(0, 200) ?? null,
    });
  }
  return { jobs, failures, redirectedTo };
}

/**
 * Reads a site's job feed (see the top): www.dayforcehcm.com, then the one redirect to the client's regional server.
 * Throws IngestHttpError when Dayforce fails (a 404 too: a board-level answer, try later), OneRedirectRefusedError for
 * any other redirect (nothing more sent), and IngestError for an answer that is no list.
 */
export async function readDayforceFeed(http: IngestHttp, site: DayforceSite, signal?: AbortSignal): Promise<DayforceFeed> {
  const answer = await getJsonOneRedirect(http, dayforceFeedUrl(site), { host: DAYFORCE_REGIONAL_HOST }, { signal, maxBytes: DAYFORCE_FEED_MAX_BYTES });
  return dayforceFeedOf(answer.data, site, answer.redirectedTo);
}

/** The employer a feed names when every job names one and the same (the list's single organisation), else null. */
export function dayforceFeedCompanyOf(feed: DayforceFeed): string | null {
  const names = new Set([...feed.jobs.values()].map((job) => job.companyName).filter((name): name is string => Boolean(name)));
  return names.size === 1 ? [...names][0]! : null;
}

/** A feed job as a RawPosting named `companyName`: its text, pay and dates; no place but Remote (its page has them). */
export function dayforceFeedPosting(job: DayforceFeedJob, companyName: string): RawPosting {
  return {
    sourceJobId: job.id,
    title: job.title,
    company: { name: companyName },
    descriptionText: job.description,
    url: job.url,
    locations: job.virtual ? ['Remote'] : [],
    workArrangement: job.remoteOnly ? 'remote' : null,
    salary: job.salary,
    department: job.department,
    postedAt: job.postedAt,
    updatedAt: job.updatedAt,
  };
}

/**
 * A listed job's posting with what only its page says: its places (Remote kept when the feed says a place is virtual),
 * its work arrangement, its pay's currency, and its pay's period when the page's amounts are the feed's (the feed's
 * amounts stay; its period is read from their size otherwise).
 */
export function withDayforcePage(listed: RawPosting, page: RawPosting): RawPosting {
  const places = page.locations ?? [];
  const remote = listed.locations?.includes('Remote') && !places.includes('Remote') ? ['Remote'] : [];
  const feed = listed.salary ?? null;
  const own = page.salary ?? null;
  const same = feed && own && feed.min === own.min && feed.max === own.max;
  const salary = feed && own ? { ...feed, currency: own.currency ?? feed.currency, period: (same ? own.period : null) ?? feed.period } : (feed ?? own);
  return {
    ...listed,
    locations: places.length > 0 ? [...places, ...remote] : (listed.locations ?? []),
    workArrangement: page.workArrangement ?? listed.workArrangement ?? null,
    salary,
  };
}

/** A posting with its employer's logo (from its page's site info) on its company. */
function withLogo(raw: RawPosting, company: CompanyFacts | null): RawPosting {
  return company?.logoUrl && !raw.company.logoSourceUrl ? { ...raw, company: { ...raw.company, logoSourceUrl: company.logoUrl } } : raw;
}

/** The job site a source reads, or IngestError: a source a link made before v3.9.1 names its client alone. */
export function dayforceSourceSite(config: Record<string, unknown>): DayforceSite {
  const site = dayforceSiteOfConfig(config);
  if (site) return site;
  const tenant = str(config.tenant);
  throw new SourceNeedsSettingError(
    tenant
      ? `This Dayforce source names its company (${tenant}) but not its job site, so it can't be run: edit the source and add the site (a job link or any page of the site: jobs.dayforcehcm.com/<locale>/${tenant}/<site>).`
      : 'This source names no Dayforce job site: edit the source and add it (a job link or any page of the site).',
  );
}

/**
 * The source's open jobs the feed does not list (absent: never closed by that), each by its stored id with its own
 * link when that names this posting on this site (a page's address is never built from an id alone).
 */
async function unlistedLinks(deps: Pick<AppDeps, 'db'>, sourceId: number, site: DayforceSite, listed: readonly string[]): Promise<Map<string, string>> {
  const db = deps.db;
  const rows = await db.all<{ source_job_id: string; apply_url: string | null }>(
    `SELECT l.source_job_id, j.apply_url FROM job_source_links l JOIN jobs j ON j.id = l.job_id
     WHERE l.source_id = ? AND l.missing_since IS NULL AND NOT (l.source_job_id IN (SELECT value FROM ${db.dialect.jsonEach('?')}))
     ORDER BY l.source_job_id`,
    [sourceId, JSON.stringify(listed)],
  );
  const links = new Map<string, string>();
  for (const row of rows) {
    const url = row.apply_url ? boardUrlOf(row.apply_url) : null;
    const posting = url ? dayforcePostingOf(url) : null;
    if (!posting || posting.id !== row.source_job_id) continue;
    if (posting.namespace.toLowerCase() !== site.company.toLowerCase() || posting.portal.toLowerCase() !== site.site.toLowerCase()) continue;
    links.set(row.source_job_id, dayforcePostingUrl(posting));
  }
  return links;
}
// end v391 DAYFORCE

/** Pay types as salary periods (Dayforce's PayType: Salary, Hourly). */
const PAY_PERIODS: Readonly<Record<string, RawSalary['period']>> = { salary: 'year', salaried: 'year', hourly: 'hour', hour: 'hour' };

/** A posting's pay from its attributes (HiringMinRate, HiringMaxRate, PayType) and its currency; null for none. */
export function dayforceSalaryOf(job: Json): RawSalary | null {
  const attributes = new Map(records(job.jobPostingAttributes).map((item) => [str(item.name)?.toLowerCase() ?? '', item.value]));
  const min = num(attributes.get('hiringminrate'));
  const max = num(attributes.get('hiringmaxrate'));
  if (min === null && max === null) return null;
  const currency = str(job.isoCurrencyRegion)?.toUpperCase() ?? null;
  return {
    min: min ?? max,
    max: max ?? min,
    currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : null,
    period: PAY_PERIODS[str(attributes.get('paytype'))?.toLowerCase() ?? ''] ?? null,
  };
}

/** A posting's places (city, state, country), each once. */
function placesOf(job: Json): string[] {
  const places: string[] = [];
  for (const location of records(job.postingLocations)) {
    const place = placeOfParts(str(location.cityName), str(location.stateCode), str(location.isoCountryCode));
    if (place && !places.includes(place)) places.push(place);
  }
  return places;
}

/** The site's info a page's data holds (its "site-info" query's data), or null. */
function siteInfoOf(pageProps: Json): Json | null {
  const queries = isRecord(pageProps.dehydratedState) ? records(pageProps.dehydratedState.queries) : [];
  for (const query of queries) {
    const key = Array.isArray(query.queryKey) ? query.queryKey[0] : null;
    const data = isRecord(query.state) ? query.state.data : null;
    if (key === 'site-info' && isRecord(data)) return data;
  }
  return null;
}

/** The employer a posting's site names (its correspondence name, its logo); null for none. */
export function dayforceCompanyOf(pageProps: Json): CompanyFacts | null {
  const info = siteInfoOf(pageProps);
  if (!info) return null;
  const name = str(info.candidateCorrespondenceClientName)?.slice(0, 200) ?? null;
  const logo = isRecord(info.largeLogo) ? str(info.largeLogo.url) : isRecord(info.smallLogo) ? str(info.smallLogo.url) : null;
  return name || logo ? { name, logoUrl: logo } : null;
}

/** A posting's jobData as the RawPosting at `url` (null without a title): its text in its three parts, places, pay, dates. */
export function dayforcePosting(job: Json, id: string, url: string, companyName: string): RawPosting | null {
  const title = str(job.jobTitle);
  if (!title) return null;
  const content = isRecord(job.jobPostingContent) ? job.jobPostingContent : {};
  const parts = [str(content.jobDescriptionHeader), str(content.jobDescription), str(content.jobDescriptionFooter)].filter((part): part is string => Boolean(part));
  const places = placesOf(job);
  const virtual = job.hasVirtualLocation === true;
  return {
    sourceJobId: id,
    title,
    company: { name: companyName },
    descriptionHtml: parts.length > 0 ? parts.join('\n') : null,
    url,
    locations: places.length > 0 ? places : virtual ? ['Remote'] : [],
    workArrangement: virtual && places.length === 0 ? 'remote' : null,
    salary: dayforceSalaryOf(job),
    postedAt: str(job.postingStartTimestampUTC),
  };
}

/** One posting's read: found (its posting and its employer's facts), or gone. */
export type DayforceRead = { found: true; raw: RawPosting; company: CompanyFacts | null } | { found: false };

/**
 * One posting read from its page (at most DAYFORCE_PAGE_MAX_BYTES, on jobs.dayforcehcm.com only): found, named by
 * `companyName`, else its site's correspondence name (v38 FIX-APP, D1: else none, never the client's namespace); or gone (404, 410, Dayforce's own "not
 * found" page, a past expiry). Throws IngestHttpError when Dayforce fails, RobotsRefusal when robots.txt refuses the
 * read, and IngestError when the page holds no posting data, or another posting's.
 */
export async function readDayforcePosting(
  http: IngestHttp,
  url: string,
  id: string,
  options: { namespace: string; companyName: string | null; signal?: AbortSignal; now: Date },
): Promise<DayforceRead> {
  if (!DAYFORCE_POSTING_ID.test(id)) throw new IngestError('TailorIT does not know this Dayforce posting.');
  const answer = await http.getJson(url, {
    signal: options.signal,
    text: true,
    accept: PAGE_ACCEPT,
    allow: [404, 410],
    maxBytes: DAYFORCE_PAGE_MAX_BYTES,
    allowRedirectHost: (to) => to === DAYFORCE_HOST,
  });
  if (answer.status === 404 || answer.status === 410) return { found: false };
  const data = nextDataOf(typeof answer.data === 'string' ? answer.data : '');
  if (data && data.page === '/404') return { found: false };
  const pageProps = pathOf(data, 'props.pageProps');
  const job = isRecord(pageProps) ? pageProps.jobData : null;
  if (!isRecord(pageProps) || !isRecord(job)) throw new IngestError("The posting's page holds no posting data.");
  if (str(job.jobPostingId) !== id) throw new IngestError("Dayforce's page holds another posting.");
  const expiry = str(job.postingExpiryTimestampUTC);
  if (expiry && Date.parse(expiry) < options.now.getTime()) return { found: false };
  const company = dayforceCompanyOf(pageProps);
  const raw = dayforcePosting(job, id, url, options.companyName ?? company?.name ?? ''); // v38 FIX-APP (D1)
  if (!raw) throw new IngestError("Dayforce's posting has no title.");
  return { found: true, raw, company };
}

// v391 DAYFORCE (SP v391 PLAN K-dayforce): a job site's run (see the top).
export const dayforceAdapter = defineAdapter({
  kind: 'dayforce',
  label: 'Dayforce job site',
  access: 'api',
  // jobs.dayforcehcm.com (job pages), www.dayforcehcm.com (the feed) and the regional <region>-services.dayforcehcm.com
  // servers the feed's read is sent on to (getJsonOneRedirect holds the one hop to DAYFORCE_REGIONAL_HOST; this list's
  // notation has no pattern for a label's end).
  hosts: [DAYFORCE_HOST, DAYFORCE_FEED_HOST, '*.dayforcehcm.com'],
  // The pages robots.txt governs: a job's page on jobs.dayforcehcm.com (the feed is the platform's API: no robots.txt).
  robotsPaths(source) {
    const site = dayforceSiteOfConfig(source.config);
    return site ? [new URL(dayforcePostingUrl({ locale: null, namespace: site.company, portal: site.site, id: '0' })).pathname] : [];
  },
  async fetch(source, ctx) {
    assertNewReadAllowed(ctx.deps, 'feed_read');
    const site = dayforceSourceSite(source.config);
    const feed = await readDayforceFeed(ctx.http, site, ctx.signal);
    const label = `Dayforce ${dayforceBoardName(site)}`;
    const named = str(source.config.companyName);
    ctx.log(
      `${label}: ${feed.jobs.size} jobs in its feed${feed.redirectedTo ? ` (from ${new URL(feed.redirectedTo).host})` : ''}; ` +
        "a job it no longer names closes only when its own page says it is gone.",
    );
    const failures = [...feed.failures];
    const listed = new Map<string, RawPosting>();
    for (const [id, job] of feed.jobs) {
      const name = named ?? job.companyName;
      if (!name) failures.push({ sourceJobId: job.id, message: `Job ${job.id} names no company: type the source's Company name.` });
      else listed.set(id, dayforceFeedPosting(job, name));
    }
    const runs = !ctx.listingOnly && source.id > 0;
    // The source's open jobs the feed no longer names: their own pages say whether they are gone (when due, in the budget).
    const unlisted = runs ? await unlistedLinks(ctx.deps, source.id, site, [...feed.jobs.keys()]) : new Map<string, string>();
    const employer = named ?? dayforceFeedCompanyOf(feed);
    for (const [id, url] of unlisted) listed.set(id, { sourceJobId: id, title: '', company: { name: employer ?? '' }, url });
    const now = ctx.deps.now();
    const constants = constantsOf(ctx.deps);
    return runListedReads(source, ctx, {
      label,
      host: DAYFORCE_HOST,
      listed,
      whole: false,
      failures,
      read: async (id, item) => {
        if (unlisted.has(id)) {
          // Not in the feed: its page alone (its text, places and pay); gone closes it.
          const read = await readDayforcePosting(ctx.http, item.url, item.sourceJobId, { namespace: site.company, companyName: employer, signal: ctx.signal, now });
          if (!read.found) return null;
          if (!read.raw.company.name) throw new IngestError(`Dayforce's job ${item.sourceJobId} names no company.`);
          return withLogo(read.raw, read.company);
        }
        try {
          const read = await readDayforcePosting(ctx.http, item.url, item.sourceJobId, { namespace: site.company, companyName: item.company.name, signal: ctx.signal, now });
          return read.found ? withLogo(withDayforcePage(item, read.raw), read.company) : null;
        } catch (error) {
          // robots.txt refuses its page: the feed's job as it is (no places).
          if (error instanceof RobotsRefusal && error.reason === 'disallowed') return item;
          throw error;
        }
      },
      budget: runs ? constants.get('DAYFORCE_READS_PER_RUN') : 0,
      recheckMs: runs ? constants.get('BOARD_PAGE_RECHECK_DAYS') * DAY_MS : 0,
      storeUnreadNew: true,
      readAllWhenDone: true,
    });
  },
});
