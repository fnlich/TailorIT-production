import { z } from 'zod';
import { BOARD_CONFIG_COMMON, defineBoard } from './define';
import type { BoardUrl } from './types';
import { boardHostOf, boardSegmentsOf, configWords, DNS_LABEL, hostOfTyped, SERVICE_LABELS, tenantLabelOf, tenantLabelOfHost } from './url';

// v391 MORE-A (SP v391 PLAN M-e, M-g; EVIDENCE-3 §1): a company's HiBob careers site, <company>.careers.hibob.com (an
// Angular page: every path answers the same shell). Its job data is one keyless JSON list, GET /api/job-ad with the header
// `companyIdentifier: <company>` (the site's own subdomain, which the page itself sends with every call: a name, never a
// key), each job with its whole text; there is no read of one job. A posting's links are its overview /jobs/<uuid> and
// its Application tab /jobs/<uuid>/apply (the extension's parseAtsUrl form); both clean to
// https://<company>.careers.hibob.com/jobs/<uuid>, one link key. HiBob's own hosts (app.hibob.com, the employees' system;
// www, front., images., files.; the stage, sandbox and dev careers hosts) are none of its boards. The list names no
// employer: a source's Company name names its jobs (else a link's read asks for it). The API's adapters/hibob.ts reads it.

/** Every company's careers host, <company>.careers.hibob.com (one DNS label: never the stage, sandbox or dev hosts). */
export const HIBOB_HOSTS = String.raw`^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.careers\.hibob\.com$`;
const HIBOB_SUFFIX = '.careers.hibob.com';
/** A posting's id: a UUID (HiBob writes it in lower case). */
const POSTING_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A company's name in a HiBob careers host, or null for HiBob's own labels and any other host. */
function companyOfHost(host: string): string | null {
  const company = tenantLabelOfHost(host, HIBOB_SUFFIX);
  return company && DNS_LABEL.test(company) ? company : null;
}

/** The company a typed name ("acme-robotics") or an address on <company>.careers.hibob.com names, lower case; '' for none. */
export function hibobCompany(input: string): string {
  const company = tenantLabelOf(input, ['careers.hibob.com']);
  return company && !SERVICE_LABELS.has(company) ? company : '';
}

/** Add source's check under the field: the company a typed name or address names, or null. */
export function hibobCompanyOfTyped(input: string): string | null {
  const host = hostOfTyped(input);
  const label = host.includes('.') ? (companyOfHost(host) ?? '') : host;
  return DNS_LABEL.test(label) && !SERVICE_LABELS.has(label) ? label : null;
}

/** A posting's clean link (its overview page). */
export const hibobJobUrl = (company: string, id: string) => `https://${company}${HIBOB_SUFFIX}/jobs/${id.toLowerCase()}`;

/** The posting a HiBob address names (/jobs/<uuid> or /jobs/<uuid>/apply on a company's host): its company and id; else null. */
export function hibobPostingOf(url: BoardUrl): { company: string; id: string } | null {
  const company = companyOfHost(boardHostOf(url));
  if (!company) return null;
  const [jobs, id, apply, ...rest] = boardSegmentsOf(url);
  if (jobs !== 'jobs' || !id || !POSTING_ID.test(id) || rest.length > 0 || (apply !== undefined && apply !== 'apply')) return null;
  return { company, id: id.toLowerCase() };
}

export const HIBOB_BOARD = defineBoard({
  kind: 'hibob',
  label: 'HiBob',
  row: { access: 'public_api', runs: true, precedence: 4, rawKeepDays: 30 },
  platform: 'hibob',
  hosts: HIBOB_HOSTS,
  domains: ['hibob.com'],
  atsKind: 'hibob',
  configKey: 'company',
  boardWords: 'HiBob company',
  configSchema: z.strictObject({ company: z.string().min(1), ...BOARD_CONFIG_COMMON }),
  boardOf: hibobCompany,
  configOfBoard: (board) => ({ company: board }),
  hostOf: (config) => {
    const company = hibobCompany(typeof config.company === 'string' ? config.company : '');
    return company ? `${company}${HIBOB_SUFFIX}` : null;
  },
  // The company's careers pages: its list (/, /jobs) and a posting's overview and Application tab.
  boardOfUrl: (url, parts) => {
    const company = companyOfHost(boardHostOf(url));
    return company && (parts.length === 0 || parts[0] === 'jobs') ? company : null;
  },
  // parseAtsUrl reads the Application tab alone (/jobs/<uuid>/apply): the overview (/jobs/<uuid>) is read here, as one posting.
  parseLink: (url) => {
    const posting = hibobPostingOf(url);
    return posting ? { board: posting.company, externalId: posting.id, canonical: [hibobJobUrl(posting.company, posting.id)] } : null;
  },
  // Both forms clean to the overview (no /apply, no query).
  cleanLink: (url) => {
    const posting = hibobPostingOf(url);
    return posting ? hibobJobUrl(posting.company, posting.id) : null;
  },
  // Every company's site is on HiBob's servers: one request at a time to all of them.
  lane: { key: 'hibob.lane', label: 'HiBob (all companies)', name: 'HiBob' },
  // v391 ROBOTS' contract (SP v391 PLAN R0): the job list is HiBob's job data API, read without robots.txt; a run and a
  // link's read ask nothing else (readsApiOnly: its sources' robots.txt verdict is "Not applied (job platform API)").
  apiEndpoints: [{ path: String.raw`^/api/job-ad$` }],
  readsApiOnly: true,
  addSource: {
    field: 'company',
    label: 'Company on HiBob',
    hint: "The name in <name>.careers.hibob.com, or its careers page's address.",
    placeholder: 'https://acme.careers.hibob.com/jobs',
    help: "Reads the company's job list on its schedule, one request at a time, once BOT_USER_AGENT is set. HiBob doesn't name the company, so type it.",
    invalid: 'Enter the name in <name>.careers.hibob.com, or an address on it.',
    required: "Enter the company's HiBob name or its careers page's address.",
    refusal: "Enter the company's name on HiBob, or an address on <company>.careers.hibob.com.",
    refusalField: 'Enter the name in <name>.careers.hibob.com, or its address.',
    what: 'HiBob company',
    companyHint: "HiBob's careers site doesn't name the company: type it so its jobs show the right name.", // v391 FIX-U (ux-L5)
    companyRequired: "Type the company's name: HiBob's careers site doesn't name it.",
    boardOfInput: hibobCompanyOfTyped,
  },
  detail: (config) =>
    configWords(config, 'company') ? `Company ${configWords(config, 'company')} (${configWords(config, 'company')}${HIBOB_SUFFIX})` : null,
  examples: [
    {
      // The Application tab (parseAtsUrl's form).
      link: 'https://acme-robotics.careers.hibob.com/jobs/0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23/apply',
      clean: 'https://acme-robotics.careers.hibob.com/jobs/0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
      board: 'acme-robotics',
      externalId: '0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
      found: 'acme-robotics',
    },
    {
      // The overview with a board's tracking mark (the descriptor's own reading).
      link: 'https://acme-robotics.careers.hibob.com/jobs/1a2b3c4d-5e6f-4a70-8b91-a2b3c4d5e6f7?utm_source=LinkedIn',
      clean: 'https://acme-robotics.careers.hibob.com/jobs/1a2b3c4d-5e6f-4a70-8b91-a2b3c4d5e6f7',
      board: 'acme-robotics',
      externalId: '1a2b3c4d-5e6f-4a70-8b91-a2b3c4d5e6f7',
      found: 'acme-robotics',
    },
  ],
});
