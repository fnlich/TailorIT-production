import { z } from 'zod';
import { BOARD_CONFIG_COMMON, defineBoard } from './define';
import type { BoardUrl } from './types';
import { boardHostOf, boardSegmentsOf, boardUrlOf, configWords } from './url';

// v391 MORE-B (SP v391 PLAN M-e, M-g "MORE-B"; SP v391 EVIDENCE-3.md §6): a company's Hireology careers site,
// careers.hireology.com/<company>, as a board kind. Server-rendered pages, keyless; robots.txt allows every page. A
// posting's page, /<company>/<id>/description, carries one JSON-LD JobPosting (its HTML text, its posted date, its pay
// and the employer's name); its clean link is that page without the query (ref=career_site, ref_m=api). A closed
// posting's page answers 410; an unknown one 404, as does an unknown company's page. The company's page,
// /<company>, shows its jobs as cards (and how many it has). No JSON API was looked for: every read is a page. The API's
// adapters/hireology.ts reads them.

/** Hireology's careers host (every company's site). */
export const HIREOLOGY_HOST = 'careers.hireology.com';
/** A posting's id: Hireology's job number. */
const JOB_ID = /^\d{1,12}$/;
/** A company's name in its address (as Hireology writes it, read in lower case). */
const COMPANY = /^[a-z0-9](?:[a-z0-9_-]{0,98}[a-z0-9])?$/;
/** First segments of the host that are no company (its API, Next.js's files, its sitemaps). */
const NOT_A_COMPANY: ReadonlySet<string> = new Set(['api', '_next', 'v2', 'static', 'assets', 'images', 'favicon.ico', 'robots.txt', 'sitemap.xml', 'sitemap_index.xml', 'search', 'jobs', 'login']);

/** The company a path's first segment names (lower case), or null. */
function companyOfSegment(segment: string | undefined): string | null {
  const company = segment?.toLowerCase();
  return company && COMPANY.test(company) && !NOT_A_COMPANY.has(company) && !company.includes('.') ? company : null;
}

/** The company a typed name ("acme-motors") or an address on careers.hireology.com names, lower case; '' for none. */
export function hireologyCompany(input: string): string {
  const text = input.trim();
  if (!text) return '';
  if (!text.includes('/') && !text.includes('.')) return companyOfSegment(text) ?? '';
  const url = boardUrlOf(text);
  if (!url || boardHostOf(url) !== HIREOLOGY_HOST) return '';
  return companyOfSegment(boardSegmentsOf(url)[0]) ?? '';
}

/** Add source's check under the field: the company a typed name or address names, or null. */
export const hireologyCompanyOfTyped = (input: string): string | null => hireologyCompany(input) || null;

/** A posting's clean link: its description page. */
export const hireologyJobUrl = (company: string, id: string) => `https://${HIREOLOGY_HOST}/${company}/${id}/description`;
/** A company's page (its jobs' cards). */
export const hireologyBoardUrl = (company: string) => `https://${HIREOLOGY_HOST}/${company}`;

/** The posting an address names (/<company>/<id>/description on careers.hireology.com): its company and id; else null. */
export function hireologyPostingOf(url: BoardUrl): { company: string; id: string } | null {
  if (boardHostOf(url) !== HIREOLOGY_HOST) return null;
  const [first, id, page, ...rest] = boardSegmentsOf(url);
  const company = companyOfSegment(first);
  return company && id !== undefined && JOB_ID.test(id) && page === 'description' && rest.length === 0 ? { company, id } : null;
}

export const HIREOLOGY_BOARD = defineBoard({
  kind: 'hireology',
  label: 'Hireology',
  row: { access: 'structured_data', runs: true, precedence: 4, rawKeepDays: 30 },
  platform: 'hireology',
  hosts: String.raw`^careers\.hireology\.com$`,
  domains: ['hireology.com'],
  configKey: 'company',
  boardWords: 'Hireology company',
  configSchema: z.strictObject({ company: z.string().min(1), ...BOARD_CONFIG_COMMON }),
  boardOf: hireologyCompany,
  configOfBoard: (board) => ({ company: board }),
  hostOf: (config) => (hireologyCompany(typeof config.company === 'string' ? config.company : '') ? HIREOLOGY_HOST : null),
  // The company's page and its postings' pages.
  boardOfUrl: (url, parts) => (boardHostOf(url) === HIREOLOGY_HOST ? companyOfSegment(parts[0]) : null),
  parseLink: (url) => {
    const posting = hireologyPostingOf(url);
    return posting ? { board: posting.company, externalId: posting.id, canonical: [hireologyJobUrl(posting.company, posting.id)] } : null;
  },
  cleanLink: (url) => {
    const posting = hireologyPostingOf(url);
    return posting ? hireologyJobUrl(posting.company, posting.id) : null;
  },
  // SP v391 PLAN M-e (v3.8's D4): one host for every company: one request at a time to it.
  lane: { key: 'hireology.lane', label: 'Hireology (all companies)', name: 'Hireology' },
  addSource: {
    field: 'company',
    label: 'Company on Hireology',
    hint: "The name in careers.hireology.com/<name>, or its jobs page's address.",
    placeholder: 'https://careers.hireology.com/acme',
    help: "Reads the company's jobs page and each job's page on its schedule, one request at a time, once BOT_USER_AGENT is set.",
    invalid: 'Enter the name in careers.hireology.com/<name>, or an address on it.',
    required: "Enter the company's Hireology name or its jobs page's address.",
    refusal: "Enter the company's name on Hireology, or its page's address (careers.hireology.com/<company>).",
    refusalField: 'Enter the name in careers.hireology.com/<name>, or its address.',
    what: 'Hireology company',
    boardOfInput: hireologyCompanyOfTyped,
  },
  detail: (config) => (configWords(config, 'company') ? `Company ${configWords(config, 'company')} (careers.hireology.com/${configWords(config, 'company')})` : null),
  examples: [
    {
      // A job card's link (its tracking marks dropped).
      link: 'https://careers.hireology.com/acme-motors/2900001/description?ref=career_site&ref_m=api',
      clean: 'https://careers.hireology.com/acme-motors/2900001/description',
      board: 'acme-motors',
      externalId: '2900001',
      found: 'acme-motors',
    },
    {
      link: 'https://careers.hireology.com/acme-motors/2900002/description?utm_source=indeed',
      clean: 'https://careers.hireology.com/acme-motors/2900002/description',
      board: 'acme-motors',
      externalId: '2900002',
      found: 'acme-motors',
    },
  ],
});
