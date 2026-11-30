import { z } from 'zod';
import { BOARD_CONFIG_COMMON, defineBoard } from './define';
import type { BoardLinkParts, BoardUrl } from './types';
import { boardHostOf, boardSegmentsOf, configWords, DNS_LABEL, tenantLabelOf, tenantLabelOfHost } from './url';

// v39 ATS (SP v39 PLAN "P", EVIDENCE.md C4): ClearCompany's career sites, https://<company>.clearcompany.com/careers/
// jobs/<uuid>[/apply[/<application uuid>]] (the extension's parseAtsUrl reads the /apply forms). robots.txt on a company's
// host disallows every path for every robot (`User-agent: *`, `Disallow: /`), so TailorIT never reads them: a link is
// recognised and cleaned (/apply, an application's own uuid and the query dropped: the posting's page), and its verdict is
// can't read (`robots`), with no request (the API part). No company list is read.
// v392 ROBOTS2 (SP v392 PLAN R-f): no platform's robots.txt is asked any more, but ClearCompany stays never read: each of
// its pages is one script shell and no job API is known (SP v391 EVIDENCE-2), so a link's verdict is `no_posting` (its
// badge "ClearCompany · Unsupported site"), still with no request.

/** A company's host (never ClearCompany's cc- file hosts: the extension's rule), one DNS label. */
const CLEARCOMPANY_HOSTS = String.raw`^(?!cc-)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.clearcompany\.com$`;
/** ClearCompany's own host labels, never a company's. */
const CLEARCOMPANY_OWN_LABELS: ReadonlySet<string> = new Set(['www', 'app', 'api', 'help', 'support', 'blog', 'static', 'cdn', 'assets', 'login']);
/** A posting's (or an application's) uuid, as written: 8-4-4-4-12 hexadecimal digits (not always a v4 uuid). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A company's name in a ClearCompany host, or null. */
function companyOfHost(host: string): string | null {
  if (host.startsWith('cc-')) return null;
  const company = tenantLabelOfHost(host, '.clearcompany.com');
  return company && DNS_LABEL.test(company) && !CLEARCOMPANY_OWN_LABELS.has(company) ? company : null;
}

/**
 * The posting a ClearCompany address names: /careers/jobs/<uuid>, its /apply step, and every page after it
 * (/apply/<application uuid>, the person's own, never kept): its company and the posting's uuid as written; else null.
 */
export function clearCompanyPostingOf(url: BoardUrl): { company: string; id: string } | null {
  const company = companyOfHost(boardHostOf(url));
  if (!company) return null;
  const [careers, jobs, id, apply, application, ...rest] = boardSegmentsOf(url);
  if (careers !== 'careers' || jobs !== 'jobs' || !id || !UUID.test(id) || rest.length > 0) return null;
  if (apply !== undefined && apply !== 'apply') return null;
  if (application !== undefined && !UUID.test(application)) return null;
  return { company, id };
}

/** A posting's clean link: its page (no /apply, no query). */
export const clearCompanyJobUrl = (company: string, id: string) => `https://${company}.clearcompany.com/careers/jobs/${id}`;

/** The company a typed name or an address on <company>.clearcompany.com names; '' for none. */
export function clearCompanyName(input: string): string {
  const company = tenantLabelOf(input, ['clearcompany.com']);
  return company && !company.startsWith('cc-') && !CLEARCOMPANY_OWN_LABELS.has(company) ? company : '';
}

function clearCompanyLink(url: BoardUrl): BoardLinkParts | null {
  const posting = clearCompanyPostingOf(url);
  return posting ? { board: posting.company, externalId: posting.id, canonical: [clearCompanyJobUrl(posting.company, posting.id)] } : null;
}

export const CLEARCOMPANY_BOARD = defineBoard({
  kind: 'clearcompany',
  label: 'ClearCompany',
  row: { access: 'structured_data', runs: false, precedence: 4, rawKeepDays: 30 },
  platform: 'clearcompany',
  hosts: CLEARCOMPANY_HOSTS,
  domains: ['clearcompany.com'],
  atsKind: 'clearcompany',
  configKey: 'company',
  boardWords: 'ClearCompany site',
  configSchema: z.strictObject({ company: z.string().min(1), ...BOARD_CONFIG_COMMON }),
  boardOf: clearCompanyName,
  configOfBoard: (board) => ({ company: board }),
  hostOf: (config) => {
    const company = clearCompanyName(typeof config.company === 'string' ? config.company : '');
    return company ? `${company}.clearcompany.com` : null;
  },
  // parseAtsUrl reads the /apply forms alone: the posting's own page (the clean link) is read here, as one posting.
  parseLink: clearCompanyLink,
  cleanLink: (url) => clearCompanyLink(url)?.canonical[0] ?? null,
  // Every company's site is on ClearCompany's servers (none is read in v3.9).
  lane: { key: 'clearcompany.lane', label: 'ClearCompany (all companies)', name: 'ClearCompany' },
  detail: (config) =>
    configWords(config, 'company') ? `Company ${configWords(config, 'company')} (${configWords(config, 'company')}.clearcompany.com)` : null,
  neverRead: 'no_posting', // v391 ROBOTS (R-g); v392 ROBOTS2 (SP v392 PLAN R-f): no job data TailorIT can read (was `robots`)
  examples: [
    {
      link: 'https://acmerobotics.clearcompany.com/careers/jobs/1a2b3c4d-5e6f-0a7b-8c9d-0e1f2a3b4c5d/apply?jr_id=0a1b2c3d4e5f60718293a4b5',
      clean: 'https://acmerobotics.clearcompany.com/careers/jobs/1a2b3c4d-5e6f-0a7b-8c9d-0e1f2a3b4c5d',
      board: 'acmerobotics',
      externalId: '1a2b3c4d-5e6f-0a7b-8c9d-0e1f2a3b4c5d',
      found: null,
    },
    {
      // A step after the account (its application's own uuid is the person's: dropped).
      link: 'https://acmerobotics.clearcompany.com/careers/jobs/1a2b3c4d-5e6f-0a7b-8c9d-0e1f2a3b4c5e/apply/9f8e7d6c-5b4a-4321-8fed-cba987654321',
      clean: 'https://acmerobotics.clearcompany.com/careers/jobs/1a2b3c4d-5e6f-0a7b-8c9d-0e1f2a3b4c5e',
      board: 'acmerobotics',
      externalId: '1a2b3c4d-5e6f-0a7b-8c9d-0e1f2a3b4c5e',
      found: null,
    },
  ],
});
