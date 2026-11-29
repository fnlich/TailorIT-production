import { DAY_MS, type JobVerifyReason } from '@tailorit/shared';
import { boardUrlOf, careerplugCompany, careerplugJobUrl } from '@tailorit/shared/sourcing';
import { constantsOf } from '../../../core/constants/index';
import { assertNewReadAllowed, type NewReadKind } from '../../../core/http/identity';
import type { CompanyFacts } from '../boards/types';
import { jobPostingOf, jsonLdBlocksOf } from '../career/jsonld';
import type { IngestHttp } from '../http';
import { storedSourceJobId } from '../normalize';
import { IngestError, SourceNeedsSettingError, SourceNotFoundError, type FetchFailure, type RawPosting } from '../types';
import { isRecord, nameFromSlug, str, type Json } from './common';
import { defineAdapter } from './define';
import { runListedReads } from './listed-reads';
import { addressOn, elementsWithClass, inlineText, metaContent, readPage, REDIRECT_STATUSES, titleOf } from './page-boards';

// v39 ATS (SP v39 PLAN "P"; SP v39 EVIDENCE.md C2): a company's CareerPlug board as a source,
// <company>.careerplug.com (config `{ company, companyName? }`; robots.txt allows /jobs and /jobs/<id>, and
// /jobs/<id>/apps/new: its /apps/ rule is from the path's start).
//   - A posting, /jobs/<id>/apps/new (its job page /jobs/<id> answers a redirect there): one JSON-LD JobPosting (title, an
//     entity-escaped HTML description, decoded once; datePosted; employmentType; identifier {value: <id>};
//     hiringOrganization {name, sameAs: its website without a scheme}; industry; baseSalary whose amounts are strings;
//     jobLocation, or a remote job's jobLocationType TELECOMMUTE + applicationLocationRequirement {name: "USA"}),
//     `.job-info` ("Full Time · Fully Remote - US"), og:image the company's logo, then the application form, which is
//     never read or kept. Read without following a redirect (and no cookie is ever sent back: the ingest client keeps
//     none).
//   - An unknown or closed posting answers a redirect off the company's host to CareerPlug's global search
//     (app.careerplug.com/jobs), which an unknown company's pages answer too: the posting is closed only when the
//     company's own list answers and does not name it (one more request, only then); a list that redirects away says
//     the company is unknown (can't read); a list that names it, or no list, is try later. A 404 or 410 closes it.
//   - The list, /jobs: one JSON-LD ItemList of JobPostings (no url: each one's link is /jobs/<identifier.value>; their
//     descriptions plain text), no paging. A page with no ItemList is not taken as the whole list.
// A run reads the list, then each job's own page for its HTML text (adapters/listed-reads.ts), at most
// CAREERPLUG_READS_PER_RUN a run. A new kind of read: the identity guard first ('feed_read').

const NEW_READ: NewReadKind = 'feed_read';

/** CareerPlug's global job search, where an unknown posting's (and an unknown company's) pages are sent. */
const SEARCH_HOST = 'app.careerplug.com';
/** A posting's id. */
const JOB_ID = /^\d{1,15}$/;

/** A posting's page, read for its JobPosting (its application page: the job page answers a redirect there). */
export const careerplugApplicationUrl = (company: string, id: string) => `${careerplugJobUrl(company, id)}/apps/new`;
/** A company's list. */
export const careerplugListUrl = (company: string) => `https://${company}.careerplug.com/jobs`;

/** Whether a redirect leads to CareerPlug's global job search (app.careerplug.com/jobs), its "no such page". */
function isSearchPage(location: string | null): boolean {
  const url = location ? boardUrlOf(location) : null;
  return Boolean(url && url.hostname.toLowerCase() === SEARCH_HOST && /^\/jobs\/?$/.test(url.pathname));
}

/** The company a source's config names (lower case), or IngestError. */
export function careerplugCompanyOf(config: Record<string, unknown>): string {
  const company = careerplugCompany(str(config.company) ?? '');
  if (!company) throw new SourceNeedsSettingError('This source has no CareerPlug company (<company>.careerplug.com). Edit the source and add it.');
  return company;
}

/** The @type words of a JSON-LD node. */
const typesOf = (node: Json): string[] => (Array.isArray(node['@type']) ? node['@type'] : [node['@type']]).map((type) => String(type ?? ''));

/** The JSON-LD nodes of a page whose @type is `type` (at a block's top level, or in its @graph). */
function nodesOf(html: string, type: string): Json[] {
  const nodes: Json[] = [];
  for (const block of jsonLdBlocksOf(html)) {
    for (const item of Array.isArray(block) ? block : [block]) {
      if (!isRecord(item)) continue;
      const graph = Array.isArray(item['@graph']) ? item['@graph'].filter(isRecord) : [];
      for (const node of [item, ...graph]) if (typesOf(node).includes(type)) nodes.push(node);
    }
  }
  return nodes;
}

/** A website CareerPlug writes without a scheme ("www.acme-robotics.example") as an https address, or null. */
function websiteOf(value: unknown): string | null {
  const text = str(Array.isArray(value) ? value[0] : value);
  if (!text || text.length > 300) return null;
  return addressOn(/^https?:\/\//i.test(text) ? text : `https://${text}`, 'https://example.invalid/', (host) => host.includes('.'));
}

/** Where a remote posting's applicants may live: CareerPlug's applicationLocationRequirement (and schema.org's key). */
function applicantPlacesOf(node: Json): string[] {
  const places: string[] = [];
  for (const key of ['applicationLocationRequirement', 'applicantLocationRequirements']) {
    const value = node[key];
    for (const item of Array.isArray(value) ? value : [value]) {
      const name = isRecord(item) ? str(item.name) : str(item);
      if (name && name.length <= 100 && !places.includes(name)) places.push(name);
    }
  }
  return places;
}

/** A CareerPlug JobPosting node as a RawPosting of `company`'s posting `id`, and its company's facts; null with no title. */
export function careerplugPostingOf(
  node: Json,
  company: string,
  id: string,
  companyName: string | null,
  extra: { arrangementText?: string | null; logoUrl?: string | null } = {},
): { raw: RawPosting; company: CompanyFacts } | null {
  const posting = jobPostingOf(node);
  if (!posting) return null;
  const ownName = posting.hiringOrganization?.name ?? null;
  const remote = posting.remote ? applicantPlacesOf(node).map((place) => `Remote, ${place}`) : [];
  const locations = [...(posting.remote && remote.length === 0 ? ['Remote'] : remote), ...posting.locations];
  const isHtml = /<[a-z!/]/i.test(posting.descriptionHtml ?? '');
  const raw: RawPosting = {
    sourceJobId: id,
    title: posting.title,
    company: { name: companyName ?? ownName ?? nameFromSlug(company) },
    // The list gives plain text, a posting's own page HTML.
    ...(isHtml ? { descriptionHtml: posting.descriptionHtml } : { descriptionText: posting.descriptionHtml }),
    url: careerplugJobUrl(company, id),
    locations,
    employmentText: posting.employmentText,
    ...(extra.arrangementText ? { arrangementText: extra.arrangementText } : {}),
    salary: posting.salary,
    industry: posting.industry,
    postedAt: posting.datePosted,
  };
  const website = isRecord(node.hiringOrganization) ? websiteOf(node.hiringOrganization.sameAs) : null;
  return { raw, company: { name: ownName, logoUrl: extra.logoUrl ?? null, website } };
}

/** What a CareerPlug posting's page says: its posting, and its company's facts. */
export interface CareerplugPage {
  raw: RawPosting;
  company: CompanyFacts;
}

/** A posting's page (its JSON-LD JobPosting) as the posting `id` of `company`; null when it holds none. */
export function careerplugPageOf(html: string, company: string, id: string, companyName: string | null): CareerplugPage | null {
  const node = nodesOf(html, 'JobPosting')[0];
  if (!node) return null;
  const identifier = isRecord(node.identifier) ? str(node.identifier.value) : str(node.identifier);
  if (identifier && identifier !== id) throw new IngestError('CareerPlug answered with another posting.');
  const info = elementsWithClass(html, 'div', 'job-info').map(inlineText).find(Boolean) ?? null;
  const logoUrl = addressOn(metaContent(html, 'og:image'), careerplugJobUrl(company, id), () => true);
  const read = careerplugPostingOf(node, company, id, companyName, { arrangementText: info, logoUrl });
  if (!read) return null;
  // A title CareerPlug writes as "<Title> | <Company>" names the company when the JobPosting does not.
  if (!read.company.name) read.company.name = /\|\s*(.+)$/.exec(titleOf(html) ?? '')?.[1]?.trim() || null;
  return read;
}

/** A company's list: its jobs by id (in the list's order, plain-text descriptions) and whether it is the whole list. */
export function careerplugListOf(html: string, company: string, companyName: string | null): { listed: Map<string, RawPosting>; whole: boolean; failures: FetchFailure[] } {
  const listed = new Map<string, RawPosting>();
  const failures: FetchFailure[] = [];
  const lists = nodesOf(html, 'ItemList');
  for (const list of lists) {
    const items = Array.isArray(list.itemListElement) ? list.itemListElement : [];
    for (const element of items) {
      const item = isRecord(element) && isRecord(element.item) ? element.item : isRecord(element) ? element : null;
      if (!item || !typesOf(item).includes('JobPosting')) continue;
      const id = isRecord(item.identifier) ? str(item.identifier.value) : str(item.identifier);
      if (!id || !JOB_ID.test(id)) {
        failures.push({ message: 'A listed job has no CareerPlug job number.' });
        continue;
      }
      if (listed.has(storedSourceJobId(id))) continue;
      const read = careerplugPostingOf(item, company, id, companyName);
      if (!read) failures.push({ sourceJobId: id, message: `Job ${id} has no title.` });
      else listed.set(storedSourceJobId(id), read.raw);
    }
  }
  // The whole list: one ItemList whose count is its items' (a list cut short closes nothing by its absence).
  const only = lists.length === 1 ? lists[0]! : null;
  const count = only && typeof only.numberOfItems === 'number' ? only.numberOfItems : null;
  const items = only === null ? null : Array.isArray(only.itemListElement) ? only.itemListElement.length : count === 0 ? 0 : null;
  const whole = items !== null && (count === null || count === items);
  return { listed, whole, failures };
}

/** A company's list, read: its jobs, or `gone` (CareerPlug knows no such company: a 404, 410 or its search). */
export type CareerplugList = { kind: 'listed'; listed: Map<string, RawPosting>; whole: boolean; failures: FetchFailure[]; title: string | null } | { kind: 'gone' };

/** Reads a company's list (never following a redirect). Throws IngestHttpError when CareerPlug fails. */
export async function readCareerplugList(http: IngestHttp, company: string, companyName: string | null, signal?: AbortSignal): Promise<CareerplugList> {
  const answer = await readPage(http, careerplugListUrl(company), { signal, allow: [404, 410], followRedirects: false });
  if (answer.status === 404 || answer.status === 410 || (REDIRECT_STATUSES.includes(answer.status) && isSearchPage(answer.location))) return { kind: 'gone' };
  if (REDIRECT_STATUSES.includes(answer.status)) throw new IngestError("CareerPlug sent the company's list elsewhere: TailorIT tries again later.");
  return { kind: 'listed', ...careerplugListOf(answer.html, company, companyName), title: titleOf(answer.html) };
}

/**
 * One posting's read: found (its posting and its company's facts), gone, or why it can't be read now or at all. v39 FIX-P
 * (D3, D4): `noBoard`, CareerPlug knows no such company (its link adds no source; "No such board").
 */
export type CareerplugRead = ({ found: true } & CareerplugPage) | { found: false } | { found: false; unreadable: JobVerifyReason; noBoard?: true };

/**
 * One posting read from its page (on the company's host; a redirect is never followed): gone on a 404 or 410, or on
 * CareerPlug's redirect to its search once the company's list answered without it (see the top). Throws IngestHttpError
 * when CareerPlug fails, RobotsRefusal when robots.txt refuses the read, and IngestError when the page holds no posting
 * (or another one) or sends the read elsewhere.
 * v39 FIX-P (REVIEW39-beh M3): `listOf` gives the company's list the read already holds or shares (a run's list; a
 * link's read through the feed cache, boards/careerplug.ts), so the list is never read once per posting; absent, it is
 * read here.
 */
export async function readCareerplugPosting(
  http: IngestHttp,
  company: string,
  id: string,
  options: { companyName?: string | null; signal?: AbortSignal; listOf?: () => Promise<CareerplugList> } = {},
): Promise<CareerplugRead> {
  if (!JOB_ID.test(id)) throw new IngestError('TailorIT does not know this CareerPlug posting.');
  const answer = await readPage(http, careerplugApplicationUrl(company, id), { signal: options.signal, allow: [404, 410], followRedirects: false });
  if (answer.status === 404 || answer.status === 410) return { found: false };
  if (REDIRECT_STATUSES.includes(answer.status)) {
    if (!isSearchPage(answer.location)) throw new IngestError("CareerPlug sent the posting's page elsewhere.");
    // Closed only on the company's own word: its list answers and does not name the posting.
    const list = options.listOf ? await options.listOf() : await readCareerplugList(http, company, null, options.signal);
    if (list.kind === 'gone') return { found: false, unreadable: 'no_posting', noBoard: true }; // v39 FIX-P (D3, D4)
    if (list.whole && !list.listed.has(storedSourceJobId(id))) return { found: false };
    return { found: false, unreadable: 'unavailable' };
  }
  const read = careerplugPageOf(answer.html, company, id, options.companyName ?? null);
  if (!read) throw new IngestError("The posting's page holds no JobPosting.");
  return { found: true, ...read };
}

/** The company facts applied to a run's posting (its logo and website ride to the company's record). */
function withFacts(raw: RawPosting, facts: CompanyFacts): RawPosting {
  return {
    ...raw,
    company: {
      ...raw.company,
      ...(facts.logoUrl ? { logoSourceUrl: facts.logoUrl } : {}),
      ...(facts.website && !raw.company.website ? { website: facts.website } : {}),
    },
  };
}

export const careerplugAdapter = defineAdapter({
  kind: 'careerplug',
  label: 'CareerPlug company',
  access: 'page',
  hosts: ['*.careerplug.com'],
  // The list and a posting's page (each read under /jobs/<id>/apps/new).
  robotsPaths(source) {
    try {
      careerplugCompanyOf(source.config);
      return ['/jobs', '/jobs/0/apps/new'];
    } catch {
      return [];
    }
  },
  async fetch(source, ctx) {
    assertNewReadAllowed(ctx.deps, NEW_READ);
    const company = careerplugCompanyOf(source.config);
    const named = str(source.config.companyName);
    const list = await readCareerplugList(ctx.http, company, named, ctx.signal);
    if (list.kind === 'gone') throw new SourceNotFoundError(`CareerPlug has no company "${company}" (${company}.careerplug.com). Check the company name.`);
    ctx.log(`CareerPlug ${company}: ${list.listed.size} jobs${list.whole ? '' : ' (not taken as the whole list: nothing closes by its absence)'}.`);
    const constants = constantsOf(ctx.deps);
    const runs = !ctx.listingOnly && source.id > 0;
    return runListedReads(source, ctx, {
      label: `CareerPlug ${company}`,
      host: `${company}.careerplug.com`,
      listed: list.listed,
      whole: list.whole,
      failures: list.failures,
      read: async (_id, item) => {
        // v39 FIX-P (beh-M3): a listed job's redirect is judged on the list this run already read (never read again).
        const read = await readCareerplugPosting(ctx.http, company, item.sourceJobId, { companyName: named ?? null, signal: ctx.signal, listOf: async () => list });
        if (!read.found) {
          if ('unreadable' in read) throw new IngestError(`CareerPlug's job ${item.sourceJobId} could not be read now.`);
          return null;
        }
        const raw = withFacts(read.raw, read.company);
        return { ...raw, locations: raw.locations && raw.locations.length > 0 ? raw.locations : item.locations };
      },
      budget: runs ? constants.get('CAREERPLUG_READS_PER_RUN') : 0,
      recheckMs: runs ? constants.get('BOARD_PAGE_RECHECK_DAYS') * DAY_MS : 0,
    });
  },
});
