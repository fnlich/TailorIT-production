import { z } from 'zod';
import { BOARD_CONFIG_COMMON, defineBoard } from './define';
import type { BoardUrl } from './types';
import { boardHostOf, boardSegmentsOf, configWords, DNS_LABEL, hostOfTyped, tenantLabelOf, tenantLabelOfHost } from './url';

// v39 ATS (SP v39 PLAN "P", EVIDENCE.md C2): a company's CareerPlug board, <company>.careerplug.com (server-rendered,
// keyless; robots.txt allows /jobs and /jobs/<id>). A posting's link is /jobs/<id> (which answers a redirect to its
// application page) or /jobs/<id>/apps/new (the application page itself, the extension's parseAtsUrl form: one page
// holding the posting's JSON-LD JobPosting and its form); both clean to https://<company>.careerplug.com/jobs/<id>, so
// both forms are one link key. The company's list is /jobs (one JSON-LD ItemList, no paging). The API's
// adapters/careerplug.ts reads them.

/** CareerPlug's own host labels (its app, its site...), never a company's (beside the boards' SERVICE_LABELS). */
const CAREERPLUG_OWN_LABELS: ReadonlySet<string> = new Set(['www', 'app', 'api', 'admin', 'help', 'support', 'blog', 'static', 'cdn', 'assets']);
/** A posting's id: CareerPlug's job number. */
const JOB_ID = /^\d{1,15}$/;

/** Every company's host, <company>.careerplug.com (one DNS label). */
const CAREERPLUG_HOSTS = String.raw`^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.careerplug\.com$`;

/** A company's name in a CareerPlug host, or null for CareerPlug's own hosts and any other host. */
function companyOfHost(host: string): string | null {
  const company = tenantLabelOfHost(host, '.careerplug.com');
  return company && DNS_LABEL.test(company) && !CAREERPLUG_OWN_LABELS.has(company) ? company : null;
}

/** The company a typed name ("acme-robotics") or an address on <company>.careerplug.com names, lower case; '' for none. */
export function careerplugCompany(input: string): string {
  const company = tenantLabelOf(input, ['careerplug.com']);
  return company && !CAREERPLUG_OWN_LABELS.has(company) ? company : '';
}

/** Add source's check under the field: the company a typed name or address names, or null. */
export function careerplugCompanyOfTyped(input: string): string | null {
  const host = hostOfTyped(input);
  const label = host.includes('.') ? (companyOfHost(host) ?? '') : host;
  return DNS_LABEL.test(label) && !CAREERPLUG_OWN_LABELS.has(label) ? label : null;
}

/** A posting's clean link (its job page; its application page is /apps/new under it). */
export const careerplugJobUrl = (company: string, id: string) => `https://${company}.careerplug.com/jobs/${id}`;

/**
 * The posting a CareerPlug address names (/jobs/<id> or /jobs/<id>/apps/new, on a company's host): its company and id;
 * null for any other page (the list, a closed posting's redirect to app.careerplug.com, CareerPlug's own hosts).
 */
export function careerplugPostingOf(url: BoardUrl): { company: string; id: string } | null {
  const company = companyOfHost(boardHostOf(url));
  if (!company) return null;
  const [jobs, id, apps, isNew, ...rest] = boardSegmentsOf(url);
  if (jobs !== 'jobs' || !id || !JOB_ID.test(id) || rest.length > 0) return null;
  if (apps === undefined && isNew === undefined) return { company, id };
  return apps === 'apps' && isNew === 'new' ? { company, id } : null;
}

export const CAREERPLUG_BOARD = defineBoard({
  kind: 'careerplug',
  label: 'CareerPlug',
  row: { access: 'structured_data', runs: true, precedence: 4, rawKeepDays: 30 },
  platform: 'careerplug',
  hosts: CAREERPLUG_HOSTS,
  domains: ['careerplug.com'],
  atsKind: 'careerplug',
  configKey: 'company',
  boardWords: 'CareerPlug company',
  configSchema: z.strictObject({ company: z.string().min(1), ...BOARD_CONFIG_COMMON }),
  boardOf: careerplugCompany,
  configOfBoard: (board) => ({ company: board }),
  hostOf: (config) => {
    const company = careerplugCompany(typeof config.company === 'string' ? config.company : '');
    return company ? `${company}.careerplug.com` : null;
  },
  // The company's own pages: its list (/jobs), a posting's page and its application page.
  boardOfUrl: (url, parts) => {
    const company = companyOfHost(boardHostOf(url));
    return company && (parts.length === 0 || parts[0]?.toLowerCase() === 'jobs') ? company : null;
  },
  // parseAtsUrl reads /jobs/<id>/apps/new alone: the job page's own address (/jobs/<id>) is read here, as one posting.
  parseLink: (url) => {
    const posting = careerplugPostingOf(url);
    return posting ? { board: posting.company, externalId: posting.id, canonical: [careerplugJobUrl(posting.company, posting.id)] } : null;
  },
  // SP v39 PLAN P: both forms clean to the job page (no /apps/new, no query: jr_id, loc...).
  cleanLink: (url) => {
    const posting = careerplugPostingOf(url);
    return posting ? careerplugJobUrl(posting.company, posting.id) : null;
  },
  // SP v39 PLAN P (A4's rule): every company's board is on CareerPlug's servers: one request at a time to all of them.
  lane: { key: 'careerplug.lane', label: 'CareerPlug (all companies)', name: 'CareerPlug' },
  addSource: {
    field: 'company',
    label: 'Company on CareerPlug',
    hint: "The name in <name>.careerplug.com, or its jobs page's address.",
    placeholder: 'https://acme.careerplug.com/jobs',
    help: "Reads the company's job list and each job's page on its schedule, one request at a time, once BOT_USER_AGENT is set.",
    invalid: 'Enter the name in <name>.careerplug.com, or an address on it.',
    required: "Enter the company's CareerPlug name or its jobs page's address.",
    refusal: "Enter the company's name on CareerPlug, or an address on <company>.careerplug.com.",
    refusalField: 'Enter the name in <name>.careerplug.com, or its address.',
    what: 'CareerPlug company',
    boardOfInput: careerplugCompanyOfTyped,
  },
  detail: (config) =>
    configWords(config, 'company') ? `Company ${configWords(config, 'company')} (${configWords(config, 'company')}.careerplug.com)` : null,
  examples: [
    {
      // The application page (parseAtsUrl's form).
      link: 'https://acme-robotics.careerplug.com/jobs/4821007/apps/new',
      clean: 'https://acme-robotics.careerplug.com/jobs/4821007',
      board: 'acme-robotics',
      externalId: '4821007',
      found: 'acme-robotics',
    },
    {
      // The job page with a board's tracking mark (the descriptor's own reading).
      link: 'https://acme-robotics.careerplug.com/jobs/4821008?jr_id=0a1b2c3d4e5f60718293a4b5&loc=es',
      clean: 'https://acme-robotics.careerplug.com/jobs/4821008',
      board: 'acme-robotics',
      externalId: '4821008',
      found: 'acme-robotics',
    },
  ],
});
