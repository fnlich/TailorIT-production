import { z } from 'zod';
import { BOARD_CONFIG_COMMON, defineBoard } from './define';
import type { BoardUrl } from './types';
import { boardHostOf, boardSegmentsOf, configWords, DNS_LABEL, hostOfTyped, tenantLabelOf, tenantLabelOfHost } from './url';

// v391 MORE-B (SP v391 PLAN M-e, M-g "MORE-B"; SP v391 EVIDENCE-3.md §5): a company's Jibe site (iCIMS's candidate front),
// <company>.jibeapply.com, as its own board kind. Its job data is one keyless JSON API, /api/jobs?page=<n>&limit=<n>
// (1-based pages): every open job with its full text (description, responsibilities, qualifications), its place, its
// posted date, the employer's name (hiring_organization) and the iCIMS application it leads to (apply_url); robots.txt
// allows every page. A posting's link is /jobs/<id> (the iCIMS job number, `slug`/`req_id`); its clean link is that page
// without the query (?lang=en-us, a board's tracking). A gone or unknown posting's page answers 404; an unknown company
// has no host (DNS). The API's adapters/jibe.ts reads them.

/** A posting's id on Jibe: its iCIMS job number (`slug`, `req_id`). */
const JOB_ID = /^\d{1,15}$/;

/** Every company's host, <company>.jibeapply.com (one DNS label). */
const JIBE_HOSTS = String.raw`^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.jibeapply\.com$`;

/** The company of a Jibe host, or null for Jibe's own hosts (www, app, api...: SERVICE_LABELS) and any other host. */
function companyOfHost(host: string): string | null {
  const company = tenantLabelOfHost(host, '.jibeapply.com');
  return company && DNS_LABEL.test(company) ? company : null;
}

/** The company a typed name ("acme-health") or an address on <company>.jibeapply.com names, lower case; '' for none. */
export function jibeCompany(input: string): string {
  const company = tenantLabelOf(input, ['jibeapply.com']);
  return company && companyOfHost(`${company}.jibeapply.com`) ? company : '';
}

/** Add source's check under the field: the company a typed name or address names, or null. */
export function jibeCompanyOfTyped(input: string): string | null {
  const host = hostOfTyped(input);
  const label = host.includes('.') ? (companyOfHost(host) ?? '') : host;
  return DNS_LABEL.test(label) && companyOfHost(`${label}.jibeapply.com`) ? label : null;
}

/** A posting's clean link: its page on the company's Jibe site. */
export const jibeJobUrl = (company: string, id: string) => `https://${company}.jibeapply.com/jobs/${id}`;

/** The posting a Jibe address names (/jobs/<id> on a company's host): its company and id; null for any other page. */
export function jibePostingOf(url: BoardUrl): { company: string; id: string } | null {
  const company = companyOfHost(boardHostOf(url));
  if (!company) return null;
  const [jobs, id, ...rest] = boardSegmentsOf(url);
  return jobs === 'jobs' && id !== undefined && JOB_ID.test(id) && rest.length === 0 ? { company, id } : null;
}

export const JIBE_BOARD = defineBoard({
  kind: 'jibe',
  label: 'Jibe',
  row: { access: 'public_api', runs: true, precedence: 4, rawKeepDays: 30 },
  platform: 'jibe',
  hosts: JIBE_HOSTS,
  domains: ['jibeapply.com'],
  configKey: 'company',
  boardWords: 'Jibe company',
  configSchema: z.strictObject({ company: z.string().min(1), ...BOARD_CONFIG_COMMON }),
  boardOf: jibeCompany,
  configOfBoard: (board) => ({ company: board }),
  hostOf: (config) => {
    const company = jibeCompany(typeof config.company === 'string' ? config.company : '');
    return company ? `${company}.jibeapply.com` : null;
  },
  // The company's own pages: its job search (/, /jobs) and a posting's page.
  boardOfUrl: (url, parts) => {
    const company = companyOfHost(boardHostOf(url));
    return company && (parts.length === 0 || parts[0]?.toLowerCase() === 'jobs') ? company : null;
  },
  // The extension's parseAtsUrl does not read Jibe (its pages are read as their iCIMS postings there): read here.
  parseLink: (url) => {
    const posting = jibePostingOf(url);
    return posting ? { board: posting.company, externalId: posting.id, canonical: [jibeJobUrl(posting.company, posting.id)] } : null;
  },
  cleanLink: (url) => {
    const posting = jibePostingOf(url);
    return posting ? jibeJobUrl(posting.company, posting.id) : null;
  },
  // SP v391 PLAN M-e (v3.8's A4 rule): every company's site is on Jibe's servers: one request at a time to all of them.
  lane: { key: 'jibe.lane', label: 'Jibe (all companies)', name: 'Jibe' },
  addSource: {
    field: 'company',
    label: 'Company on Jibe',
    hint: "The name in <name>.jibeapply.com, or its jobs page's address.",
    placeholder: 'https://acme.jibeapply.com/jobs',
    help: "Reads the company's open jobs, each with its full text, from Jibe's job list on its schedule, one request at a time, once BOT_USER_AGENT is set.",
    invalid: 'Enter the name in <name>.jibeapply.com, or an address on it.',
    required: "Enter the company's Jibe name or its jobs page's address.",
    refusal: "Enter the company's name on Jibe, or an address on <company>.jibeapply.com.",
    refusalField: 'Enter the name in <name>.jibeapply.com, or its address.',
    what: 'Jibe company',
    boardOfInput: jibeCompanyOfTyped,
  },
  detail: (config) => (configWords(config, 'company') ? `Company ${configWords(config, 'company')} (${configWords(config, 'company')}.jibeapply.com)` : null),
  // SP v391 PLAN R0: a company's job list API (/api/jobs: JSON, its jobs' full text); its job pages obey robots.txt.
  apiEndpoints: [{ path: String.raw`^/api/jobs$` }],
  examples: [
    {
      // A posting's page as Jibe links it (its language mark dropped).
      link: 'https://acme-health.jibeapply.com/jobs/10001?lang=en-us',
      clean: 'https://acme-health.jibeapply.com/jobs/10001',
      board: 'acme-health',
      externalId: '10001',
      found: 'acme-health',
    },
    {
      // A board's tracking marks.
      link: 'https://acme-health.jibeapply.com/jobs/10002?utm_source=linkedin&jr_id=0a1b2c3d4e5f60718293a4b5',
      clean: 'https://acme-health.jibeapply.com/jobs/10002',
      board: 'acme-health',
      externalId: '10002',
      found: 'acme-health',
    },
  ],
});
