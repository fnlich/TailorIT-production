import { z } from 'zod';
import { BOARD_CONFIG_COMMON, defineBoard } from './define';
import type { BoardUrl } from './types';
import { boardHostOf, boardSegmentsOf, configWords, DNS_LABEL, hostOfTyped, tenantLabelOf } from './url';

// v391 MORE-A (SP v391 PLAN M-e, M-g; EVIDENCE-3 §3): a company's Eightfold careers site, <company>.eightfold.ai (its
// robots.txt allows /careers and /api/pcsx). Its list is the site's own job search, GET /api/pcsx/search?domain=<the
// company's domain>&start=<offset> (JSON, 10 jobs a page, `count` the total; no text), the domain the site's pages name
// (their pcsx-data block and window._EF_GROUP_ID); a posting's text is its page, /careers/job/<pid> (server HTML with a
// complete schema.org JobPosting). A posting's links are that page and /careers?pid=<pid>, /careers/apply?pid=<pid>,
// /careers/apply/success?...&pid=<pid> (parseAtsUrl's forms); every one cleans to https://<company>.eightfold.ai/careers/
// job/<pid>, one link key. Eightfold's own hosts (app., www.: its recruiters' app and its site) and its employees' career
// hub (/careerhub/) are none of its boards. No page says a job closed (the older API answered 403, respected): a job
// closes only when two whole lists in a row no longer name it. The API's adapters/eightfold.ts reads it.

/** Every company's host, <company>.eightfold.ai: never Eightfold's own app. nor www. (as parseAtsUrl reads them). */
export const EIGHTFOLD_HOSTS = String.raw`^(?!(?:app|www)\.)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.eightfold\.ai$`;
const EIGHTFOLD_HOST = new RegExp(EIGHTFOLD_HOSTS);
/** Eightfold's own host labels, never a company's. */
const EIGHTFOLD_OWN_LABELS: ReadonlySet<string> = new Set(['app', 'www']);
/** A posting's id (pid): digits. */
export const EIGHTFOLD_POSTING_ID = /^\d{1,20}$/;
/** The pages that name their posting in one `pid` (the job list's details, the form, the page after applying). */
const PID_PAGES: ReadonlySet<string> = new Set(['/careers', '/careers/apply', '/careers/apply/success']);

/** A company's name in an Eightfold host, or null for Eightfold's own hosts and any other host. */
function companyOfHost(host: string): string | null {
  if (!EIGHTFOLD_HOST.test(host)) return null;
  const company = host.slice(0, -'.eightfold.ai'.length);
  return DNS_LABEL.test(company) && !EIGHTFOLD_OWN_LABELS.has(company) ? company : null;
}

/** The company a typed name ("acme-robotics") or an address on <company>.eightfold.ai names, lower case; '' for none. */
export function eightfoldCompany(input: string): string {
  const company = tenantLabelOf(input, ['eightfold.ai']);
  return company && !EIGHTFOLD_OWN_LABELS.has(company) ? company : '';
}

/** Add source's check under the field: the company a typed name or address names, or null. */
export function eightfoldCompanyOfTyped(input: string): string | null {
  const host = hostOfTyped(input);
  const label = host.includes('.') ? (companyOfHost(host) ?? '') : host;
  return DNS_LABEL.test(label) && !EIGHTFOLD_OWN_LABELS.has(label) ? label : null;
}

/** A posting's clean link: its own page. */
export const eightfoldJobUrl = (company: string, pid: string) => `https://${company}.eightfold.ai/careers/job/${pid}`;

/** The one value of a query parameter, or null when it is absent or given more than once. */
function onlyValue(url: BoardUrl, name: string): string | null {
  const values = [...url.searchParams].filter(([key]) => key === name).map(([, value]) => value);
  return values.length === 1 ? values[0]! : null;
}

/** The posting an Eightfold address names (its page, or a careers page's one `pid`): its company and pid; else null. */
export function eightfoldPostingOf(url: BoardUrl): { company: string; pid: string } | null {
  const company = companyOfHost(boardHostOf(url));
  if (!company) return null;
  const path = url.pathname.length > 1 && url.pathname.endsWith('/') ? url.pathname.slice(0, -1) : url.pathname;
  const parts = boardSegmentsOf(url);
  let pid: string | null = null;
  if (PID_PAGES.has(path)) pid = onlyValue(url, 'pid');
  else if (parts.length === 3 && parts[0] === 'careers' && parts[1] === 'job') pid = parts[2]!;
  return pid !== null && EIGHTFOLD_POSTING_ID.test(pid) ? { company, pid } : null;
}

export const EIGHTFOLD_BOARD = defineBoard({
  kind: 'eightfold',
  label: 'Eightfold',
  row: { access: 'public_api', runs: true, precedence: 4, rawKeepDays: 30 },
  platform: 'eightfold',
  hosts: EIGHTFOLD_HOSTS,
  domains: ['eightfold.ai'],
  atsKind: 'eightfold',
  configKey: 'tenant',
  boardWords: 'Eightfold careers site',
  configSchema: z.strictObject({ tenant: z.string().min(1), ...BOARD_CONFIG_COMMON }),
  boardOf: eightfoldCompany,
  configOfBoard: (board) => ({ tenant: board }),
  hostOf: (config) => {
    const company = eightfoldCompany(typeof config.tenant === 'string' ? config.tenant : '');
    return company ? `${company}.eightfold.ai` : null;
  },
  // The company's careers pages (/careers and under it); never its employees' career hub (/careerhub/).
  boardOfUrl: (url, parts) => {
    const company = companyOfHost(boardHostOf(url));
    return company && parts[0] === 'careers' ? company : null;
  },
  parseLink: (url) => {
    const posting = eightfoldPostingOf(url);
    return posting ? { board: posting.company, externalId: posting.pid, canonical: [eightfoldJobUrl(posting.company, posting.pid)] } : null;
  },
  // Every form cleans to the posting's own page (no pid=, domain=, sort_by=...).
  cleanLink: (url) => {
    const posting = eightfoldPostingOf(url);
    return posting ? eightfoldJobUrl(posting.company, posting.pid) : null;
  },
  // Every company's site is on Eightfold's servers: one request at a time to all of them.
  lane: { key: 'eightfold.lane', label: 'Eightfold (all companies)', name: 'Eightfold' },
  // v391 ROBOTS' contract (SP v391 PLAN R0): the job search is Eightfold's job data API (read without robots.txt); its
  // pages (a job's page, the careers page naming the company's domain) keep obeying robots.txt (it allows /careers).
  apiEndpoints: [{ path: String.raw`^/api/pcsx/search$` }],
  addSource: {
    field: 'tenant',
    label: 'Company on Eightfold',
    hint: "The name in <name>.eightfold.ai, or its careers page's address.",
    placeholder: 'https://acme.eightfold.ai/careers',
    help: "Reads the company's job search and each new job's page on its schedule, one request at a time, once BOT_USER_AGENT is set.",
    invalid: 'Enter the name in <name>.eightfold.ai, or an address on it.',
    required: "Enter the company's Eightfold name or its careers page's address.",
    refusal: "Enter the company's name on Eightfold, or an address on <company>.eightfold.ai.",
    refusalField: 'Enter the name in <name>.eightfold.ai, or its address.',
    what: 'Eightfold careers site',
    boardOfInput: eightfoldCompanyOfTyped,
  },
  detail: (config) => (configWords(config, 'tenant') ? `Careers site ${configWords(config, 'tenant')}.eightfold.ai` : null),
  examples: [
    {
      // The job list's details pane (parseAtsUrl's form), with its search's marks.
      link: 'https://acme-robotics.eightfold.ai/careers?pid=1000000000001&domain=acme-robotics.example&sort_by=relevance',
      clean: 'https://acme-robotics.eightfold.ai/careers/job/1000000000001',
      board: 'acme-robotics',
      externalId: '1000000000001',
      found: 'acme-robotics',
    },
    {
      // The page after applying.
      link: 'https://acme-robotics.eightfold.ai/careers/apply/success?domain=acme-robotics.example&pid=1000000000002',
      clean: 'https://acme-robotics.eightfold.ai/careers/job/1000000000002',
      board: 'acme-robotics',
      externalId: '1000000000002',
      found: 'acme-robotics',
    },
    {
      // The posting's own page.
      link: 'https://acme-robotics.eightfold.ai/careers/job/1000000000003',
      clean: 'https://acme-robotics.eightfold.ai/careers/job/1000000000003',
      board: 'acme-robotics',
      externalId: '1000000000003',
      found: 'acme-robotics',
    },
  ],
});
