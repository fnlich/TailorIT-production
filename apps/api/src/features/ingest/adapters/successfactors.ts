import { decodeHtmlEntities } from '@tailorit/shared';
import { successFactorsJobUrl, successFactorsSiteOfConfig, type SuccessFactorsSite } from '@tailorit/shared/sourcing';
import { constantsOf } from '../../../core/constants/index';
import { assertNewReadAllowed, type NewReadKind } from '../../../core/http/identity';
import type { IngestHttp } from '../http';
import { parseXml, xmlChildren, xmlText, type XmlElement } from '../sitemap';
import { IngestError, SourceNeedsSettingError, SourceNotFoundError, type FetchFailure, type RawPosting } from '../types';
import { str } from './common';
import { defineAdapter } from './define';

// v391 NPLAT (SP v391 PLAN N-a as R0 overrides it; SP v391 EVIDENCE-2.md §1): a company's SAP SuccessFactors career
// site, read through its one API: the company's XML job list,
//   GET https://{host}/career?company={company}&career_ns=job_listing_summary&resultType=XML
// (served as application/octet-stream, an attachment: `<Job-Listing>` then one `<Job>` per posted requisition, each with
// `<JobTitle>` (CDATA, HTML entities inside), `<Job-Description>` (CDATA HTML), `<ReqId>` and `<filterN>` label/value
// pairs; no paging, no count, no date, no link; up to a few megabytes: read to at most SUCCESSFACTORS_LIST_MAX_BYTES).
// The list's text holds the company's unresolved template tokens (`[[cust_payrangemin]]`, `[[Cust_Worklocation]]`):
// they are dropped. The job pages (/career?career_ns=job_listing&...) are robots-disallowed and NEVER read: the list is
// the only source of a job's text, and a link is found in it by its req id (boards/successfactors.ts). An unknown company
// answers 200 with an HTML error page (no `<Job-Listing>`): no such site (SourceNotFoundError for a run). Nothing closes
// but by absence: a list read whole that no longer names a job, twice (store.ts markMissing).
// Neither the list nor any page names the employer: a source's companyName names it, else a "Company" filter's one value
// across the list, else a run is refused in words (a link's read asks the person: never the company id).
// A source: config `{ site: "<host>/<company>", companyName? }`. A new kind of read: the identity guard first ('feed_read').

const NEW_READ: NewReadKind = 'feed_read';

/** v391 NPLAT (SP v391 PLAN N-a): the most of the XML list read (a large company's runs to about 5 MB): 8 MB. */
export const SUCCESSFACTORS_LIST_MAX_BYTES = 8 * 1024 * 1024;

/** The sentence SAP's error page says for a company it does not know (EVIDENCE-2 §1: 200 text/html). */
const UNKNOWN_COMPANY = /An error occurred while processing your request/i;
/** A template token SAP left unresolved in the list's text: `[[cust_payrangemin]]`, `[[Cust_Worklocation]]`, `[[id]]`. */
const TEMPLATE_TOKEN = /\[\[\s*[A-Za-z][A-Za-z0-9_.-]{0,80}\s*\]\]/g;
const REQ_ID = /^\d{1,12}$/;

/** The company's XML job list (the kind's API endpoint: /career with resultType=XML). */
export function successFactorsListUrl(site: SuccessFactorsSite): string {
  return `https://${site.host}/career?company=${encodeURIComponent(site.company)}&career_ns=job_listing_summary&resultType=XML`;
}

/** A source's career site, or the plain refusal for a config that names none. */
export function successFactorsSiteOfSource(config: Record<string, unknown>): SuccessFactorsSite {
  const site = successFactorsSiteOfConfig(config);
  if (!site) {
    throw new SourceNeedsSettingError(
      'This source names no SuccessFactors career site (its host and company, such as career4.successfactors.com/AcmeRobotics). Edit the source and add them.',
    );
  }
  return site;
}

/** A run's refusal of a SuccessFactors company whose source names no company (the list names none). */
export const SUCCESSFACTORS_NEEDS_COMPANY =
  "This SuccessFactors career site's job list doesn't name the company, and its source names none. Edit the source and type its Company name.";

/** One job of the list: its req id, title and text (tokens dropped), and its place when the list names one. */
export interface SuccessFactorsJob {
  id: string;
  title: string;
  descriptionHtml: string | null;
  location: string | null;
}

/** The company's list as read: its jobs by req id, in the list's order; whether it is whole; the company it names. */
export type SuccessFactorsList =
  | { kind: 'list'; jobs: ReadonlyMap<string, SuccessFactorsJob>; whole: boolean; company: string | null; failures: FetchFailure[] }
  /** SAP does not know the company (its error page, or a 404/410 of the list). */
  | { kind: 'gone' };

/** The value of the job's filter labelled `label` (any case), or null when it has none or it is empty. */
function filterValue(job: XmlElement, label: RegExp): string | null {
  for (const filter of job.children) {
    if (!/^filter\d{1,3}$/i.test(filter.name)) continue;
    if (label.test(xmlText(filter, 'label') ?? '')) return xmlText(filter, 'value');
  }
  return null;
}

// v391 FIX-U (SP v391 FIXES-391 D9, ux-L7; EVIDENCE-2 §1): a token's label stays when the token goes ("Work Location
// Type:" with nothing after it, "$ - $" for a pay range): a block (a paragraph, a list item, a heading) or a line (between
// <br>s) that held a token and is left with only a label ending in ":", or only currency signs and separators, is dropped
// whole. A block with words of its own keeps them (the tokens inside a sentence just go).
/** A block that holds no other block: innermost first (a list item's paragraph before the item). */
const TEXT_BLOCK = /<(p|li|h[1-6])\b[^>]*>((?:(?!<(?:p|li|h[1-6])\b)[\s\S])*?)<\/\1\s*>/gi;
/** Marks where a dropped block stood (its parent held a token too), until the text is done. */
const DROPPED = '\u2063';
/**
 * Currency signs and separators: what a pay range's tokens leave ("$ - $", "€ – €", "% or $", "$ to $"), a range's
 * connecting words ("to", "or", "and") counted as separators.
 */
const SIGNS = String.raw`\s\u00a0\ufffd${DROPPED}$\u20ac\u00a3\u00a5\u20b9\u00a2%.,;:/|~()+*\-\u2010-\u2015`;
const SIGNS_ONLY = String.raw`(?:[${SIGNS}]|\b(?:to|or|and)\b)*`;
const ONLY_SIGNS = new RegExp(`^${SIGNS_ONLY}$`, 'i');
/** A label ending in ":" (a few words, no sentence of its own), and nothing after it but signs. */
const ONLY_LABEL = new RegExp(`^[^.!?:<>${DROPPED}]{1,80}:${SIGNS_ONLY}$`, 'i');
const HELD_TOKEN = new RegExp(`${TEMPLATE_TOKEN.source}|${DROPPED}`);

/** A piece of the list's HTML as it reads: tags gone, entities decoded, spaces as one. */
function readText(html: string): string {
  return decodeHtmlEntities(html.replace(TEMPLATE_TOKEN, '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Whether a piece that held a token is only what the tokens left: a label ending in ":" or signs. */
function onlyLeftovers(html: string): boolean {
  if (!HELD_TOKEN.test(html)) return false;
  const text = readText(html);
  return ONLY_SIGNS.test(text) || ONLY_LABEL.test(text);
}

/** The lines (between <br>s) of a piece that held tokens, those left with only a label or signs dropped. */
function withoutLeftoverLines(html: string): string {
  const parts = html.split(/(<br\s*\/?>)/i);
  if (parts.length === 1) return html;
  const lines: string[] = [];
  for (let index = 0; index < parts.length; index += 2) if (!onlyLeftovers(parts[index]!)) lines.push(parts[index]!);
  return lines.join('<br>');
}

/** The list's HTML with the blocks and lines SAP's unresolved tokens left empty of words dropped (see above). */
export function withoutTokenLeftovers(html: string): string {
  let text = html;
  for (let pass = 0; pass < 4; pass += 1) {
    const next = text.replace(TEXT_BLOCK, (block, tag: string, inner: string) => {
      if (!HELD_TOKEN.test(inner)) return block;
      if (onlyLeftovers(inner)) return DROPPED;
      const kept = withoutLeftoverLines(inner);
      return kept === inner ? block : block.replace(inner, () => kept);
    });
    if (next === text) break;
    text = next;
  }
  // Lines outside any block (a description of <br>-separated lines).
  if (!/<(?:p|li|h[1-6])\b/i.test(text)) text = withoutLeftoverLines(text);
  return text.split(DROPPED).join('');
}
// end v391 FIX-U

/** The list's text of a job: HTML, SAP's unresolved template tokens dropped; null when nothing is left. */
export function successFactorsDescription(html: string | null): string | null {
  const text = withoutTokenLeftovers(html ?? '').replace(TEMPLATE_TOKEN, '').trim(); // v391 FIX-U: withoutTokenLeftovers
  return text.replace(/<[^>]*>|&nbsp;|\s/g, '') ? text : null;
}

/** One `<Job>` as a job of the list; null without a req id or a title. */
function jobOf(job: XmlElement): SuccessFactorsJob | null {
  const id = xmlText(job, 'ReqId');
  const title = decodeHtmlEntities(xmlText(job, 'JobTitle') ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!id || !REQ_ID.test(id) || !title) return null;
  const location = filterValue(job, /^location$/i);
  return { id, title: title.slice(0, 300), descriptionHtml: successFactorsDescription(xmlText(job, 'Job-Description')), location: location ? decodeHtmlEntities(location).slice(0, 200) : null };
}

/**
 * The company's XML list (see the top), at most `max` jobs (past it the list is not whole). Throws IngestError for an
 * answer that is neither the list nor SAP's unknown-company page (a redirect, a sign-in page, an empty answer: try
 * later, nothing closes), IngestHttpError (413) past SUCCESSFACTORS_LIST_MAX_BYTES.
 */
export async function readSuccessFactorsList(http: IngestHttp, site: SuccessFactorsSite, options: { max: number; signal?: AbortSignal }): Promise<SuccessFactorsList> {
  const answer = await http.getJson(successFactorsListUrl(site), {
    signal: options.signal,
    text: true,
    accept: 'application/xml, text/xml;q=0.9, */*;q=0.5',
    allow: [404, 410],
    maxBytes: SUCCESSFACTORS_LIST_MAX_BYTES,
    followRedirects: false,
    robotsWhat: 'this job list',
  });
  if (answer.status === 404 || answer.status === 410) return { kind: 'gone' };
  if (answer.status !== 200 || typeof answer.data !== 'string') {
    throw new IngestError(`SuccessFactors answered HTTP ${answer.status} instead of the job list of "${site.company}" on ${site.host}.`);
  }
  const text = answer.data;
  if (!/<Job-Listing[\s>/]/.test(text)) {
    if (UNKNOWN_COMPANY.test(text)) return { kind: 'gone' };
    throw new IngestError(`SuccessFactors answered without the job list of "${site.company}" on ${site.host}.`);
  }
  const root = parseXml(text);
  if (root?.name !== 'Job-Listing') throw new IngestError(`SuccessFactors answered without the job list of "${site.company}" on ${site.host}.`);
  const jobs = new Map<string, SuccessFactorsJob>();
  const failures: FetchFailure[] = [];
  const companies = new Set<string>();
  let cut = false;
  for (const element of xmlChildren(root, 'Job')) {
    const job = jobOf(element);
    if (!job) {
      failures.push({ sourceJobId: xmlText(element, 'ReqId') ?? undefined, message: 'A job of the list has no req id or title.' });
      continue;
    }
    const company = filterValue(element, /^company$/i);
    if (company) companies.add(decodeHtmlEntities(company).replace(/\s+/g, ' ').trim());
    if (jobs.has(job.id)) continue;
    if (jobs.size < options.max) jobs.set(job.id, job);
    else cut = true;
  }
  // Whole unless jobs past `max` were left out (a job with no req id or title is none TailorIT could keep).
  const whole = !cut;
  const named = [...companies].filter(Boolean);
  return { kind: 'list', jobs, whole, company: named.length === 1 ? named[0]!.slice(0, 200) : null, failures };
}

/** A job of the list as a RawPosting of `site`, named `companyName`. */
export function successFactorsPosting(job: SuccessFactorsJob, site: SuccessFactorsSite, companyName: string): RawPosting {
  return {
    sourceJobId: job.id,
    title: job.title,
    company: { name: companyName },
    descriptionHtml: job.descriptionHtml,
    url: successFactorsJobUrl(site, job.id),
    locations: job.location ? [job.location] : [],
  };
}

export const successFactorsAdapter = defineAdapter({
  kind: 'successfactors',
  label: 'SAP SuccessFactors career site',
  access: 'api',
  hosts: ['*.successfactors.com', '*.successfactors.eu', '*.sapsf.com'],
  // The XML list alone (an API request: no job page is ever read).
  robotsPaths(source) {
    try {
      const site = successFactorsSiteOfSource(source.config);
      return [`/career?company=${encodeURIComponent(site.company)}&career_ns=job_listing_summary&resultType=XML`];
    } catch {
      return [];
    }
  },
  async fetch(source, ctx) {
    assertNewReadAllowed(ctx.deps, NEW_READ);
    const site = successFactorsSiteOfSource(source.config);
    const list = await readSuccessFactorsList(ctx.http, site, { max: constantsOf(ctx.deps).get('SUCCESSFACTORS_LIST_MAX'), signal: ctx.signal });
    if (list.kind === 'gone') {
      throw new SourceNotFoundError(`SuccessFactors has no company "${site.company}" on ${site.host}. Check the career site's address.`);
    }
    // Never a name made up from the company id; a listing-only read (a discovery check, Test) stores nothing.
    const companyName = str(source.config.companyName) ?? list.company ?? (ctx.listingOnly ? '' : null);
    if (companyName === null) throw new SourceNeedsSettingError(SUCCESSFACTORS_NEEDS_COMPANY);
    const postings = [...list.jobs.values()].map((job) => successFactorsPosting(job, site, companyName));
    ctx.log(
      `SuccessFactors ${site.company} on ${site.host}: ${postings.length} jobs${list.whole ? '' : ' (the list was not read whole: nothing closes by its absence)'}.`,
    );
    return { postings, complete: list.whole, failures: list.failures };
  },
});
