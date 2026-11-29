import { z } from 'zod';
import { BOARD_CONFIG_COMMON, defineBoard } from './define';
import type { BoardLinkParts, BoardUrl } from './types';
import { boardHostOf, boardUrlOf, configWords } from './url';

// v39 ATS (SP v39 PLAN "P", EVIDENCE.md C6): UKG Ready (Kronos Workforce Ready) career pages,
// https://secure<n>.entertimeonline.com/ta/<Company>.careers?ShowJob=<id> (the company code as written: "AcmeCo21401",
// "acmerobotics").
//
// v391 NPLAT (SP v391 PLAN N-b, M-g; SP v391 EVIDENCE-2.md §3, EVIDENCE-3.md §4): a source of the kind, on both of UKG
// Ready's host families, secure<n>.entertimeonline.com and secure<n>.saashr.com (numeric company codes there:
// @tailorit/shared/autofill parseAtsUrl's `ukgready`). One board is one company on one host (the tenant lives on that
// cluster), `{ site: "<host>/<company>" }`. Its reads are the keyless JSON its own careers page asks for (the kind's API
// endpoints, read without robots.txt): the company's job list (/ta/rest/ui/recruitment/companies/%7C<company>/
// job-requisitions?offset=<page>&size=20...) and one job (…/job-requisitions/<id>?showMap=1&lang=en-US). The careers page
// itself (a page robots.txt disallows) is never read. A posting's clean link is its careers page with ShowJob alone (the
// host kept from the link; lang, ein_id, src and every tracking mark dropped). Only /ta/<company>.careers pages name a
// posting: every other /ta/ page of these hosts is the employees' own system.

/** UKG Ready's hosts: secure.entertimeonline.com, secure5.entertimeonline.com, secure7.saashr.com... */
const UKGREADY_HOSTS = String.raw`^secure\d{0,2}\.(?:entertimeonline|saashr)\.com$`;
const UKGREADY_HOST = new RegExp(UKGREADY_HOSTS);
/** The careers page, the company's code in its path (letters and digits, as written). */
const CAREERS_PATH = /^\/ta\/([A-Za-z0-9_-]{1,60})\.careers\/?$/;
/** A company's code as a board names it. */
const COMPANY = /^[A-Za-z0-9_-]{1,60}$/;
/** A posting's ShowJob: digits. */
const JOB_ID = /^\d{1,15}$/;

/** Whether a host (lower case, no trailing dot) is one of UKG Ready's. */
export const isUkgReadyHost = (host: string): boolean => UKGREADY_HOST.test(host);

/** One company's careers page: its host (lower case) and its company code (as written). */
export interface UkgReadySite {
  host: string;
  company: string;
}

/** The values of query parameter `name` (its exact name), as written. */
function valuesOf(url: BoardUrl, name: string): string[] {
  const values: string[] = [];
  for (const [key, value] of url.searchParams) if (key === name) values.push(value);
  return values;
}

/** The posting a UKG Ready address names: its host, company code and ShowJob; else null. */
export function ukgReadyPostingOf(url: BoardUrl): { host: string; company: string; id: string } | null {
  const host = boardHostOf(url);
  if (!UKGREADY_HOST.test(host)) return null;
  const company = CAREERS_PATH.exec(url.pathname)?.[1];
  const jobs = valuesOf(url, 'ShowJob');
  if (!company || jobs.length !== 1 || !JOB_ID.test(jobs[0]!)) return null;
  return { host, company, id: jobs[0]! };
}

/** A posting's clean link: its careers page with ShowJob alone, on the host its link named. */
export const ukgReadyJobUrl = (site: UkgReadySite, id: string): string => `https://${site.host}/ta/${site.company}.careers?ShowJob=${id}`;

/** The careers page an address names (/ta/<company>.careers on a UKG Ready host, with or without a job), or null. */
function siteOfUrl(url: BoardUrl): UkgReadySite | null {
  const host = boardHostOf(url);
  const company = UKGREADY_HOST.test(host) ? CAREERS_PATH.exec(url.pathname)?.[1] : undefined;
  return company ? { host, company } : null;
}

/** The careers page a board's name ("<host>/<company>") or an address of it names; null for none. */
export function ukgReadySiteOf(input: string): UkgReadySite | null {
  const text = input.trim();
  if (!text) return null;
  const bare = /^([a-z0-9.-]+)\/([A-Za-z0-9_-]{1,60})$/i.exec(text);
  if (bare) {
    const host = bare[1]!.toLowerCase().replace(/\.+$/, '');
    return UKGREADY_HOST.test(host) && COMPANY.test(bare[2]!) ? { host, company: bare[2]! } : null;
  }
  const url = boardUrlOf(text);
  return url ? siteOfUrl(url) : null;
}

/** A careers page's board name, "<host>/<company>"; '' when the input names none. */
export function ukgReadyBoardOf(input: string): string {
  const site = ukgReadySiteOf(input);
  return site ? `${site.host}/${site.company}` : '';
}

/** The careers page a source's config names ({ site: "<host>/<company>" }), or null. */
export function ukgReadySiteOfConfig(config: Record<string, unknown>): UkgReadySite | null {
  return typeof config.site === 'string' ? ukgReadySiteOf(config.site) : null;
}

/** The company code a typed code or an address names, as written; '' for none (v3.9's reader). */
export function ukgReadyCompany(input: string): string {
  const text = input.trim();
  if (COMPANY.test(text)) return text;
  return ukgReadySiteOf(text)?.company ?? '';
}

/** A link's posting (entertimeonline.com's, and saashr.com's that parseAtsUrl does not read), its board the company code. */
function ukgReadyLink(url: BoardUrl): BoardLinkParts | null {
  const posting = ukgReadyPostingOf(url);
  return posting ? { board: posting.company, externalId: posting.id, canonical: [ukgReadyJobUrl(posting, posting.id)] } : null;
}

// v39 FIX-P (SP v39 FIXES-39 D5) named the kind "UKG Ready (entertimeonline)" while saashr.com was no host of it; v391
// NPLAT: both host families are its, so it is "UKG Ready" again (migration 0082 writes the row).
export const UKGREADY_BOARD = defineBoard({
  kind: 'ukgready',
  label: 'UKG Ready',
  row: { access: 'structured_data', runs: true, precedence: 4, rawKeepDays: 30 }, // v391 NPLAT: runs (migration 0082)
  platform: 'ukgready',
  hosts: UKGREADY_HOSTS,
  domains: ['entertimeonline.com', 'saashr.com'],
  atsKind: 'ukgready', // v391 NPLAT: parseAtsUrl's saashr.com postings are this kind's
  configKey: 'site', // v391 NPLAT: "<host>/<company>" (no source of the kind was ever made: it was never read)
  boardWords: 'UKG Ready careers page',
  configSchema: z.strictObject({ site: z.string().min(1), ...BOARD_CONFIG_COMMON }),
  // The company code keeps its case ("AcmeCo21401"), as its addresses write it.
  keepsCase: true,
  boardOf: ukgReadyBoardOf,
  configOfBoard: (board) => ({ site: ukgReadyBoardOf(board) || board }),
  hostOf: (config) => ukgReadySiteOfConfig(config)?.host ?? null,
  boardOfUrl: (url) => {
    const site = siteOfUrl(url);
    return site ? `${site.host}/${site.company}` : null;
  },
  parseLink: ukgReadyLink,
  cleanLink: (url) => ukgReadyLink(url)?.canonical[0] ?? null,
  // UKG Ready's numbered hosts are one platform: one request at a time to all of it.
  lane: { key: 'ukgready.lane', label: 'UKG Ready (all companies)', name: 'UKG Ready' },
  addSource: {
    field: 'site',
    label: 'UKG Ready careers page',
    hint: "The careers page's address, /ta/<company>.careers on secure<n>.entertimeonline.com or secure<n>.saashr.com.",
    placeholder: 'https://secure5.entertimeonline.com/ta/AcmeCo21401.careers',
    help: "Reads the company's job list and each job's details on its schedule, one request at a time, once BOT_USER_AGENT is set.",
    invalid: 'Enter an address on secure<n>.entertimeonline.com or secure<n>.saashr.com with /ta/<company>.careers in it.',
    required: "Enter the careers page's address.",
    refusal: "Enter the company's UKG Ready careers page: an address on secure<n>.entertimeonline.com or secure<n>.saashr.com with /ta/<company>.careers in it.",
    refusalField: 'Enter an address that names the company (/ta/<company>.careers).',
    what: 'UKG Ready careers page',
    inputMode: 'url',
    companyHint: "UKG Ready's job data doesn't name the company: type it so its jobs show the right name.",
    companyRequired: "Type the company's name: UKG Ready's job data doesn't name it.",
  },
  detail: (config) => {
    const site = ukgReadySiteOfConfig(config);
    return site ? `Company ${site.company} on ${site.host}` : configWords(config, 'site') || null;
  },
  // v391 NPLAT (SP v391 PLAN R0, N-b): the careers page's own JSON, a company's job list and one job.
  apiEndpoints: [{ path: String.raw`^/ta/rest/ui/recruitment/companies/%7[Cc][A-Za-z0-9_-]+/job-requisitions(?:/\d+)?$` }],
  readsApiOnly: true, // v391 NPLAT: its runs and its postings' reads ask these alone
  examples: [
    {
      link: 'https://secure5.entertimeonline.com/ta/AcmeCo21401.careers?ShowJob=512345678&lang=en-US&jr_id=0a1b2c3d4e5f60718293a4b5',
      clean: 'https://secure5.entertimeonline.com/ta/AcmeCo21401.careers?ShowJob=512345678',
      board: 'AcmeCo21401',
      externalId: '512345678',
      found: 'secure5.entertimeonline.com/AcmeCo21401',
    },
    {
      link: 'https://secure.entertimeonline.com/ta/acmerobotics.careers?ShowJob=901234567',
      clean: 'https://secure.entertimeonline.com/ta/acmerobotics.careers?ShowJob=901234567',
      board: 'acmerobotics',
      externalId: '901234567',
      found: 'secure.entertimeonline.com/acmerobotics',
    },
    {
      // v391 NPLAT (M-g): a saashr.com posting (parseAtsUrl's form: a numeric company), its employer's id dropped.
      link: 'https://secure7.saashr.com/ta/7300001.careers?lang=en-US&ein_id=111222333&ShowJob=987654321&src=board',
      clean: 'https://secure7.saashr.com/ta/7300001.careers?ShowJob=987654321',
      board: '7300001',
      externalId: '987654321',
      found: 'secure7.saashr.com/7300001',
    },
  ],
});
