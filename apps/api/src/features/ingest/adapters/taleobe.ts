import { DAY_MS, type JobVerifyReason } from '@tailorit/shared';
import { boardUrlOf, TALEOBE_POSTING_ID, taleobeBoardOf, taleobeJobUrl, taleobeListUrl, taleobePostingOf, taleobeSiteOfBoard, type TaleobeSite } from '@tailorit/shared/sourcing';
import { constantsOf } from '../../../core/constants/index';
import { assertNewReadAllowed, type NewReadKind } from '../../../core/http/identity';
import type { CompanyFacts } from '../boards/types';
import { jobPostingOf, jsonLdBlocksOf } from '../career/jsonld';
import type { IngestHttp } from '../http';
import { storedSourceJobId } from '../normalize';
import { IngestError, SourceNeedsSettingError, SourceNotFoundError, type FetchFailure, type RawPosting } from '../types';
import { isRecord, str, type Json } from './common';
import { defineAdapter } from './define';
import { zonelessIsoOf } from './eightfold';
import { runListedReads } from './listed-reads';
import { attributesOf, hasClass, inlineText, readPage, REDIRECT_STATUSES, tagsOf } from './page-boards';

// v391 MORE-A (SP v391 PLAN M-e, M-g; SP v391 EVIDENCE-3 §9, read 2026-11-27): a company's Taleo Business Edition careers
// site as a source (config `{ site: "<host>/<cluster><NN>/<ORG>/<cws>", companyName? }`), read as its pages are (no API;
// a cluster's robots.txt answered 404: asked before every page, as for any page).
//   - The list, /<cluster>/ats/careers/v2/searchResults?org=<ORG>&cws=<n>: server HTML (a plain GET), one row per job:
//     <h4 class="oracletaleocwsv2-head-title"><a href="…viewRequisition?org=&cws=&rid=<id>" class="viewJobLink">title</a>
//     </h4><div>place</div>…. More rows load from the page's own "next" link (jscroll's a.jscroll-next), each followed on
//     the same careers site at most TALEOBE_LIST_PAGES pages; the list is whole only when no next link is left and it
//     named a job (an empty or cut list closes nothing by its absence). A list sent elsewhere (Taleo's dispatcher, a
//     login page: an org this path doesn't serve, or none) is never followed: no such careers site.
//   - A posting's page, viewRequisition?org=&cws=&rid=<id>: one schema.org JobPosting (title, HTML description,
//     datePosted "2026-05-19 00:00:00.0": UTC, employmentType as free text, hiringOrganization {name}, jobLocation as free
//     text, identifier {value: <id>}). A closed or unknown posting answers 200 with Taleo's own words "This job has moved
//     or is no longer available": closed. A redirect to the dispatcher is no such careers site (never followed); a 404 or
//     410, or a page with neither, can't be read (never closed). <title> is always "Career Center" (never a name).
// A run reads the list, then each new job's page (then those not read for BOARD_PAGE_RECHECK_DAYS), at most
// TALEOBE_READS_PER_RUN a run (adapters/listed-reads.ts). The company is the JobPosting's, else the source's Company name
// (never the account's code). A new kind of read: the identity guard first.

const NEW_READ: NewReadKind = 'feed_read';

/** Taleo's own words on a closed or unknown posting's page. */
const CLOSED_WORDS = /This job has moved or is no longer available/i;
/** The CWS v2 template's mark on a careers site's pages (its list must carry it). */
const CWS_PAGE = /oracletaleocwsv2/;
/** One row of the list: its heading's link, and the place after it. */
const ROW = /<h4\b[^>]*\boracletaleocwsv2-head-title\b[^>]*>([\s\S]{0,4000}?)<\/h4\s*>\s*(?:<div\b[^>]*>([\s\S]{0,1000}?)<\/div\s*>)?/gi;
const ANCHOR = /<a\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]{0,2000}?)<\/a\s*>/i;

/** The careers site a source's config names, or IngestError. */
export function taleobeSiteOf(config: Record<string, unknown>): TaleobeSite {
  const site = taleobeSiteOfBoard(taleobeBoardOf(str(config.site) ?? ''));
  if (!site) throw new SourceNeedsSettingError("This source names no Taleo Business Edition careers site (its list's address with org= and cws=). Edit the source and add it.");
  return site;
}

/** A posting's page address as a run and a link read it (TBE's own parameter order). */
export const taleobePageUrl = (site: TaleobeSite, rid: string) =>
  `https://${site.host}/${site.cluster}/ats/careers/v2/viewRequisition?org=${encodeURIComponent(site.org)}&cws=${site.cws}&rid=${rid}`;

/** Whether a redirect leads to Taleo's dispatcher (an org this cluster path doesn't serve, or none) or a login page. */
function isDispatcher(location: string | null, site: TaleobeSite): boolean {
  const url = location ? boardUrlOf(location) : null;
  return Boolean(url && url.hostname.toLowerCase() === site.host && /^\/dispatcher\//i.test(url.pathname));
}

/** Whether an address is the same careers site's job posting or list (an org compared in any case). */
function sameSite(a: TaleobeSite, b: TaleobeSite): boolean {
  return a.host === b.host && a.cluster === b.cluster && a.org.toLowerCase() === b.org.toLowerCase() && a.cws === b.cws;
}

/** An address resolved against the page it is on, or null. */
function resolved(href: string, base: string) {
  try {
    return boardUrlOf(new URL(href, base).href);
  } catch {
    return null;
  }
}

/** One page of a careers site's list: its jobs (in the page's order), its failures and its next page's address. */
export function taleobeListPageOf(
  html: string,
  site: TaleobeSite,
  pageUrl: string,
  companyName: string,
): { listed: Map<string, RawPosting>; failures: FetchFailure[]; next: string | null; nextRefused: boolean } {
  const listed = new Map<string, RawPosting>();
  const failures: FetchFailure[] = [];
  for (const row of html.matchAll(ROW)) {
    const anchor = ANCHOR.exec(row[1] ?? '');
    const href = anchor ? attributesOf(anchor[1] ?? '').href : undefined;
    const url = href ? resolved(href, pageUrl) : null;
    const posting = url ? taleobePostingOf(url) : null;
    const title = anchor ? inlineText(anchor[2] ?? '') : '';
    if (!posting || !sameSite(posting.site, site)) {
      failures.push({ message: 'A listed job names no posting of this careers site.' });
      continue;
    }
    if (!title) {
      failures.push({ sourceJobId: posting.rid, message: `Job ${posting.rid} has no title.` });
      continue;
    }
    const place = row[2] ? inlineText(row[2]) : '';
    if (!listed.has(storedSourceJobId(posting.rid))) {
      listed.set(storedSourceJobId(posting.rid), {
        sourceJobId: posting.rid,
        title,
        company: { name: companyName },
        url: taleobeJobUrl(site, posting.rid),
        locations: place ? [place] : [],
      });
    }
  }
  // The page's own "next" link (jscroll's), followed only on the same careers site's pages.
  const nextTag = tagsOf(html, 'a').filter((tag) => hasClass(tag, 'jscroll-next') && tag.attributes.href).at(-1);
  let next: string | null = null;
  let nextRefused = false;
  if (nextTag) {
    const address = resolved(nextTag.attributes.href!, pageUrl);
    const ok = address !== null && address.protocol === 'https:' && address.hostname.toLowerCase() === site.host && address.pathname.startsWith(`/${site.cluster}/ats/careers/`);
    if (ok) next = new URL(nextTag.attributes.href!, pageUrl).href;
    else nextRefused = true;
  }
  return { listed, failures, next, nextRefused };
}

/** A careers site's list, read: its jobs and whether it is whole, or `gone` (no such careers site at this address). */
export type TaleobeList = { kind: 'listed'; listed: Map<string, RawPosting>; whole: boolean; failures: FetchFailure[] } | { kind: 'gone' };

/** Reads a careers site's list, its next pages too (at most `pages`; never following a redirect). */
export async function readTaleobeList(
  http: IngestHttp,
  site: TaleobeSite,
  options: { pages: number; companyName: string; signal?: AbortSignal },
): Promise<TaleobeList> {
  const listed = new Map<string, RawPosting>();
  const failures: FetchFailure[] = [];
  const seen = new Set<string>();
  let address: string | null = taleobeListUrl(site);
  let whole = true;
  for (let page = 0; address !== null; page += 1) {
    if (page >= options.pages || seen.has(address)) {
      whole = false;
      break;
    }
    seen.add(address);
    const answer = await readPage(http, address, { signal: options.signal, allow: [404, 410], followRedirects: false });
    if (page === 0 && (answer.status === 404 || answer.status === 410 || (REDIRECT_STATUSES.includes(answer.status) && isDispatcher(answer.location, site)))) return { kind: 'gone' };
    if (answer.status !== 200) throw new IngestError("Taleo Business Edition sent the careers site's list elsewhere: TailorIT tries again later.");
    if (!CWS_PAGE.test(answer.html)) throw new IngestError("Taleo Business Edition answered a page that is no careers site's list.");
    const read = taleobeListPageOf(answer.html, site, address, options.companyName);
    for (const [id, posting] of read.listed) if (!listed.has(id)) listed.set(id, posting);
    failures.push(...read.failures);
    if (read.nextRefused) whole = false;
    address = read.next;
  }
  return { kind: 'listed', listed, whole: whole && listed.size > 0 && failures.length === 0, failures };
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

/** What a posting's page says: its posting, and its company's facts. */
export interface TaleobePage {
  raw: RawPosting;
  company: CompanyFacts;
}

/**
 * A posting's page (its JobPosting) as the posting `rid` of `site`, named by `companyName` (the source's) first, else the
 * posting's employer, else none (''); null when it holds none. Throws IngestError for another posting's page.
 */
export function taleobePageOf(html: string, site: TaleobeSite, rid: string, companyName: string | null): TaleobePage | null {
  const node = jobPostingNodeOf(html);
  const posting = node ? jobPostingOf(node) : null;
  if (!node || !posting) return null;
  if (posting.identifier && posting.identifier !== rid) throw new IngestError('Taleo Business Edition answered with another posting.');
  const identifier = isRecord(node.identifier) ? str(node.identifier.name) : null;
  const ownName = posting.hiringOrganization?.name ?? identifier;
  const raw: RawPosting = {
    sourceJobId: rid,
    title: posting.title,
    company: { name: companyName ?? ownName ?? '' },
    descriptionHtml: posting.descriptionHtml,
    url: taleobeJobUrl(site, rid),
    locations: posting.locations,
    employmentText: posting.employmentText,
    salary: posting.salary,
    postedAt: zonelessIsoOf(node.datePosted),
  };
  return { raw, company: { name: ownName } };
}

/** One posting's read: found, closed (`found: false`), or why it can't be read (`noBoard`: no such careers site here). */
export type TaleobeRead = ({ found: true } & TaleobePage) | { found: false } | { found: false; unreadable: JobVerifyReason; noBoard?: true };

/**
 * One posting read from its page (a redirect is never followed): closed on Taleo's own words. Throws IngestHttpError
 * when Taleo fails or refuses, RobotsRefusal when robots.txt refuses the page, IngestError when the page holds no posting
 * (or another one) or sends the read elsewhere.
 */
export async function readTaleobePosting(
  http: IngestHttp,
  site: TaleobeSite,
  rid: string,
  options: { companyName?: string | null; signal?: AbortSignal } = {},
): Promise<TaleobeRead> {
  if (!TALEOBE_POSTING_ID.test(rid)) throw new IngestError('TailorIT does not know this Taleo Business Edition posting.');
  const answer = await readPage(http, taleobePageUrl(site, rid), { signal: options.signal, allow: [404, 410], followRedirects: false });
  if (answer.status === 404 || answer.status === 410) return { found: false, unreadable: 'no_posting' };
  if (REDIRECT_STATUSES.includes(answer.status)) {
    if (isDispatcher(answer.location, site)) return { found: false, unreadable: 'no_posting', noBoard: true };
    throw new IngestError("Taleo Business Edition sent the posting's page elsewhere.");
  }
  const read = taleobePageOf(answer.html, site, rid, options.companyName ?? null);
  if (read) return { found: true, ...read };
  if (CLOSED_WORDS.test(answer.html)) return { found: false };
  throw new IngestError("The posting's page holds no JobPosting.");
}

export const taleobeAdapter = defineAdapter({
  kind: 'taleobe',
  label: 'Taleo Business Edition careers site',
  access: 'page',
  hosts: ['*.tbe.taleo.net'],
  // The list and a posting's page (pages: robots.txt asked before each).
  robotsPaths(source) {
    try {
      const site = taleobeSiteOf(source.config);
      return [`/${site.cluster}/ats/careers/v2/searchResults`, `/${site.cluster}/ats/careers/v2/viewRequisition`];
    } catch {
      return [];
    }
  },
  async fetch(source, ctx) {
    assertNewReadAllowed(ctx.deps, NEW_READ);
    const site = taleobeSiteOf(source.config);
    const named = str(source.config.companyName);
    const runs = !ctx.listingOnly && source.id > 0;
    // A listing-only read (Test, a discovery check) reads the list's first page and no job's page.
    const constants = runs ? constantsOf(ctx.deps) : null;
    const list = await readTaleobeList(ctx.http, site, { pages: constants ? constants.get('TALEOBE_LIST_PAGES') : 1, companyName: named ?? '', signal: ctx.signal });
    if (list.kind === 'gone') {
      throw new SourceNotFoundError(`Taleo Business Edition has no careers site ${site.cws} of "${site.org}" at ${site.host}/${site.cluster}. Check its list's address.`);
    }
    ctx.log(`Taleo Business Edition ${site.org} (${site.cws}): ${list.listed.size} jobs${list.whole ? '' : ' (not taken as the whole list: nothing closes by its absence)'}.`);
    return runListedReads(source, ctx, {
      label: `Taleo Business Edition ${site.org}`,
      host: site.host,
      listed: list.listed,
      whole: list.whole,
      failures: list.failures,
      read: async (_id, item) => {
        const read = await readTaleobePosting(ctx.http, site, item.sourceJobId, { companyName: named ?? null, signal: ctx.signal });
        if (!read.found) {
          if ('unreadable' in read) throw new IngestError(`Taleo Business Edition's job ${item.sourceJobId} could not be read now.`);
          return null;
        }
        if (!read.raw.company.name) throw new IngestError(`Taleo Business Edition's job ${item.sourceJobId} names no company: type the source's Company name.`);
        return { ...read.raw, locations: read.raw.locations && read.raw.locations.length > 0 ? read.raw.locations : item.locations };
      },
      budget: constants ? constants.get('TALEOBE_READS_PER_RUN') : 0,
      recheckMs: constants ? constants.get('BOARD_PAGE_RECHECK_DAYS') * DAY_MS : 0,
    });
  },
});
