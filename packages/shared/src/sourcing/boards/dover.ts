import { z } from 'zod';
import { BOARD_CONFIG_COMMON, defineBoard } from './define';
import type { BoardLinkParts, BoardUrl } from './types';
import { boardHostOf, boardSegmentsOf, configWords, hostOfTyped } from './url';

// v39 ATS (SP v39 PLAN "P", EVIDENCE.md C1): Dover's job pages, https://jobs.dover.com/<company>/<job uuid> (parseAtsUrl
// does not know Dover, so the descriptor reads its links). The page is an empty JavaScript shell (an unknown uuid answers
// the same bytes); the job's data is on Dover's /api/, which robots.txt disallows on jobs.dover.com and app.dover.com. So
// TailorIT never reads Dover: a link is recognised and cleaned (the query dropped), and its verdict is can't read
// (`robots`), with no request (the API part). No company list is read.
// v39 FIX-P (SP v39 FIXES-39 D3; REVIEW39-beh L8, REVIEW39-ux L5): Dover serves the same job pages on app.dover.com and on
// a company's own careers host <sub>.dover.com (Dover's own rule, EVIDENCE C1: any one-label *.dover.com host but app,
// jobs, staging and www is a company's): those links are Dover's too, recognised and never read (nothing sent). A link
// keeps its own host (each is the page its adder opened).

/** Dover's job hosts: jobs.dover.com, app.dover.com and a company's <sub>.dover.com (never www or staging). */
const DOVER_HOSTS = String.raw`^(?!(?:staging|www)\.)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.dover\.com$`;
const DOVER_HOST_PATTERN = new RegExp(DOVER_HOSTS);
const DOVER_HOST = 'jobs.dover.com';
/** A company's careers slug as Dover writes it ("acme-robotics"), and a job's uuid (8-4-4-4-12 hexadecimal digits). */
const COMPANY = /^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/i;
const JOB_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** First path segments of jobs.dover.com that are no company (its app's own pages). */
const NOT_A_COMPANY: ReadonlySet<string> = new Set(['api', 'static', 'feed', 'admin', 'apply', 'jobs', 'job', 'oauth', 'hooks', 'utils', 'cal', 'mcp', 'lever', 'search']);

/** The posting a Dover address names: its company slug (lower case) and job uuid (lower case); null for any other page. */
export function doverPostingOf(url: BoardUrl): { company: string; id: string } | null {
  if (!DOVER_HOST_PATTERN.test(boardHostOf(url))) return null; // v39 FIX-P (D3): any of Dover's job hosts
  const [company, id, ...rest] = boardSegmentsOf(url);
  if (!company || !id || rest.length > 0 || !COMPANY.test(company) || NOT_A_COMPANY.has(company.toLowerCase()) || !JOB_UUID.test(id)) return null;
  return { company: company.toLowerCase(), id: id.toLowerCase() };
}

/** A posting's clean link: its page without the query (?src=...). v39 FIX-P (D3): on the link's own Dover host. */
export const doverJobUrl = (company: string, id: string, host: string = DOVER_HOST) => `https://${host}/${company}/${id}`;

/** The company a typed slug ("acme-robotics") or an address on jobs.dover.com names, lower case; '' for none. */
export function doverCompany(input: string): string {
  const text = input.trim();
  if (!text.includes('/') && !text.includes('.')) return COMPANY.test(text) && !NOT_A_COMPANY.has(text.toLowerCase()) ? text.toLowerCase() : '';
  if (!DOVER_HOST_PATTERN.test(hostOfTyped(text))) return ''; // v39 FIX-P (D3)
  const company = /^(?:[a-z][a-z0-9+.-]*:\/\/)?[^/]+\/([^/?#]+)/i.exec(text)?.[1] ?? '';
  return COMPANY.test(company) && !NOT_A_COMPANY.has(company.toLowerCase()) ? company.toLowerCase() : '';
}

function doverLink(url: BoardUrl): BoardLinkParts | null {
  const posting = doverPostingOf(url);
  return posting ? { board: posting.company, externalId: posting.id, canonical: [doverJobUrl(posting.company, posting.id, boardHostOf(url))] } : null;
}

export const DOVER_BOARD = defineBoard({
  kind: 'dover',
  label: 'Dover',
  row: { access: 'structured_data', runs: false, precedence: 4, rawKeepDays: 30 },
  platform: 'dover',
  hosts: DOVER_HOSTS,
  domains: ['dover.com'],
  configKey: 'company',
  boardWords: 'Dover company',
  configSchema: z.strictObject({ company: z.string().min(1), ...BOARD_CONFIG_COMMON }),
  boardOf: doverCompany,
  configOfBoard: (board) => ({ company: board }),
  hostOf: (config) => (typeof config.company === 'string' && doverCompany(config.company) ? DOVER_HOST : null),
  parseLink: doverLink,
  cleanLink: (url) => doverLink(url)?.canonical[0] ?? null,
  // One host for every company (none is read in v3.9).
  lane: { key: 'dover.lane', label: 'Dover (all companies)', name: 'Dover' },
  detail: (config) => (configWords(config, 'company') ? `Company ${configWords(config, 'company')} (jobs.dover.com/${configWords(config, 'company')})` : null),
  examples: [
    {
      link: 'https://jobs.dover.com/acme-robotics/0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23?src=app',
      clean: 'https://jobs.dover.com/acme-robotics/0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
      board: 'acme-robotics',
      externalId: '0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
      found: null,
    },
    // v39 FIX-P (D3): Dover's app host and a company's own careers host serve the same pages.
    {
      link: 'https://app.dover.com/acme-robotics/0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23?src=email',
      clean: 'https://app.dover.com/acme-robotics/0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
      board: 'acme-robotics',
      externalId: '0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
      found: null,
    },
    {
      link: 'https://acmerobotics.dover.com/acme-robotics/0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
      clean: 'https://acmerobotics.dover.com/acme-robotics/0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
      board: 'acme-robotics',
      externalId: '0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
      found: null,
    },
  ],
});
