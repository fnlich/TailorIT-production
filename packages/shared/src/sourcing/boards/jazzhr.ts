import { z } from 'zod';
import { BOARD_CONFIG_COMMON, defineBoard } from './define';
import type { BoardUrl } from './types';
import { boardHostOf, boardSegmentsOf, configWords, DNS_LABEL, hostOfTyped, tenantLabelOf, tenantLabelOfHost } from './url';

// v39 ATS (SP v39 PLAN "P", EVIDENCE.md C5, C5b): a company's JazzHR board, <company>.applytojob.com (server-rendered,
// keyless; robots.txt allows /apply). A posting's link is /apply/<code>/<Slug> (the code ten letters and digits, as
// written; the slug words): its clean link is that page without the query (the page's own <link rel="canonical">), which
// the extension's parseAtsUrl reads too. The company's list is /apply (a table in the older template, a list in the
// newer). A gone posting answers HTTP 410. The API's adapters/jazzhr.ts reads them.

/** JazzHR's own host labels, never a company's (beside the boards' SERVICE_LABELS). */
const JAZZHR_OWN_LABELS: ReadonlySet<string> = new Set(['www', 'app', 'api', 'help', 'support', 'static', 'cdn', 'assets']);
/** A posting's code (parseAtsUrl's JAZZHR_CODE) and its slug (free words, as written). */
const JOB_CODE = /^[A-Za-z0-9]{10}$/;
const SLUG = /^[^/?#\s]{1,300}$/;

/** Every company's host, <company>.applytojob.com (one DNS label). */
const JAZZHR_HOSTS = String.raw`^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.applytojob\.com$`;

/** A company's name in an ApplyToJob host, or null for JazzHR's own hosts and any other host. */
function companyOfHost(host: string): string | null {
  const company = tenantLabelOfHost(host, '.applytojob.com');
  return company && DNS_LABEL.test(company) && !JAZZHR_OWN_LABELS.has(company) ? company : null;
}

/** The company a typed name ("acme") or an address on <company>.applytojob.com names, lower case; '' for none. */
export function jazzhrCompany(input: string): string {
  const company = tenantLabelOf(input, ['applytojob.com']);
  return company && !JAZZHR_OWN_LABELS.has(company) ? company : '';
}

/** Add source's check under the field: the company a typed name or address names, or null. */
export function jazzhrCompanyOfTyped(input: string): string | null {
  const host = hostOfTyped(input);
  const label = host.includes('.') ? (companyOfHost(host) ?? '') : host;
  return DNS_LABEL.test(label) && !JAZZHR_OWN_LABELS.has(label) ? label : null;
}

/**
 * The posting an address names (/apply/<code>/<slug> on a company's host): its company, code and slug (as the address
 * writes it, encoded: the clean link keeps the path as it is); else null.
 */
export function jazzhrPostingOf(url: BoardUrl): { company: string; code: string; slug: string } | null {
  const company = companyOfHost(boardHostOf(url));
  if (!company) return null;
  const [apply, code, slug, ...rest] = boardSegmentsOf(url);
  if (apply !== 'apply' || !code || !JOB_CODE.test(code) || !slug || !SLUG.test(slug) || rest.length > 0) return null;
  const written = url.pathname.split('/').filter(Boolean)[2] ?? '';
  return written ? { company, code, slug: written } : null;
}

/** A posting's clean link: its page, the slug as its address writes it. */
export const jazzhrJobUrl = (company: string, code: string, slug: string) => `https://${company}.applytojob.com/apply/${code}/${slug}`;

/** A company's list. */
export const jazzhrBoardUrl = (company: string) => `https://${company}.applytojob.com/apply`;

// v39 FIX-P (SP v39 FIXES-39 D5; REVIEW39-ux L4): shown as the owner names it, "ApplyToJob (JazzHR)" (its links are on
// <company>.applytojob.com): the kind (migration 0075 writes its row's label), the lane, Add source's words.
export const JAZZHR_BOARD = defineBoard({
  kind: 'jazzhr',
  label: 'ApplyToJob (JazzHR)',
  row: { access: 'structured_data', runs: true, precedence: 4, rawKeepDays: 30 },
  platform: 'jazzhr',
  hosts: JAZZHR_HOSTS,
  domains: ['applytojob.com'],
  atsKind: 'jazzhr',
  configKey: 'company',
  boardWords: 'ApplyToJob (JazzHR) company',
  configSchema: z.strictObject({ company: z.string().min(1), ...BOARD_CONFIG_COMMON }),
  boardOf: jazzhrCompany,
  configOfBoard: (board) => ({ company: board }),
  hostOf: (config) => {
    const company = jazzhrCompany(typeof config.company === 'string' ? config.company : '');
    return company ? `${company}.applytojob.com` : null;
  },
  // The company's own pages: its list (/apply) and a posting's page.
  boardOfUrl: (url, parts) => {
    const company = companyOfHost(boardHostOf(url));
    return company && (parts.length === 0 || parts[0]?.toLowerCase() === 'apply') ? company : null;
  },
  // SP v39 PLAN P: the page without its query (jr_id, source...), as its <link rel="canonical"> writes it.
  cleanLink: (url) => {
    const posting = jazzhrPostingOf(url);
    return posting ? jazzhrJobUrl(posting.company, posting.code, posting.slug) : null;
  },
  // SP v39 PLAN P (A4's rule): every company's board is on JazzHR's servers: one request at a time to all of them.
  lane: { key: 'jazzhr.lane', label: 'ApplyToJob (JazzHR, all companies)', name: 'ApplyToJob (JazzHR)' },
  addSource: {
    field: 'company',
    label: 'Company on ApplyToJob (JazzHR)',
    hint: "The name in <name>.applytojob.com, or its jobs page's address.",
    placeholder: 'https://acme.applytojob.com/apply',
    help: "Reads the company's job list and each job's page on its schedule, one request at a time, once BOT_USER_AGENT is set.",
    invalid: 'Enter the name in <name>.applytojob.com, or an address on it.',
    required: "Enter the company's ApplyToJob name or its jobs page's address.",
    refusal: "Enter the company's name on ApplyToJob, or an address on <company>.applytojob.com.",
    refusalField: 'Enter the name in <name>.applytojob.com, or its address.',
    what: 'ApplyToJob (JazzHR) company',
    boardOfInput: jazzhrCompanyOfTyped,
  },
  detail: (config) =>
    configWords(config, 'company') ? `Company ${configWords(config, 'company')} (${configWords(config, 'company')}.applytojob.com)` : null,
  examples: [
    {
      link: 'https://acme-robotics.applytojob.com/apply/Ab3De5Gh7K/Senior-Robotics-Engineer?jr_id=0a1b2c3d4e5f60718293a4b5',
      clean: 'https://acme-robotics.applytojob.com/apply/Ab3De5Gh7K/Senior-Robotics-Engineer',
      board: 'acme-robotics',
      externalId: 'Ab3De5Gh7K',
      found: 'acme-robotics',
    },
    {
      link: 'https://acme-robotics.applytojob.com/apply/Zx9Yw8Vu7T/Cloud-Engineer/?source=LILI',
      clean: 'https://acme-robotics.applytojob.com/apply/Zx9Yw8Vu7T/Cloud-Engineer',
      board: 'acme-robotics',
      externalId: 'Zx9Yw8Vu7T',
      found: 'acme-robotics',
    },
  ],
});
