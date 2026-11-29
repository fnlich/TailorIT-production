import { z } from 'zod';
import { BOARD_CONFIG_COMMON, defineBoard } from './define';
import type { BoardUrl } from './types';
import { boardHostOf, boardSegmentsOf, boardUrlOf, configWords, DNS_LABEL, hostOfTyped } from './url';

// v391 MORE-B (SP v391 PLAN M-e, M-g "MORE-B"; SP v391 EVIDENCE-3.md §8): a company's isolved Hire site (ApplicantPro's
// newer name), <company>.isolvedhire.com, or its older ApplicantPro host <company>.applicantpro.com, as a board kind. Its
// board page (/jobs/) names its site's number (domainId) and its list's display settings (getParams); its one JSON list,
// /core/jobs/<domainId>?getParams=<those settings>, names every open job without its text (no paging); each posting's
// page, /jobs/<id> (or /jobs/<id>.html), carries one JSON-LD JobPosting (its HTML text; dates written "2026-11-10
// 00:00:00", not ISO). A gone or unknown posting's page answers 404; an unknown company's pages redirect to notset.php.
// robots.txt allows the board and the postings (it disallows /admin/, /stats/ and the internal job pages). A site is its
// host as written (the two domains are kept apart: TailorIT never guesses one from the other). The API's
// adapters/isolvedhire.ts reads them.

/** A posting's id: isolved Hire's job number. */
const JOB_ID = /^\d{1,12}$/;
/** The platform's two domains (isolved Hire's, then ApplicantPro's older one). */
const DOMAINS = ['isolvedhire.com', 'applicantpro.com'] as const;
/** The platform's own host labels, never a company's (its site, its feeds, its app...). */
const OWN_LABELS: ReadonlySet<string> = new Set(['www', 'feeds', 'app', 'api', 'admin', 'help', 'support', 'static', 'cdn', 'assets', 'login']);

/** Every company's host on either domain (one DNS label), never the platform's own (www, feeds). */
const ISOLVEDHIRE_HOSTS = String.raw`^(?!(?:www|feeds)\.)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:isolvedhire|applicantpro)\.com$`;

/** A company's site (its host, lower case) on isolved Hire or ApplicantPro, or null for any other host. */
function siteOfHost(host: string): string | null {
  const name = host.trim().toLowerCase().replace(/\.+$/, '');
  for (const domain of DOMAINS) {
    if (!name.endsWith(`.${domain}`)) continue;
    const label = name.slice(0, -(domain.length + 1));
    return DNS_LABEL.test(label) && !OWN_LABELS.has(label) ? name : null;
  }
  return null;
}

/**
 * The site a typed name or address names: an address on <company>.isolvedhire.com or <company>.applicantpro.com (its
 * host, lower case), or a bare name (isolved Hire's domain); '' for none.
 */
export function isolvedHireSite(input: string): string {
  const text = input.trim().toLowerCase();
  if (!text) return '';
  if (DNS_LABEL.test(text)) return OWN_LABELS.has(text) ? '' : `${text}.isolvedhire.com`;
  const url = boardUrlOf(text);
  return url ? (siteOfHost(boardHostOf(url)) ?? '') : '';
}

/** Add source's check under the field: the site a typed name or address names, or null. */
export function isolvedHireSiteOfTyped(input: string): string | null {
  const host = hostOfTyped(input);
  if (!host) return null;
  return isolvedHireSite(host.includes('.') ? `https://${host}` : host) || null;
}

/** A posting's clean link: its page on its site (the list's jobUrl). */
export const isolvedHireJobUrl = (site: string, id: string) => `https://${site}/jobs/${id}`;
/** A site's board page (its list's settings). */
export const isolvedHireBoardUrl = (site: string) => `https://${site}/jobs/`;

/** The posting an address names (/jobs/<id> or /jobs/<id>.html on a company's site): its site and id; else null. */
export function isolvedHirePostingOf(url: BoardUrl): { site: string; id: string } | null {
  const site = siteOfHost(boardHostOf(url));
  if (!site) return null;
  const [jobs, page, ...rest] = boardSegmentsOf(url);
  const id = page?.replace(/\.html$/i, '');
  return jobs === 'jobs' && id !== undefined && JOB_ID.test(id) && rest.length === 0 ? { site, id } : null;
}

export const ISOLVEDHIRE_BOARD = defineBoard({
  kind: 'isolvedhire',
  label: 'isolved Hire (ApplicantPro)',
  row: { access: 'structured_data', runs: true, precedence: 4, rawKeepDays: 30 },
  platform: 'isolvedhire',
  hosts: ISOLVEDHIRE_HOSTS,
  domains: [...DOMAINS],
  configKey: 'site',
  boardWords: 'isolved Hire site',
  configSchema: z.strictObject({ site: z.string().min(1), ...BOARD_CONFIG_COMMON }),
  boardOf: isolvedHireSite,
  configOfBoard: (board) => ({ site: board }),
  hostOf: (config) => isolvedHireSite(typeof config.site === 'string' ? config.site : '') || null,
  // The site's own pages: its board (/jobs/) and a posting's page; never its admin or internal job pages.
  boardOfUrl: (url, parts) => {
    const site = siteOfHost(boardHostOf(url));
    return site && (parts.length === 0 || parts[0]?.toLowerCase() === 'jobs') ? site : null;
  },
  parseLink: (url) => {
    const posting = isolvedHirePostingOf(url);
    return posting ? { board: posting.site, externalId: posting.id, canonical: [isolvedHireJobUrl(posting.site, posting.id)] } : null;
  },
  // Both forms (/jobs/<id>, /jobs/<id>.html) clean to the list's jobUrl, the query dropped.
  cleanLink: (url) => {
    const posting = isolvedHirePostingOf(url);
    return posting ? isolvedHireJobUrl(posting.site, posting.id) : null;
  },
  // SP v391 PLAN M-e (A4's rule): every company's site is on the platform's servers: one request at a time to all of them.
  lane: { key: 'isolvedhire.lane', label: 'isolved Hire (all companies)', name: 'isolved Hire' },
  addSource: {
    field: 'site',
    label: 'isolved Hire site',
    hint: 'Its address, such as acme.isolvedhire.com (or an older acme.applicantpro.com).',
    placeholder: 'https://acme.isolvedhire.com/jobs/',
    help: "Reads the site's job list and each job's page on its schedule, one request at a time, once BOT_USER_AGENT is set.",
    invalid: 'Enter an address on <name>.isolvedhire.com or <name>.applicantpro.com.',
    required: "Enter the site's address (acme.isolvedhire.com).",
    refusal: "Enter the site's address, such as acme.isolvedhire.com or acme.applicantpro.com.",
    refusalField: 'Enter an address on <name>.isolvedhire.com or <name>.applicantpro.com.',
    what: 'isolved Hire site',
    inputMode: 'url',
    boardOfInput: isolvedHireSiteOfTyped,
  },
  detail: (config) => (configWords(config, 'site') ? `Site ${configWords(config, 'site')}` : null),
  // SP v391 PLAN R0: the site's job list (/core/jobs/<domainId>: JSON); its board page and job pages obey robots.txt.
  apiEndpoints: [{ path: String.raw`^/core/jobs/\d{1,12}$` }],
  examples: [
    {
      // A posting's page in its .html form, with a board's tracking mark.
      link: 'https://acme-robotics.isolvedhire.com/jobs/1000001.html?source=LinkedIn',
      clean: 'https://acme-robotics.isolvedhire.com/jobs/1000001',
      board: 'acme-robotics.isolvedhire.com',
      externalId: '1000001',
      found: 'acme-robotics.isolvedhire.com',
    },
    {
      // The older ApplicantPro host keeps its own site.
      link: 'https://northwind-schools.applicantpro.com/jobs/1000002?utm_source=indeed',
      clean: 'https://northwind-schools.applicantpro.com/jobs/1000002',
      board: 'northwind-schools.applicantpro.com',
      externalId: '1000002',
      found: 'northwind-schools.applicantpro.com',
    },
  ],
});
