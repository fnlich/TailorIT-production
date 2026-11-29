import { z } from 'zod';
import { BOARD_CONFIG_COMMON, defineBoard } from './define';
import type { BoardLinkParts, BoardUrl } from './types';
import { boardHostOf, boardUrlOf, configWords } from './url';

// v38 ATS-D: SAP SuccessFactors' classic career sites (@tailorit/shared/autofill parseAtsUrl's `successfactors`):
// https://career<n>.successfactors.com/career?career_ns=job_listing&company=<company>&career_job_req_id=<req id>. Career
// Site Builder sites (<company>.jobs.hr.cloud.sap and the employers' own domains) stay career sites.
//
// v391 NPLAT (SP v391 PLAN N-a as R0 overrides it; the owner, 2026-11-27: "api job description fetch, api job list fetch
// first, if can't, refer with robots.txt"): a source of the kind. One board is one company on one of SAP's data centres'
// hosts, `{ site: "<host>/<company>" }` (the host in lower case, the company id as written). Its job list is SAP's XML
// file of the company's posted requisitions (/career?company=<company>&career_ns=job_listing_summary&resultType=XML: the
// kind's one API endpoint, read without robots.txt), which gives each job's title, req id and text; its job pages, which
// robots.txt disallows, are NEVER read. A link (any form naming a company and a req id) is found in its company's list.
// Hosts: SAP's career hosts on successfactors.com, successfactors.eu and sapsf.com, one label each (never www, never a
// company's own domain).

/** SAP SuccessFactors' career hosts: career<n>.successfactors.com / .eu, and the data centres' hosts on sapsf.com. */
const SUCCESSFACTORS_HOSTS = String.raw`^(?!www\.)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:successfactors\.(?:com|eu)|sapsf\.com)$`;
const SUCCESSFACTORS_HOST = new RegExp(SUCCESSFACTORS_HOSTS);
/** The company id and a requisition's number as the addresses write them. */
const COMPANY = /^[A-Za-z0-9_-]{1,60}$/;
const REQ_ID = /^\d{1,12}$/;
/** The paths of a company's career site that name it by ?company= (the job list and job pages, the site's home). */
const SITE_PATHS: ReadonlySet<string> = new Set(['/career', '/career/', '/portalcareer', '/portalcareer/']);

/** Whether a host (lower case, no trailing dot) is one of SAP SuccessFactors' career hosts. */
export const isSuccessFactorsHost = (host: string): boolean => SUCCESSFACTORS_HOST.test(host);

/** One company's career site: its host (lower case) and its company id (as written). */
export interface SuccessFactorsSite {
  host: string;
  company: string;
}

/** The company id an address's query names (?company=, else ?career_company=), as written; null for none. */
function companyOfQuery(url: BoardUrl): string | null {
  const company = url.searchParams.get('company') ?? url.searchParams.get('career_company') ?? '';
  return COMPANY.test(company) ? company : null;
}

/** The posting a career site's address names: its company (as written) and requisition; null for any other page. */
export function successFactorsPostingOf(url: BoardUrl): { company: string; id: string } | null {
  if (!SUCCESSFACTORS_HOST.test(boardHostOf(url)) || (url.pathname !== '/career' && url.pathname !== '/career/')) return null;
  const company = companyOfQuery(url);
  const id = url.searchParams.get('career_job_req_id') ?? '';
  return company && REQ_ID.test(id) ? { company, id } : null;
}

/** A posting's clean link (the owner's v3.8 rule), its parameters in the stored form's order (by name). */
export const successFactorsJobUrl = (site: SuccessFactorsSite, id: string): string =>
  `https://${site.host}/career?career_job_req_id=${id}&career_ns=job_listing&company=${encodeURIComponent(site.company)}`;

/** The career site an address on a SAP career host names by ?company= (a job's page, the job list, the home), or null. */
function siteOfUrl(url: BoardUrl): SuccessFactorsSite | null {
  const host = boardHostOf(url);
  if (!SUCCESSFACTORS_HOST.test(host) || !SITE_PATHS.has(url.pathname)) return null;
  const company = companyOfQuery(url);
  return company ? { host, company } : null;
}

/**
 * The career site a board's name ("<host>/<company>") or any address of it naming the company (a job's page, the job
 * list, the site's home) names; null for none (another host, no company).
 */
export function successFactorsSiteOf(input: string): SuccessFactorsSite | null {
  const text = input.trim();
  if (!text) return null;
  const bare = /^([a-z0-9.-]+)\/([A-Za-z0-9_-]{1,60})$/i.exec(text);
  if (bare) {
    const host = bare[1]!.toLowerCase().replace(/\.+$/, '');
    return SUCCESSFACTORS_HOST.test(host) ? { host, company: bare[2]! } : null;
  }
  const url = boardUrlOf(text);
  return url ? siteOfUrl(url) : null;
}

/** A career site's board name, "<host>/<company>"; '' when the input names none. */
export function successFactorsBoardOf(input: string): string {
  const site = successFactorsSiteOf(input);
  return site ? `${site.host}/${site.company}` : '';
}

/** The career site a source's config names ({ site: "<host>/<company>" }), or null. */
export function successFactorsSiteOfConfig(config: Record<string, unknown>): SuccessFactorsSite | null {
  return typeof config.site === 'string' ? successFactorsSiteOf(config.site) : null;
}

/**
 * The company id a typed id ("AcmeRobotics") or any address naming it (?company=) names; '' for none. v3.8's reader
 * (a board of the kind is "<host>/<company>" since v3.9.1: successFactorsBoardOf).
 */
export function successFactorsCompany(input: string): string {
  const text = input.trim();
  if (COMPANY.test(text)) return text;
  return successFactorsSiteOf(text)?.company ?? '';
}

/**
 * A link's posting on any SAP career host (parseAtsUrl reads career<n>.successfactors.com/.eu alone; the data centres'
 * other hosts are read here), its board the company id, as parseAtsUrl names it.
 */
function successFactorsLink(url: BoardUrl): BoardLinkParts | null {
  const posting = successFactorsPostingOf(url);
  return posting ? { board: posting.company, externalId: posting.id, canonical: [successFactorsJobUrl({ host: boardHostOf(url), company: posting.company }, posting.id)] } : null;
}

export const SUCCESSFACTORS_BOARD = defineBoard({
  kind: 'successfactors',
  label: 'SAP SuccessFactors',
  row: { access: 'public_api', runs: true, precedence: 4, rawKeepDays: 30 }, // v391 NPLAT: runs (migration 0082)
  platform: 'successfactors',
  hosts: SUCCESSFACTORS_HOSTS,
  domains: ['successfactors.com', 'successfactors.eu', 'sapsf.com'],
  atsKind: 'successfactors',
  configKey: 'site', // v391 NPLAT: "<host>/<company>" (no source of the kind was ever made: it was never read)
  boardWords: 'SuccessFactors career site',
  configSchema: z.strictObject({ site: z.string().min(1), ...BOARD_CONFIG_COMMON }),
  // The company id keeps its case ("AcmeRobotics"), as its addresses write it.
  keepsCase: true,
  boardOf: successFactorsBoardOf,
  configOfBoard: (board) => ({ site: successFactorsBoardOf(board) || board }),
  hostOf: (config) => successFactorsSiteOfConfig(config)?.host ?? null,
  boardOfUrl: (url) => {
    const site = siteOfUrl(url);
    return site ? `${site.host}/${site.company}` : null;
  },
  parseLink: successFactorsLink,
  // REQUEST.md #18: keep career_ns=job_listing, company and career_job_req_id, drop the rest; written in the stored form's
  // order (every stored link sorts its parameters by name), which is parseAtsUrl's canonical address too.
  cleanLink: (url) => successFactorsLink(url)?.canonical[0] ?? null,
  lane: {
    key: 'successfactors.lane',
    label: 'SAP SuccessFactors (all sites)',
    name: 'SAP SuccessFactors',
  },
  addSource: {
    field: 'site',
    label: 'SuccessFactors career site',
    hint: "Any page of the company's career site whose address names it (?company=).",
    placeholder: 'https://career4.successfactors.com/career?company=AcmeRobotics',
    help: "Reads the company's job list (one file with every job's text) on its schedule, once BOT_USER_AGENT is set. Job pages are never read.",
    invalid: 'Enter an address on career<n>.successfactors.com (or .eu, or sapsf.com) with ?company= in it.',
    required: "Enter the career site's address.",
    refusal: "Enter a page of the company's SuccessFactors career site: an address on career<n>.successfactors.com with ?company= in it.",
    refusalField: 'Enter an address that names the company (?company=).',
    what: 'SuccessFactors career site',
    inputMode: 'url',
    companyHint: "SuccessFactors' job list doesn't name the company: type it so its jobs show the right name.",
    companyRequired: "Type the company's name: SuccessFactors' job list doesn't name it.",
  },
  detail: (config) => {
    const site = successFactorsSiteOfConfig(config);
    return site ? `Company ${site.company} on ${site.host}` : configWords(config, 'site') || null;
  },
  // v391 NPLAT (SP v391 PLAN R0, N-a): the company's XML job list, /career with resultType=XML (the job pages share the
  // path and keep obeying robots.txt, which disallows them: TailorIT never reads them).
  // v391 FIX-S (SP v391 FIXES-391 D6; REVIEW391-beh L1): and career_ns=job_listing_summary, both required: a job page's
  // form (career_ns=job_listing&career_job_req_id=...) that carries resultType=XML still asks robots.txt.
  apiEndpoints: [{ path: String.raw`^/career$`, query: ['resultType=XML', 'career_ns=job_listing_summary'] }],
  readsApiOnly: true, // v391 NPLAT: its runs and its postings' reads ask the XML list alone
  examples: [
    {
      link: 'https://career4.successfactors.com/career?career_ns=job_listing&company=AcmeRobotics&career_job_req_id=4821&_s.crb=a1B2c3D4e5&utm_source=LinkedIn',
      clean: 'https://career4.successfactors.com/career?career_job_req_id=4821&career_ns=job_listing&company=AcmeRobotics',
      board: 'AcmeRobotics',
      externalId: '4821',
      found: 'career4.successfactors.com/AcmeRobotics',
    },
    {
      // v391 NPLAT: a data centre's host on sapsf.com (parseAtsUrl reads career<n>.successfactors.com alone).
      link: 'https://career12.sapsf.com/career?company=acmeroboticsP&career_job_req_id=10442&career_ns=job_listing&lang=en_US&site=VjItSzBy',
      clean: 'https://career12.sapsf.com/career?career_job_req_id=10442&career_ns=job_listing&company=acmeroboticsP',
      board: 'acmeroboticsP',
      externalId: '10442',
      found: 'career12.sapsf.com/acmeroboticsP',
    },
  ],
});
