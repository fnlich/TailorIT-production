import { DAY_MS, type JobVerifyReason } from '@tailorit/shared';
import { boardUrlOf, HIREOLOGY_HOST, hireologyBoardUrl, hireologyCompany, hireologyJobUrl, hireologyPostingOf } from '@tailorit/shared/sourcing';
import { constantsOf } from '../../../core/constants/index';
import { assertNewReadAllowed, type NewReadKind } from '../../../core/http/identity';
import type { CompanyFacts } from '../boards/types';
import { pageJobPosting } from '../career/jsonld';
import type { IngestHttp } from '../http';
import { storedSourceJobId } from '../normalize';
import { IngestError, SourceNeedsSettingError, SourceNotFoundError, type FetchFailure, type RawPosting } from '../types';
import { str } from './common';
import { defineAdapter } from './define';
import { runListedReads } from './listed-reads';
import { addressOn, anyTagsOf, canonicalLinkOf, inlineText, innerHtmlOf, metaContent, readPage, REDIRECT_STATUSES, titleOf } from './page-boards';

// v391 MORE-B (SP v391 PLAN M-e, M-g "MORE-B", R0; SP v391 EVIDENCE-3.md §6): a company's Hireology careers site as a
// source, careers.hireology.com/<company> (config `{ company, companyName? }`). Every read is a page (Hireology has no
// job API TailorIT reads): robots.txt is asked first (it allows every page).
//   - A posting's page, /<company>/<id>/description: one JSON-LD JobPosting (title, HTML description, datePosted (ISO),
//     employmentType, hiringOrganization {name, logo, sameAs: the company's website}, jobLocation, baseSalary); its
//     <title> "<title> | <place> | <company>". A closed posting answers 410 ("Job closed"); an unknown one 404, as an
//     unknown company's page does, so a link's 404 is closed only when the company's own page answers (one more request:
//     else "no such board"); a run's or a re-check's 404 is closed (its company's page answered).
//   - The company's page, /<company>: its jobs as cards (`<li data-qa-id="job-card">`: the title's link to the posting's
//     page, its place, its type), its <title> "Jobs for <company>", and how many jobs it has (`"totalCount":<n>,
//     "jobCount":<n>` in its page data). Whether a long list pages was never seen: the cards are taken as the whole list
//     only when the page says how many jobs there are and shows exactly that many (more than none); else nothing closes by
//     its absence.
// A run reads the company's page, then each job's page (adapters/listed-reads.ts), at most HIREOLOGY_READS_PER_RUN a
// run. The company's name: the source's Company name, else the page's (its employer, the cards page's title); else none
// (a link asks the person; a run is refused in words). A new kind of read: the identity guard first ('feed_read').

const NEW_READ: NewReadKind = 'feed_read';

/** A run refused for want of the company's name (SP v391 PLAN M-e: never its address's). */
export const HIREOLOGY_NEEDS_COMPANY =
  "Hireology's page doesn't name this company. Edit the source and type its Company name, then run it again.";

/** A posting's id. */
const JOB_ID = /^\d{1,12}$/;

/** The company a source's config names (lower case), or IngestError. */
export function hireologyCompanyOf(config: Record<string, unknown>): string {
  const company = hireologyCompany(str(config.company) ?? '');
  if (!company) throw new SourceNeedsSettingError('This source has no Hireology company (careers.hireology.com/<company>). Edit the source and add it.');
  return company;
}

/** A company's name from a page's <title>: "Jobs for <company>" (its page) or "<title> | <place> | <company>" (a job's). */
export function hireologyTitleCompany(html: string): string | null {
  const title = titleOf(html);
  if (!title) return null;
  const board = /^Jobs for (.+)$/.exec(title)?.[1]?.trim();
  if (board) return board;
  const parts = title.split(' | ');
  return parts.length >= 3 ? parts.at(-1)!.trim() || null : null;
}

/** The element `<tag ... data-qa-id="<id>">` inside `html`, and its text (one line), or null. */
function textByQa(html: string, id: string): string | null {
  const tag = anyTagsOf(html).find((each) => each.attributes['data-qa-id'] === id);
  const inner = tag ? innerHtmlOf(html, tag, tag.name) : null;
  const text = inner ? inlineText(inner) : '';
  return text || null;
}

/** A number the page's data states (`"totalCount":2`, written in a script's string as `\"totalCount\":2`), or null. */
function countOf(html: string, name: string): number | null {
  const match = new RegExp(`\\\\?"${name}\\\\?"\\s*:\\s*(\\d{1,7})\\b`).exec(html);
  return match ? Number(match[1]) : null;
}

/** A company's page: its jobs by id (in its order, no text), whether they are the whole list, its failures and name. */
export function hireologyListOf(html: string, company: string, companyName: string): { listed: Map<string, RawPosting>; whole: boolean; failures: FetchFailure[] } {
  const listed = new Map<string, RawPosting>();
  const failures: FetchFailure[] = [];
  const tags = anyTagsOf(html);
  for (const card of tags.filter((tag) => tag.name === 'li' && tag.attributes['data-qa-id'] === 'job-card')) {
    const inner = innerHtmlOf(html, card, 'li') ?? '';
    const anchor = anyTagsOf(inner).find((tag) => tag.name === 'a' && tag.attributes['data-qa-id'] === 'job-card-title');
    const address = addressOn(anchor?.attributes.href, hireologyBoardUrl(company), (host) => host === HIREOLOGY_HOST);
    const url = address ? boardUrlOf(address) : null;
    const posting = url ? hireologyPostingOf(url) : null;
    if (!anchor || !posting || posting.company !== company) continue;
    const title = inlineText(innerHtmlOf(inner, anchor, 'a') ?? '');
    if (!title) {
      failures.push({ sourceJobId: posting.id, message: `Job ${posting.id} has no title.` });
      continue;
    }
    const key = storedSourceJobId(posting.id);
    if (listed.has(key)) continue;
    const place = textByQa(inner, 'job-card-location');
    listed.set(key, {
      sourceJobId: posting.id,
      title,
      company: { name: companyName },
      url: hireologyJobUrl(company, posting.id),
      locations: place ? [place] : [],
      employmentText: textByQa(inner, 'job-card-type'),
    });
  }
  // The whole list only when the page says how many jobs there are and shows exactly that many (more than none).
  const total = countOf(html, 'totalCount');
  const shown = countOf(html, 'jobCount');
  const whole = total !== null && total > 0 && shown === total && listed.size === total && failures.length === 0;
  return { listed, whole, failures };
}

/** A company's page, read: its jobs, or `gone` (Hireology has no such company: a 404 or 410). */
export type HireologyList = { kind: 'listed'; listed: Map<string, RawPosting>; whole: boolean; failures: FetchFailure[]; name: string | null } | { kind: 'gone' };

/** Reads a company's page (never following a redirect). Throws IngestHttpError when Hireology fails. */
export async function readHireologyList(http: IngestHttp, company: string, companyName: string | null, signal?: AbortSignal): Promise<HireologyList> {
  const answer = await readPage(http, hireologyBoardUrl(company), { signal, allow: [404, 410], followRedirects: false });
  if (answer.status === 404 || answer.status === 410) return { kind: 'gone' };
  if (REDIRECT_STATUSES.includes(answer.status)) throw new IngestError("Hireology sent the company's page elsewhere: TailorIT tries again later.");
  const name = hireologyTitleCompany(answer.html);
  return { kind: 'listed', ...hireologyListOf(answer.html, company, companyName ?? name ?? ''), name };
}

/** What a posting's page says: its posting, and its company's facts. */
export interface HireologyPage {
  raw: RawPosting;
  company: CompanyFacts;
}

/** A posting's page (its JSON-LD JobPosting) as the posting `id` of `company`; null when it holds none. */
export function hireologyPageOf(html: string, company: string, id: string, companyName: string | null): HireologyPage | null {
  const page = hireologyJobUrl(company, id);
  const canonical = canonicalLinkOf(html);
  const named = canonical ? boardUrlOf(canonical) : null;
  const other = named ? hireologyPostingOf(named) : null;
  if (other && other.id !== id) throw new IngestError('Hireology answered with another posting.');
  const posting = pageJobPosting(html, page);
  if (!posting) return null;
  const employer = posting.hiringOrganization?.name ?? hireologyTitleCompany(html);
  const logo = posting.hiringOrganization?.logo ?? addressOn(metaContent(html, 'og:image'), page, (host) => host.includes('.'));
  return {
    raw: {
      sourceJobId: id,
      title: posting.title,
      company: { name: companyName ?? employer ?? '' },
      descriptionHtml: posting.descriptionHtml,
      url: page,
      locations: posting.remote && posting.locations.length === 0 ? ['Remote'] : posting.locations,
      employmentText: posting.employmentText,
      salary: posting.salary,
      postedAt: posting.datePosted,
    },
    company: { name: employer, logoUrl: logo, website: posting.hiringOrganization?.sameAs[0] ?? posting.hiringOrganization?.url ?? null },
  };
}

/** One posting's read: found, gone, or why it can't be read (Hireology has no such company: `noBoard`). */
export type HireologyRead = ({ found: true } & HireologyPage) | { found: false } | { found: false; unreadable: JobVerifyReason; noBoard?: true };

/**
 * One posting read from its page (a redirect is never followed): gone on a 410; on a 404 too, unless `confirmGone` (a
 * link's read) and the company's own page does not answer (no such company: can't read; a failure: try later). Throws
 * IngestHttpError when Hireology fails, RobotsRefusal when robots.txt refuses the read, and IngestError when the page
 * holds no posting (or another one) or sends the read elsewhere.
 */
export async function readHireologyPosting(
  http: IngestHttp,
  company: string,
  id: string,
  options: { companyName?: string | null; signal?: AbortSignal; confirmGone?: boolean } = {},
): Promise<HireologyRead> {
  if (!JOB_ID.test(id)) throw new IngestError('TailorIT does not know this Hireology posting.');
  const answer = await readPage(http, hireologyJobUrl(company, id), { signal: options.signal, allow: [404, 410], followRedirects: false });
  if (answer.status === 410) return { found: false };
  if (answer.status === 404) {
    if (!options.confirmGone) return { found: false };
    // A 404 also answers an unknown company: closed only when the company's own page answers.
    const board = await readPage(http, hireologyBoardUrl(company), { signal: options.signal, allow: [404, 410], followRedirects: false }).catch((error: unknown) => {
      if (options.signal?.aborted) throw error;
      return null; // the check failed: try later
    });
    if (!board || REDIRECT_STATUSES.includes(board.status)) return { found: false, unreadable: 'unavailable' };
    if (board.status === 404 || board.status === 410) return { found: false, unreadable: 'no_posting', noBoard: true };
    return { found: false };
  }
  if (REDIRECT_STATUSES.includes(answer.status)) throw new IngestError("Hireology sent the posting's page elsewhere.");
  const read = hireologyPageOf(answer.html, company, id, options.companyName ?? null);
  if (!read) throw new IngestError("The posting's page holds no JobPosting.");
  return { found: true, ...read };
}

/** The company facts applied to a run's posting (its logo and website ride to the company's record). */
function withFacts(raw: RawPosting, facts: CompanyFacts): RawPosting {
  return {
    ...raw,
    company: {
      ...raw.company,
      ...(facts.logoUrl && /^https:\/\//i.test(facts.logoUrl) ? { logoSourceUrl: facts.logoUrl } : {}),
      ...(facts.website && /^https:\/\//i.test(facts.website) && !raw.company.website ? { website: facts.website } : {}),
    },
  };
}

export const hireologyAdapter = defineAdapter({
  kind: 'hireology',
  label: 'Hireology company',
  access: 'page',
  hosts: [HIREOLOGY_HOST],
  // The company's page and a posting's page.
  robotsPaths(source) {
    try {
      const company = hireologyCompanyOf(source.config);
      return [`/${company}`, `/${company}/0/description`];
    } catch {
      return [];
    }
  },
  async fetch(source, ctx) {
    assertNewReadAllowed(ctx.deps, NEW_READ);
    const company = hireologyCompanyOf(source.config);
    const named = str(source.config.companyName);
    const list = await readHireologyList(ctx.http, company, named, ctx.signal);
    if (list.kind === 'gone') throw new SourceNotFoundError(`Hireology has no company "${company}" (careers.hireology.com/${company}). Check the company name.`);
    // SP v391 PLAN M-e: never the address's name. A listing-only read (Test, discovery's check) stores nothing.
    const companyName = named ?? list.name ?? (ctx.listingOnly ? '' : null);
    if (companyName === null) throw new SourceNeedsSettingError(HIREOLOGY_NEEDS_COMPANY);
    ctx.log(`Hireology ${company}: ${list.listed.size} jobs${list.whole ? '' : ' (not taken as the whole list: nothing closes by its absence)'}.`);
    const constants = constantsOf(ctx.deps);
    const runs = !ctx.listingOnly && source.id > 0;
    return runListedReads(source, ctx, {
      label: `Hireology ${company}`,
      host: HIREOLOGY_HOST,
      listed: list.listed,
      whole: list.whole,
      failures: list.failures,
      read: async (_id, item) => {
        const read = await readHireologyPosting(ctx.http, company, item.sourceJobId, { companyName, signal: ctx.signal });
        if (!read.found) {
          if ('unreadable' in read) throw new IngestError(`Hireology's job ${item.sourceJobId} could not be read now.`);
          return null;
        }
        const raw = withFacts(read.raw, read.company);
        return {
          ...raw,
          company: { ...raw.company, name: companyName },
          locations: raw.locations && raw.locations.length > 0 ? raw.locations : item.locations,
          employmentText: raw.employmentText ?? item.employmentText ?? null,
        };
      },
      budget: runs ? constants.get('HIREOLOGY_READS_PER_RUN') : 0,
      recheckMs: runs ? constants.get('BOARD_PAGE_RECHECK_DAYS') * DAY_MS : 0,
    });
  },
});
