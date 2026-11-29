import { DAY_MS } from '@tailorit/shared';
import { boardUrlOf, jazzhrBoardUrl, jazzhrCompany, jazzhrJobUrl, jazzhrPostingOf } from '@tailorit/shared/sourcing';
import { constantsOf } from '../../../core/constants/index';
import { assertNewReadAllowed, type NewReadKind } from '../../../core/http/identity';
import type { CompanyFacts } from '../boards/types';
import { jsonLdBlocksOf, pageJobPosting } from '../career/jsonld';
import type { IngestHttp } from '../http';
import { storedSourceJobId } from '../normalize';
import { IngestError, SourceNeedsSettingError, SourceNotFoundError, type FetchFailure, type RawPosting } from '../types';
import { isRecord, nameFromSlug, str, type Json } from './common';
import { defineAdapter } from './define';
import { runListedReads } from './listed-reads';
import { addressOn, anyTagsOf, hasClass, inlineText, innerHtmlOf, metaContent, readPage, REDIRECT_STATUSES, titleOf, type NamedTag } from './page-boards';

// v39 ATS (SP v39 PLAN "P"; SP v39 EVIDENCE.md C5, C5b): a company's JazzHR board as a source, <company>.applytojob.com
// (config `{ company, companyName? }`; robots.txt disallows /cb only). Two page templates are live:
//   - a posting, /apply/<code>/<Slug>: its <link rel="canonical"> is the clean link. The newer template carries one JSON-LD
//     JobPosting (title, HTML description, datePosted, validThrough, employmentType, hiringOrganization {name, sameAs,
//     logo}, jobLocation) and #job-description; the older one no JobPosting, its job in element ids
//     (#resumator-job-title, -location, -type, -experience, -description). Both carry a JSON-LD Organization (the
//     company's name and website) and og:image (its logo). The JobPosting is read first, the ids after. The apply form
//     (#resumator-job-application, the form under #job-application-form-container) is never read or kept.
//   - A gone posting answers HTTP 410 (its words differ: "no longer available", "put on hold"): the status says closed,
//     never the words; a 404 too. validThrough is JazzHR's default (datePosted + 90 days), never a closing date: a JazzHR
//     job never closes on it. A redirect is followed once only to the same posting's own page.
//   - The list, /apply: a table (tr.resumator-table-row-*: a.resumator-job-title-link, the department and place cells) in
//     the older template, a list (li.list-group-item: h3.list-group-item-heading > a, then the place after
//     i.fa-map-marker and the department after i.fa-sitemap) in the newer; no paging. A page with neither is not taken as
//     the whole list.
// A run reads the list, then each job's own page (adapters/listed-reads.ts), at most JAZZHR_READS_PER_RUN a run. A new
// kind of read: the identity guard first ('feed_read'). No cookie is ever sent back (the ingest client keeps none).

const NEW_READ: NewReadKind = 'feed_read';

/** The company a source's config names (lower case), or IngestError. */
export function jazzhrCompanyOf(config: Record<string, unknown>): string {
  const company = jazzhrCompany(str(config.company) ?? '');
  if (!company) throw new SourceNeedsSettingError('This source has no JazzHR company (<company>.applytojob.com). Edit the source and add it.');
  return company;
}

/** The @type words of a JSON-LD node. */
const typesOf = (node: Json): string[] => (Array.isArray(node['@type']) ? node['@type'] : [node['@type']]).map((type) => String(type ?? ''));

/** The first JSON-LD Organization of a page (the company's), or null. */
function organizationOf(html: string): Json | null {
  for (const block of jsonLdBlocksOf(html)) {
    for (const item of Array.isArray(block) ? block : [block]) {
      if (isRecord(item) && typesOf(item).includes('Organization')) return item;
    }
  }
  return null;
}

/** The element whose id is `id`, and its inner HTML; null when the page has none. */
function byId(html: string, tags: readonly NamedTag[], id: string): string | null {
  const tag = tags.find((each) => each.attributes.id === id);
  return tag ? innerHtmlOf(html, tag, tag.name) : null;
}

/** The text of the element whose id is `id` (one line), or null. */
function textById(html: string, tags: readonly NamedTag[], id: string): string | null {
  const inner = byId(html, tags, id);
  const text = inner === null ? '' : inlineText(inner);
  return text || null;
}

/** An https address, or null. */
const https = (value: unknown, base: string): string | null => addressOn(str(value), base, (host) => host.includes('.'));

/** What a JazzHR posting's page says: its posting, and its company's facts. */
export interface JazzhrPage {
  raw: RawPosting;
  company: CompanyFacts;
}

/**
 * A posting's page as the posting `code` of `company` (its clean link `page`), from its JSON-LD JobPosting (the newer
 * template) or its element ids (the older); null when it holds neither. validThrough is never read as an end date.
 */
export function jazzhrPageOf(html: string, company: string, code: string, page: string, companyName: string | null): JazzhrPage | null {
  const tags = anyTagsOf(html);
  const organization = organizationOf(html);
  const posting = pageJobPosting(html, page);
  if (posting?.url) {
    const own = boardUrlOf(posting.url);
    const named = own ? jazzhrPostingOf(own) : null;
    if (named && (named.company !== company || named.code !== code)) throw new IngestError('JazzHR answered with another posting.');
  }
  let raw: Omit<RawPosting, 'company'> | null = null;
  if (posting) {
    const located = tags.find((tag) => tag.name === 'div' && tag.attributes.title === 'Location');
    const place = located ? inlineText(innerHtmlOf(html, located, 'div') ?? '') : '';
    const locations = posting.locations.length > 0 ? posting.locations : place ? [place] : [];
    raw = {
      sourceJobId: code,
      title: posting.title,
      descriptionHtml: posting.descriptionHtml ?? byId(html, tags, 'job-description'),
      url: page,
      locations: posting.remote && locations.length === 0 ? ['Remote'] : locations,
      employmentText: posting.employmentText ?? textById(html, tags, 'resumator-job-employment'),
      salary: posting.salary,
      postedAt: posting.datePosted,
    };
  } else {
    const title = textById(html, tags, 'resumator-job-title');
    if (!title) return null;
    const place = textById(html, tags, 'resumator-job-location');
    raw = {
      sourceJobId: code,
      title,
      descriptionHtml: byId(html, tags, 'resumator-job-description') ?? byId(html, tags, 'job-description'),
      url: page,
      locations: place ? [place] : [],
      employmentText: textById(html, tags, 'resumator-job-type') ?? textById(html, tags, 'resumator-job-employment'),
      // No date on this template: the job shows when TailorIT first saw it.
      postedAt: null,
    };
  }
  // The company: the JobPosting's employer, the page's Organization, else its <title> ("<Title> - <Company> - Career Page").
  const ownName =
    posting?.hiringOrganization?.name ??
    str(organization?.name) ??
    /^.+? - (.+?) - Career Page$/.exec(titleOf(html) ?? '')?.[1]?.trim() ??
    null;
  const website = https(organization?.url, page) ?? posting?.hiringOrganization?.sameAs[0] ?? posting?.hiringOrganization?.url ?? null;
  const logoUrl = posting?.hiringOrganization?.logo ?? addressOn(metaContent(html, 'og:image'), page, () => true);
  return {
    raw: { ...raw, company: { name: companyName ?? ownName ?? nameFromSlug(company) } },
    company: { name: ownName, logoUrl, website },
  };
}

/** One posting's read: found (its posting and its company's facts), or gone. */
export type JazzhrRead = ({ found: true } & JazzhrPage) | { found: false };

/**
 * One posting read from its own page `page` (its clean link: a redirect is followed once, only to the same posting's
 * page): gone on HTTP 410 or 404. Throws IngestHttpError when JazzHR fails, RobotsRefusal when robots.txt refuses the
 * read, and IngestError when the page holds no posting (or another one) or sends the read elsewhere.
 */
export async function readJazzhrPosting(
  http: IngestHttp,
  page: string,
  options: { companyName?: string | null; signal?: AbortSignal } = {},
): Promise<JazzhrRead> {
  const url = boardUrlOf(page);
  const posting = url ? jazzhrPostingOf(url) : null;
  if (!posting) throw new IngestError('TailorIT does not know this JazzHR posting.');
  let address = jazzhrJobUrl(posting.company, posting.code, posting.slug);
  let answer = await readPage(http, address, { signal: options.signal, allow: [404, 410], followRedirects: false });
  if (REDIRECT_STATUSES.includes(answer.status)) {
    // Its own page under another slug, once; anywhere else is no read of this posting.
    const to = answer.location ? boardUrlOf(answer.location) : null;
    const next = to ? jazzhrPostingOf(to) : null;
    if (!next || next.company !== posting.company || next.code !== posting.code) throw new IngestError("JazzHR sent the posting's page elsewhere.");
    address = jazzhrJobUrl(next.company, next.code, next.slug);
    answer = await readPage(http, address, { signal: options.signal, allow: [404, 410], followRedirects: false });
    if (REDIRECT_STATUSES.includes(answer.status)) throw new IngestError("JazzHR sent the posting's page elsewhere.");
  }
  // SP v39 EVIDENCE C5: the status says gone (410), whatever the page's words.
  if (answer.status === 410 || answer.status === 404) return { found: false };
  const read = jazzhrPageOf(answer.html, posting.company, posting.code, address, options.companyName ?? null);
  if (!read) throw new IngestError("The posting's page holds no job.");
  return { found: true, ...read };
}

/** A listed job from its link's anchor: its posting, or null for a link that is not one of `company`'s. */
function listedOf(href: string | undefined, company: string): { code: string; page: string } | null {
  const address = addressOn(href, jazzhrBoardUrl(company), (host) => host === `${company}.applytojob.com`);
  const url = address ? boardUrlOf(address) : null;
  const posting = url ? jazzhrPostingOf(url) : null;
  return posting && posting.company === company ? { code: posting.code, page: jazzhrJobUrl(company, posting.code, posting.slug) } : null;
}

/** The text after an icon `<i class="fa ... <icon>">` among a row's items (the newer template's place and department). */
function itemAfterIcon(inner: string, icon: string): string | null {
  for (const item of anyTagsOf(inner).filter((tag) => tag.name === 'li')) {
    const text = innerHtmlOf(inner, item, 'li') ?? '';
    if (anyTagsOf(text).some((tag) => tag.name === 'i' && hasClass(tag, icon))) {
      const words = inlineText(text);
      if (words) return words;
    }
  }
  return null;
}

/** A company's list (either template): its jobs by code (in the list's order, no full text) and whether it is whole. */
export function jazzhrListOf(html: string, company: string, companyName: string): { listed: Map<string, RawPosting>; whole: boolean; failures: FetchFailure[] } {
  const listed = new Map<string, RawPosting>();
  const failures: FetchFailure[] = [];
  const tags = anyTagsOf(html);
  const add = (link: { code: string; page: string } | null, title: string, place: string | null, department: string | null) => {
    if (!link || listed.has(storedSourceJobId(link.code))) return;
    if (!title) {
      failures.push({ sourceJobId: link.code, message: `Job ${link.code} has no title.` });
      return;
    }
    listed.set(storedSourceJobId(link.code), {
      sourceJobId: link.code,
      title,
      company: { name: companyName },
      url: link.page,
      locations: place ? [place] : [],
      department,
    });
  };
  // The older template: a table's rows.
  for (const row of tags.filter((tag) => tag.name === 'tr' && (hasClass(tag, 'resumator-table-row-odd') || hasClass(tag, 'resumator-table-row-even')))) {
    const inner = innerHtmlOf(html, row, 'tr') ?? '';
    const inside = anyTagsOf(inner);
    const anchor = inside.find((tag) => tag.name === 'a' && hasClass(tag, 'resumator-job-title-link'));
    if (!anchor) continue;
    const cell = (name: string) => {
      const tag = inside.find((each) => each.name === 'td' && hasClass(each, name));
      return tag ? (innerHtmlOf(inner, tag, 'td') ?? '') : '';
    };
    const department = cell('resumator-department-column');
    const none = anyTagsOf(department).some((tag) => hasClass(tag, 'resumator-table-no-department'));
    add(listedOf(anchor.attributes.href, company), inlineText(innerHtmlOf(inner, anchor, 'a') ?? ''), inlineText(cell('resumator-job-location-column')) || null, none ? null : inlineText(department) || null);
  }
  // The newer template: a list's items.
  for (const item of tags.filter((tag) => tag.name === 'li' && hasClass(tag, 'list-group-item'))) {
    const inner = innerHtmlOf(html, item, 'li') ?? '';
    const inside = anyTagsOf(inner);
    const heading = inside.find((tag) => tag.name === 'h3' && hasClass(tag, 'list-group-item-heading'));
    const headingHtml = heading ? (innerHtmlOf(inner, heading, 'h3') ?? '') : '';
    const anchor = anyTagsOf(headingHtml).find((tag) => tag.name === 'a');
    if (!anchor) continue;
    add(listedOf(anchor.attributes.href, company), inlineText(innerHtmlOf(headingHtml, anchor, 'a') ?? ''), itemAfterIcon(inner, 'fa-map-marker'), itemAfterIcon(inner, 'fa-sitemap'));
  }
  const table = tags.some((tag) => tag.name === 'table' && hasClass(tag, 'resumator-job-listings'));
  const list = tags.some((tag) => tag.name === 'div' && hasClass(tag, 'jobs-list')) && tags.some((tag) => tag.name === 'ul' && hasClass(tag, 'list-group'));
  const paged = tags.some((tag) => hasClass(tag, 'pagination'));
  return { listed, whole: (table || list) && !paged, failures };
}

export const jazzhrAdapter = defineAdapter({
  kind: 'jazzhr',
  label: 'JazzHR company',
  access: 'page',
  hosts: ['*.applytojob.com'],
  // The list and a posting's page (/apply/<code>/<slug>).
  robotsPaths(source) {
    try {
      jazzhrCompanyOf(source.config);
      return ['/apply', '/apply/0000000000/x'];
    } catch {
      return [];
    }
  },
  async fetch(source, ctx) {
    assertNewReadAllowed(ctx.deps, NEW_READ);
    const company = jazzhrCompanyOf(source.config);
    const named = str(source.config.companyName);
    const answer = await readPage(ctx.http, jazzhrBoardUrl(company), { signal: ctx.signal, allow: [404, 410], followRedirects: false });
    // "No such company" only on a 404 or 410; a redirect (a sign-in or check page) is a failed run.
    if (answer.status === 404 || answer.status === 410) {
      throw new SourceNotFoundError(`JazzHR has no company "${company}" (${company}.applytojob.com). Check the company name.`);
    }
    if (REDIRECT_STATUSES.includes(answer.status)) throw new IngestError("JazzHR sent the company's list elsewhere: TailorIT tries again later.");
    const organization = organizationOf(answer.html);
    const companyName = named ?? str(organization?.name) ?? /^(.+?) - Career Page$/.exec(titleOf(answer.html) ?? '')?.[1]?.trim() ?? nameFromSlug(company);
    const { listed, whole, failures } = jazzhrListOf(answer.html, company, companyName);
    ctx.log(`JazzHR ${company}: ${listed.size} jobs${whole ? '' : ' (not taken as the whole list: nothing closes by its absence)'}.`);
    const constants = constantsOf(ctx.deps);
    const runs = !ctx.listingOnly && source.id > 0;
    return runListedReads(source, ctx, {
      label: `JazzHR ${company}`,
      host: `${company}.applytojob.com`,
      listed,
      whole,
      failures,
      read: async (_id, item) => {
        const read = await readJazzhrPosting(ctx.http, item.url, { companyName: named ?? null, signal: ctx.signal });
        if (!read.found) return null;
        const raw = read.raw;
        return {
          ...raw,
          company: {
            ...raw.company,
            ...(named ? { name: named } : {}),
            ...(read.company.logoUrl ? { logoSourceUrl: read.company.logoUrl } : {}),
            ...(read.company.website ? { website: read.company.website } : {}),
          },
          locations: raw.locations && raw.locations.length > 0 ? raw.locations : item.locations,
          department: raw.department ?? item.department ?? null,
        };
      },
      budget: runs ? constants.get('JAZZHR_READS_PER_RUN') : 0,
      recheckMs: runs ? constants.get('BOARD_PAGE_RECHECK_DAYS') * DAY_MS : 0,
    });
  },
});
