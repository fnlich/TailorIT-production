import { z } from 'zod';
import { BOARD_CONFIG_COMMON, defineBoard } from './define';
import type { BoardUrl } from './types';
import { boardHostOf, boardSegmentsOf, boardUrlOf, configWords } from './url';

// v39 WORK (SP v39 PLAN W1, W3; EVIDENCE §B): Workable's job search site, jobs.workable.com. A job's page is
// /view/<viewId>[/<slug>] (or /view/<uuid>, the same job by its UUID): its view id is the job's UUID in base58 (the Flickr
// alphabet, big-endian, 22 characters). A company's page there is /company/<companyViewId>[/jobs-at-<slug>] (the company's
// UUID in the same base58). The site never names the company's apply.workable.com account nor the job's shortcode: a
// company of the job search is its own source kind here (config {company: <companyViewId>}), its runs reading the
// company's page (the API's adapters/workableJobs.ts). A job link may become the company's Workable account's posting when
// TailorIT knows that account (its uid is the company's id: jobs/add/board-link.ts, ingest/boards/workable-jobs.ts).

/** Workable's job search host. */
export const WORKABLE_JOBS_HOST = 'jobs.workable.com';
const WORKABLE_JOBS_HOSTS = String.raw`^jobs\.workable\.com$`;

/** Base58 in the Flickr alphabet (no 0, O, I, l): Workable's view ids. */
const ALPHABET = '123456789abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
/** A view id: a UUID in base58, padded to 22 characters with the alphabet's first. */
const VIEW_ID = /^[1-9a-km-zA-HJ-NP-Z]{22}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The words of a page's address after its id (the title's, the company's "jobs-at-<slug>"). */
const SLUG = /^[^/?#\s]{1,300}$/;

/** A UUID's view id (base58, Flickr alphabet, big-endian, 22 characters), or null for anything that is no UUID. */
export function workableViewIdOfUuid(uuid: string): string | null {
  const text = uuid.trim();
  if (!UUID.test(text)) return null;
  const hex = text.replace(/-/g, '');
  let number: number[] = [];
  for (let i = 0; i < 32; i += 2) number.push(parseInt(hex.slice(i, i + 2), 16));
  let out = '';
  // Repeated division by 58 of the 16 bytes, most significant first.
  while (number.some((byte) => byte !== 0)) {
    let rest = 0;
    const next: number[] = [];
    for (const byte of number) {
      const value = rest * 256 + byte;
      const digit = Math.floor(value / 58);
      rest = value % 58;
      if (next.length > 0 || digit > 0) next.push(digit);
    }
    out = ALPHABET[rest] + out;
    number = next;
  }
  return out.padStart(22, ALPHABET[0]);
}

/** A view id as written (22 base58 characters), or a UUID's; null for anything else. */
export function workableViewId(text: string): string | null {
  const value = text.trim();
  if (VIEW_ID.test(value)) return value;
  return workableViewIdOfUuid(value);
}

/** A job's clean link on the job search: https://jobs.workable.com/view/<viewId>. */
export const workableJobsViewUrl = (viewId: string) => `https://${WORKABLE_JOBS_HOST}/view/${viewId}`;
/** A company's page on the job search (its first page of jobs). */
export const workableJobsCompanyUrl = (companyViewId: string) => `https://${WORKABLE_JOBS_HOST}/company/${companyViewId}`;

/** The job a link names: /view/<viewId>[/<slug>] or /view/<uuid>[/<slug>] on jobs.workable.com (its view id), or null. */
export function workableJobsViewOf(url: BoardUrl): string | null {
  if (boardHostOf(url) !== WORKABLE_JOBS_HOST) return null;
  const [view, id, slug, ...rest] = boardSegmentsOf(url);
  if (view !== 'view' || !id || rest.length > 0 || (slug !== undefined && !SLUG.test(slug))) return null;
  return workableViewId(id);
}

/** The company a page of the job search names (/company/<id>[/<slug>], /companies/<id>[.md]); null for none. */
function companyOfParts(parts: readonly string[]): string | null {
  const [page, id] = parts;
  if (!id || (page !== 'company' && page !== 'companies')) return null;
  return workableViewId(page === 'companies' ? id.replace(/\.md$/, '') : id);
}

/**
 * The company a typed id or an address on the job search names (its view id, as written: ids keep their case); '' for
 * none (a job's link names no company: its page does).
 */
export function workableJobsCompanyOf(input: string): string {
  const text = input.trim();
  if (!text) return '';
  if (!text.includes('/') && !text.includes('.')) return workableViewId(text) ?? '';
  const url = boardUrlOf(text);
  if (!url || boardHostOf(url) !== WORKABLE_JOBS_HOST) return '';
  return companyOfParts(boardSegmentsOf(url)) ?? '';
}

export const WORKABLE_JOBS_BOARD = defineBoard({
  kind: 'workable_jobs',
  label: 'Workable job search',
  // Workable's own data, shown on its job search: an account's own posting (Workable's API) comes first.
  row: { access: 'structured_data', runs: true, precedence: 3, rawKeepDays: 30 },
  // Workable's: the board alias is workable:<company> (a company view id never reads as an account name).
  platform: 'workable',
  hosts: WORKABLE_JOBS_HOSTS,
  domains: ['workable.com'],
  configKey: 'company',
  keepsCase: true, // base58: the id's case is its value
  boardWords: 'Workable job search company',
  // `uid`: the company's id on Workable (its page's company.id), kept by a link's read and each run: a Workable
  // account source whose uid it is is the same company ("Also on apply.workable.com").
  configSchema: z.strictObject({ company: z.string().min(1), uid: z.string().optional(), ...BOARD_CONFIG_COMMON }),
  boardOf: workableJobsCompanyOf,
  configOfBoard: (board) => ({ company: board }),
  hostOf: (config) => (workableJobsCompanyOf(configWords(config, 'company')) ? WORKABLE_JOBS_HOST : null),
  boardOfUrl: (url, parts) => (boardHostOf(url) === WORKABLE_JOBS_HOST ? companyOfParts(parts) : null),
  // parseAtsUrl reads /view/<viewId> (board null) as Workable's; its UUID form and this kind's reads are here (the API's
  // link reader takes this descriptor for a link on its host that names no account).
  parseLink: (url) => {
    const viewId = workableJobsViewOf(url);
    return viewId ? { board: null, externalId: viewId, canonical: [workableJobsViewUrl(viewId)] } : null;
  },
  cleanLink: (url) => {
    const viewId = workableJobsViewOf(url);
    return viewId ? workableJobsViewUrl(viewId) : null;
  },
  // One request at a time to the job search (one host for every company). v39 FIX-W (D5): one spelling, "Workable job search".
  lane: { key: 'workablejobs.lane', label: 'Workable job search (all companies)', name: 'Workable job search' },
  addSource: {
    field: 'company',
    label: 'Company on Workable job search',
    hint: "Its page's address (jobs.workable.com/company/<id>). A job's own link there works too.",
    placeholder: 'https://jobs.workable.com/company/…',
    help: "Reads the company's jobs on Workable job search on its schedule, one request at a time, once BOT_USER_AGENT is set.",
    invalid: "Enter the address of the company's page on jobs.workable.com (jobs.workable.com/company/<id>).",
    required: "Enter the company's page address on Workable job search.",
    refusal: "Enter the address of the company's page on Workable job search, jobs.workable.com/company/<id>. A job's page links to it.",
    refusalField: "Enter the company's page address.",
    what: 'Workable job search company',
    inputMode: 'url',
    companyHint: "Shown when the page doesn't name the company. TailorIT reads the name from the company's page.",
    boardOfInput: (input) => workableJobsCompanyOf(input) || null,
    postingLink: "TailorIT reads that job's page once to find its company.",
  },
  detail: (config) => {
    const company = configWords(config, 'company');
    // Short words (a long address would not wrap on a phone's sheet). v39 FIX-W (D5): the company's name when the source
    // knows it (Admin › Sources' sheet says its id on a line of its own), else its id.
    const name = typeof config.companyName === 'string' ? config.companyName.trim() : '';
    if (!company) return null;
    return name ? `${name} on jobs.workable.com` : `Company ${company} on jobs.workable.com`;
  },
  // Its board is an id: a new source is named by its company when one is known (a link's read: the job's company).
  sourceName: (board) => `Workable job search company ${board}`,
  // v391 ROBOTS (SP v391 PLAN R0): the job search's company list pages after the first (JSON); its pages obey robots.txt.
  apiEndpoints: [{ hosts: String.raw`^jobs\.workable\.com$`, path: String.raw`^/api/v1/companies/` }],
  examples: [
    {
      link: 'https://jobs.workable.com/view/kY6DsfyoSe3Q3bPLuGMyCM/remote-senior-robotics-engineer-at-acme-robotics?utm_source=newsletter',
      clean: 'https://jobs.workable.com/view/kY6DsfyoSe3Q3bPLuGMyCM',
      board: null,
      externalId: 'kY6DsfyoSe3Q3bPLuGMyCM',
      found: null, // a job's link names no company: its page does
    },
    {
      // The same job by its UUID (the job search's Markdown page links so).
      link: 'https://jobs.workable.com/view/a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
      clean: 'https://jobs.workable.com/view/kY6DsfyoSe3Q3bPLuGMyCM',
      board: null,
      externalId: 'kY6DsfyoSe3Q3bPLuGMyCM',
    },
    {
      link: 'https://jobs.workable.com/company/qbyEMfEjFfJXUeBK6Qaiyk/jobs-at-acme-robotics?utm_medium=social',
      clean: 'https://jobs.workable.com/company/qbyEMfEjFfJXUeBK6Qaiyk/jobs-at-acme-robotics',
      board: null,
      externalId: null,
      found: 'qbyEMfEjFfJXUeBK6Qaiyk',
    },
  ],
});
