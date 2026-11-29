import { BULLHORN_CORP_TOKEN, BULLHORN_REST_HOSTS, BULLHORN_SWIMLANE, bullhornPortalOfConfig, bullhornPostingLink, type BullhornPortal } from '@tailorit/shared/sourcing';
import { constantsOf } from '../../../core/constants/index';
import type { DbQueries } from '../../../core/db/types';
import { assertNewReadAllowed, type NewReadKind } from '../../../core/http/identity';
import { isSiteHost } from '../../job-reviews/hosts';
import { placeOfParts } from '../career/jsonld';
import type { CompanyFacts } from '../boards/types';
import { AddressRefusedReadError, type HttpAnswer, type IngestHttp } from '../http'; // v39 FIX-P (beh-L2): AddressRefusedReadError
import { IngestError, SourceNeedsSettingError, type FetchFailure, type RawPosting, type RawSalary } from '../types';
import { isRecord, num, periodOf, records, str, type Json } from './common';
import { defineAdapter } from './define';

// v39 BULL (SP v39 PLAN P "Bullhorn OSCP"; EVIDENCE.md §C3, read 2026-11-27): a company's Bullhorn career portal (the
// open-source Career Portal its WordPress site serves at <site>/…/wp-content/plugins/bullhorn-oscp/), read as the portal
// itself reads it, with no key:
//   1. GET <site>app.json (the company's own site: robots.txt first, the bot user agent, no redirect followed, at most
//      BULLHORN_SETTINGS_MAX_BYTES): { companyName, service: { corpToken, swimlane, port } }. Validated strictly
//      (bullhornSettingsOf): corpToken letters and digits (at most 20), swimlane digits, port none or 443; so the REST
//      base is exactly https://public-rest<swimlane>.bullhornstaffing.com/rest-services/<corpToken> (no other host, no
//      other port, and no redirect followed off it: a settings file can't send TailorIT anywhere else).
//   2. One job: GET {base}/query/JobBoardPost?where=(id=<id>)&fields=<the portal's own default fields>: { count 1, data
//      [{ id, title, publicDescription (HTML), address { city, state, countryName }, employmentType, salary, salaryUnit,
//      dateLastPublished (epoch ms), publishedCategory { name }, isOpen, isDeleted }] }. isOpen true: open; isOpen false
//      or isDeleted: closed. count 0: closed only when the company's list answers (search/JobOrder…count=1: a 200 with
//      its total, a positive sign the corpToken is live); else try later.
//   3. A run: GET {base}/search/JobOrder?query=(isOpen:1) AND (isDeleted:0)&fields=…&count=30&start=<n>
//      &sort=-dateLastPublished&showTotalMatched=true, a page at a time (start), at most BULLHORN_JOBS_PER_RUN jobs.
// Never POST (the portal's apply is a POST: never), and never a cookie (the REST host sets Akamai's _abck/bm_sz: the
// ingest client keeps no cookie, so none is ever sent back). A job's company is the source's companyName, else the
// portal's own companyName (app.json: the jobs name none). Its `ats` key is bullhorn:<corpToken>:<id> (lower case).

const NEW_READ: NewReadKind = 'feed_read';

/** The most of app.json read (the settings file is about 1 KB; a page answered in its place is refused). */
export const BULLHORN_SETTINGS_MAX_BYTES = 64 * 1024;
/** Jobs a list page asks for (the portal's own page size). */
export const BULLHORN_LIST_PAGE = 30;
/** The fields the portal asks for (app.json's default `service.fields`, EVIDENCE.md §C3), in its order. */
export const BULLHORN_FIELDS =
  'id,title,publishedCategory(id,name),address(city,state,countryName),employmentType,dateLastPublished,publicDescription,isOpen,isPublic,isDeleted,publishedZip,salary,salaryUnit';
/** The open jobs' query (the portal's own), its spaces written as %20. */
const OPEN_JOBS = '(isOpen:1)%20AND%20(isDeleted:0)';
const REST_HOST = new RegExp(BULLHORN_REST_HOSTS);
/** The longest company name kept from app.json. */
const COMPANY_MAX = 200;
/** A job's id as Bullhorn writes it (a positive whole number). */
const JOB_ID = /^[1-9]\d{0,11}$/;

/** A portal's settings as TailorIT reads them: its company's corpToken, its swimlane, its REST base and its name. */
export interface BullhornSettings {
  site: string;
  corpToken: string;
  swimlane: string;
  /** https://public-rest<swimlane>.bullhornstaffing.com/rest-services/<corpToken> */
  base: string;
  restHost: string;
  companyName: string | null;
}

/**
 * The portal's settings file names no settings TailorIT may read with (not JSON, no corpToken, a swimlane or a port it
 * does not take, a host that is not Bullhorn's): the posting can't be read (never try later: the file says so).
 */
export class BullhornSettingsError extends IngestError {
  constructor(message: string) {
    super(message);
    this.name = 'BullhornSettingsError';
  }
}

/** A source's portal; throws IngestError for a config that names none. */
export function bullhornPortalOfSource(config: Record<string, unknown>): BullhornPortal {
  const portal = bullhornPortalOfConfig(config);
  // A public name only (never a local or private one).
  if (!portal || !isSiteHost(portal.host)) throw new SourceNeedsSettingError("This source has no Bullhorn portal address (…/wp-content/plugins/bullhorn-oscp/). Edit the source and add it.");
  return portal;
}

/**
 * app.json's settings, validated (see the top): the REST base is built from them only when every part is one TailorIT
 * takes, and its host must be Bullhorn's REST host. Throws BullhornSettingsError otherwise, before anything is sent there.
 */
export function bullhornSettingsOf(site: string, data: unknown): BullhornSettings {
  if (!isRecord(data) || !isRecord(data.service)) throw new BullhornSettingsError("The portal's settings file names no Bullhorn service.");
  const service = data.service;
  const corpToken = typeof service.corpToken === 'string' ? service.corpToken.trim() : '';
  if (!BULLHORN_CORP_TOKEN.test(corpToken)) throw new BullhornSettingsError("The portal's settings file names no corpToken TailorIT takes.");
  const swimlane = typeof service.swimlane === 'number' && Number.isInteger(service.swimlane) ? String(service.swimlane) : typeof service.swimlane === 'string' ? service.swimlane.trim() : '';
  if (!BULLHORN_SWIMLANE.test(swimlane)) throw new BullhornSettingsError("The portal's settings file names no swimlane TailorIT takes.");
  // The portal asks port 443 when it names none (null); any other port is refused (never read there).
  const port = service.port;
  if (!(port === null || port === undefined || port === 443 || port === '443')) throw new BullhornSettingsError("The portal's settings file names a port TailorIT doesn't read.");
  const restHost = `public-rest${Number(swimlane)}.bullhornstaffing.com`;
  if (!REST_HOST.test(restHost)) throw new BullhornSettingsError("The portal's settings file names a host that isn't Bullhorn's.");
  const named = str(data.companyName);
  return {
    site,
    corpToken,
    swimlane: String(Number(swimlane)),
    base: `https://${restHost}/rest-services/${corpToken}`,
    restHost,
    companyName: named && named.length <= COMPANY_MAX ? named : null,
  };
}

/** The REST host only, no redirect followed (a redirect is no answer of Bullhorn's). */
const restRequest = (signal: AbortSignal | undefined, allow: readonly number[] = []) => ({
  signal,
  allow,
  followRedirects: false,
  allowRedirectHost: () => false,
});

/**
 * Reads the portal's app.json (see the top) and validates it. Throws BullhornSettingsError when the portal answers no
 * settings TailorIT takes (none there: a 404 or a 410; a redirect away; not JSON), IngestHttpError when the site fails.
 * v39 FIX-P (REVIEW39-beh L2): the company's site is any host a link names, so app.json and its robots.txt are read
 * through the site reader's connect-time address check (publicAddressOnly): a site whose name resolves to an address
 * that is not public is never connected to, and its portal can't be read (BullhornSettingsError, nothing sent).
 */
export async function readBullhornSettings(http: IngestHttp, portal: Pick<BullhornPortal, 'site' | 'host'>, signal?: AbortSignal): Promise<BullhornSettings> {
  let answer: HttpAnswer;
  try {
    answer = await http.getJson(`${portal.site}app.json`, {
      signal,
      text: true,
      accept: 'application/json',
      allow: [404, 410],
      maxBytes: BULLHORN_SETTINGS_MAX_BYTES,
      followRedirects: false,
      allowRedirectHost: () => false,
      publicAddressOnly: true, // v39 FIX-P (beh-L2)
    });
  } catch (error) {
    if (error instanceof AddressRefusedReadError) throw new BullhornSettingsError(`TailorIT reads no portal at ${portal.host}: the site does not resolve to public addresses only.`);
    throw error;
  }
  if (answer.status === 404 || answer.status === 410) throw new BullhornSettingsError('The site has no Bullhorn portal there (its settings file is missing).');
  if (answer.status !== 200 || typeof answer.data !== 'string') throw new BullhornSettingsError("The portal's settings file could not be read there (the site sent TailorIT elsewhere).");
  let data: unknown;
  try {
    data = JSON.parse(answer.data);
  } catch {
    throw new BullhornSettingsError("The portal's settings file is not JSON.");
  }
  return bullhornSettingsOf(portal.site, data);
}

/** One job's REST address. */
export const bullhornJobUrl = (settings: Pick<BullhornSettings, 'base'>, id: string): string =>
  `${settings.base}/query/JobBoardPost?where=(id=${id})&fields=${BULLHORN_FIELDS}`;

/** A page of the open jobs' list. */
export const bullhornListUrl = (settings: Pick<BullhornSettings, 'base'>, start: number, count: number): string =>
  `${settings.base}/search/JobOrder?query=${OPEN_JOBS}&fields=${BULLHORN_FIELDS}&count=${count}&start=${start}&sort=-dateLastPublished&showTotalMatched=true`;

/** The company's list, one job's id asked (the positive sign that a corpToken is live: count 0 is closed only then). */
export const bullhornCorpCheckUrl = (settings: Pick<BullhornSettings, 'base'>): string =>
  `${settings.base}/search/JobOrder?query=${OPEN_JOBS}&fields=id&count=1&start=0&showTotalMatched=true`;

/** A job's pay, when the portal shows one (a salary over 0, per its unit). */
function salaryOf(job: Json): RawSalary | null {
  const amount = num(job.salary);
  if (amount === null || amount <= 0) return null;
  const unit = str(job.salaryUnit);
  return { min: amount, max: amount, currency: null, period: periodOf(unit), raw: unit ? `${amount} ${unit}` : String(amount) };
}

/** A posted date from epoch milliseconds (between 2000 and 2100), as ISO; null for anything else. */
function postedAtOf(value: unknown): string | null {
  const ms = num(value);
  if (ms === null || ms < Date.UTC(2000, 0, 1) || ms > Date.UTC(2100, 0, 1)) return null;
  return new Date(ms).toISOString();
}

/** The `ats` key of a portal's job: bullhorn:<corpToken>:<id>, in lower case (keys.ts' `ats` keys). */
export const bullhornAtsKey = (corpToken: string, id: string): string => `bullhorn:${corpToken}:${id}`.toLowerCase();

/** A job's id as text, or null when it is none (a positive whole number). */
function jobIdOf(job: Json): string | null {
  const id = num(job.id);
  const text = id !== null && Number.isInteger(id) ? String(id) : null;
  return text && JOB_ID.test(text) ? text : null;
}

/** One job of the portal as a RawPosting (its link the portal's clean job link); null without an id or a title. */
export function bullhornPosting(job: Json, settings: BullhornSettings, companyName: string): RawPosting | null {
  const id = jobIdOf(job);
  const title = str(job.title);
  if (!id || !title) return null;
  const address = isRecord(job.address) ? job.address : {};
  const place = placeOfParts(str(address.city), str(address.state), str(address.countryName));
  const category = isRecord(job.publishedCategory) ? str(job.publishedCategory.name) : null;
  return {
    sourceJobId: id,
    title,
    company: { name: companyName },
    descriptionHtml: str(job.publicDescription),
    url: bullhornPostingLink(settings.site, id),
    locations: place ? [place] : [],
    employmentText: str(job.employmentType),
    department: category,
    salary: salaryOf(job),
    postedAt: postedAtOf(job.dateLastPublished),
    keys: [{ kind: 'ats', key: bullhornAtsKey(settings.corpToken, id) }],
  };
}

/** The name a portal's jobs go by: the source's companyName, else the portal's own (app.json), else none (''). */
export const bullhornCompanyNameOf = (settings: Pick<BullhornSettings, 'companyName'>, named: string | null): string => named ?? settings.companyName ?? '';

/** What the portal says about its company (A6): its name. */
export const bullhornCompanyFacts = (settings: Pick<BullhornSettings, 'companyName'>): CompanyFacts => ({ name: settings.companyName });

/** One job's read: open (the job), closed, or no answer of Bullhorn's (try later). */
export type BullhornJobRead = { kind: 'open'; job: Json } | { kind: 'closed' } | { kind: 'unavailable' };

/** A REST answer's body as a record with `count` and `data`, or null when it is none. */
function listAnswer(answer: HttpAnswer): { count: number | null; total: number | null; data: Json[] } | null {
  if (answer.status !== 200 || !isRecord(answer.data) || !Array.isArray(answer.data.data)) return null;
  return { count: num(answer.data.count), total: num(answer.data.total), data: records(answer.data.data) };
}

/**
 * Reads one job (see the top, 2): open, closed on Bullhorn's own sign (isOpen false or isDeleted; count 0 only when the
 * company's list answers), else unavailable (a 4xx or 5xx past the client's retries, a redirect, an answer that is no
 * record). Never closed from an error.
 */
export async function readBullhornJob(http: IngestHttp, settings: BullhornSettings, id: string, signal?: AbortSignal): Promise<BullhornJobRead> {
  if (!JOB_ID.test(id)) return { kind: 'unavailable' };
  const answer = await http.getJson(bullhornJobUrl(settings, id), restRequest(signal, [400, 404, 410]));
  const read = listAnswer(answer);
  if (!read) return { kind: 'unavailable' };
  const job = read.data.find((each) => jobIdOf(each) === id);
  if (job) {
    if (job.isOpen === false || job.isDeleted === true) return { kind: 'closed' };
    return job.isOpen === true ? { kind: 'open', job } : { kind: 'unavailable' };
  }
  if (read.count !== 0 || read.data.length !== 0) return { kind: 'unavailable' };
  // No such job: closed only when the company's list answers (its corpToken is live), never on an error.
  const corp = listAnswer(await http.getJson(bullhornCorpCheckUrl(settings), restRequest(signal, [400, 404, 410])));
  return corp && corp.total !== null && corp.total >= 0 ? { kind: 'closed' } : { kind: 'unavailable' };
}

/**
 * v39 BULL: keeps what the portal's app.json said on its source (Admin › Sources shows them), when it differs. Reads go
 * to app.json again each run (the settings may move); this is no cache.
 */
export async function keepBullhornSettings(db: DbQueries, sourceId: number, settings: Pick<BullhornSettings, 'corpToken' | 'swimlane'>): Promise<void> {
  await db.run(
    `UPDATE job_sources SET config = config || jsonb_build_object('corpToken', CAST(? AS text), 'swimlane', CAST(? AS text))
     WHERE id = ? AND (config->>'corpToken' IS DISTINCT FROM ? OR config->>'swimlane' IS DISTINCT FROM ?)`,
    [settings.corpToken, settings.swimlane, sourceId, settings.corpToken, settings.swimlane],
  );
}

/** Whether a host (or a domain above it) asked TailorIT not to read it (crawl_opt_outs, as the site reader reads it). */
export async function bullhornSiteOptedOut(db: DbQueries, host: string): Promise<boolean> {
  const row = await db.one<{ hit: number }>(
    "SELECT 1 AS hit FROM crawl_opt_outs WHERE domain = @host OR right(@host, char_length(domain) + 1) = '.' || domain LIMIT 1",
    { host: host.toLowerCase() },
  );
  return row !== undefined;
}

export const bullhornAdapter = defineAdapter({
  kind: 'bullhorn',
  label: 'Bullhorn career portal',
  access: 'api',
  // The company's own site (its app.json, any host) and Bullhorn's REST hosts.
  hosts: ['*'],
  robotsPaths(source) {
    const portal = bullhornPortalOfConfig(source.config);
    return portal ? [`${new URL(portal.site).pathname}app.json`] : [];
  },
  async fetch(source, ctx) {
    assertNewReadAllowed(ctx.deps, NEW_READ);
    const portal = bullhornPortalOfSource(source.config);
    // A site that asked TailorIT not to read it is never read (its app.json neither).
    if (await bullhornSiteOptedOut(ctx.deps.db, portal.host)) {
      throw new IngestError(`${portal.host} asked TailorIT not to read its site: its Bullhorn portal is not read.`);
    }
    const settings = await readBullhornSettings(ctx.http, portal, ctx.signal);
    const runs = !ctx.listingOnly && source.id > 0;
    if (runs) await keepBullhornSettings(ctx.deps.db, source.id, settings);
    const companyName = bullhornCompanyNameOf(settings, str(source.config.companyName));
    if (!companyName) throw new IngestError(`The Bullhorn portal at ${portal.host} names no company. Add its company name to the source.`);
    const cap = ctx.listingOnly ? BULLHORN_LIST_PAGE : constantsOf(ctx.deps).get('BULLHORN_JOBS_PER_RUN');
    const postings: RawPosting[] = [];
    const failures: FetchFailure[] = [];
    let start = 0;
    let total: number | null = null;
    let whole = false;
    while (start < cap) {
      if (ctx.signal.aborted) throw new IngestError('The run was stopped before it finished.');
      const count = Math.min(BULLHORN_LIST_PAGE, cap - start);
      const page = listAnswer(await ctx.http.getJson(bullhornListUrl(settings, start, count), restRequest(ctx.signal)));
      if (!page || page.total === null) throw new IngestError(`Bullhorn answered without the open jobs of the portal at ${portal.host}.`);
      total = page.total;
      for (const job of page.data) {
        const raw = bullhornPosting(job, settings, companyName);
        if (raw) postings.push(raw);
        else failures.push({ message: 'A job has no id or title.' });
      }
      start += page.data.length;
      // An empty page before the total is no whole list (it may have shrunk meanwhile): it closes nothing.
      if (page.data.length === 0 || start >= total) {
        whole = start >= total;
        break;
      }
    }
    ctx.log(`Bullhorn portal ${portal.host}: ${postings.length} of ${total ?? 0} open jobs${whole ? '' : ` (at most ${cap} a run: the list is read in part, and closes nothing)`}.`);
    // A job its list names but TailorIT could not read is no sign the others closed: the list is whole only without one.
    return { postings, complete: whole && failures.length === 0, failures };
  },
});
