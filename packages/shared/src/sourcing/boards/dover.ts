import { z } from 'zod';
import { BOARD_CONFIG_COMMON, defineBoard } from './define';
import type { BoardLinkParts, BoardUrl } from './types';
import { boardHostOf, boardSegmentsOf, boardUrlOf, configWords, hostOfTyped } from './url';

// v39 ATS (SP v39 PLAN "P", EVIDENCE.md C1): Dover's job pages, https://jobs.dover.com/<company>/<job uuid> (parseAtsUrl
// does not know Dover, so the descriptor reads its links). The page is an empty JavaScript shell (an unknown uuid answers
// the same bytes): its job's data is on Dover's /api/.
// v39 FIX-P (SP v39 FIXES-39 D3; REVIEW39-beh L8, REVIEW39-ux L5): Dover serves the same job pages on app.dover.com and on
// a company's own careers host <sub>.dover.com (Dover's own rule, EVIDENCE C1: any one-label *.dover.com host but app,
// jobs, staging and www is a company's): those links are Dover's too.
// v391 DOVER (SP v391 PLAN K-dover, K-common; the owner, 2026-11-27): Dover is read, through its job API alone (the
// owner's named exception: robots.txt is not asked for a platform's API requests, apiEndpoints below; its job pages are
// never read): a job's record (app.dover.com/api/v1/inbound/application-portal-job/<job uuid>) and a company's
// careers-page list (app.dover.com/api/v1/careers-page/<company id>/jobs). Every Dover link form cleans to the job's page
// on jobs.dover.com, https://jobs.dover.com/<company>/<job uuid> (the owner's rule; it reverses v39 FIX-P's "a link keeps
// its own host"): the owner's app.dover.com/apply/<company>/<job uuid>, a jobs.dover.com link with its ?src=, and the
// same page on app.dover.com or a company's <sub>.dover.com. A source is a company: `company`, its slug as its links
// write it (lower case), and `clientId`, the company's Dover id, which only a job's record names (no link does): a
// source learns it from a job's read (the API's boards/dover.ts; never typed, imported or exported).
// v391 FIX-S (SP v391 FIXES-391 D4; REVIEW391-beh M2, L3, owner 1): on app.dover.com (Dover's employer app) only the
// application page /apply/<company>/<job> is a posting (its other /<word>/<uuid> pages, a candidate's or a pipeline's,
// are none); jobs.dover.com and a company's <sub>.dover.com keep /[apply/]<company>/<job>. A source keeps, with the id it
// learnt, the company name the job's record gave (`clientName`) and how it was learnt (`clientIdFrom`): Admin › Sources
// shows both (doverLearntWords), so an admin checks them before turning the source on.

/** Dover's job hosts: jobs.dover.com, app.dover.com and a company's <sub>.dover.com (never www or staging). */
const DOVER_HOSTS = String.raw`^(?!(?:staging|www)\.)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.dover\.com$`;
const DOVER_HOST_PATTERN = new RegExp(DOVER_HOSTS);
const DOVER_HOST = 'jobs.dover.com';
/** v391 DOVER: Dover's API host (a job's record, a company's careers-page list): every read of a Dover source goes there. */
export const DOVER_API_HOST = 'app.dover.com';
/** A company's careers slug as Dover writes it ("acme-robotics"), and a job's uuid (8-4-4-4-12 hexadecimal digits). */
const COMPANY = /^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/i;
const JOB_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** First path segments of jobs.dover.com that are no company (its app's own pages). */
const NOT_A_COMPANY: ReadonlySet<string> = new Set(['api', 'static', 'feed', 'admin', 'apply', 'jobs', 'job', 'oauth', 'hooks', 'utils', 'cal', 'mcp', 'lever', 'search']);
/** v391 DOVER: the application page's first segment (app.dover.com/apply/<company>/<job uuid>, the owner's link). */
const APPLY = 'apply';

/**
 * v391 DOVER: a path's segments past the application page's `apply` (the same posting as its job page). v391 FIX-S (D4):
 * on Dover's API host, app.dover.com, the application page's alone (its other pages are Dover's employer app): none.
 */
function postingSegmentsOf(url: BoardUrl): string[] {
  const segments = boardSegmentsOf(url);
  if (segments[0]?.toLowerCase() === APPLY) return segments.slice(1);
  return boardHostOf(url) === DOVER_API_HOST ? [] : segments;
}

/** A company slug as kept (lower case), or '' when the segment names none. */
const companyOfSegment = (segment: string | undefined): string =>
  segment && COMPANY.test(segment) && !NOT_A_COMPANY.has(segment.toLowerCase()) ? segment.toLowerCase() : '';

/** The posting a Dover address names: its company slug (lower case) and job uuid (lower case); null for any other page. */
export function doverPostingOf(url: BoardUrl): { company: string; id: string } | null {
  if (!DOVER_HOST_PATTERN.test(boardHostOf(url))) return null; // v39 FIX-P (D3): any of Dover's job hosts
  const [company, id, ...rest] = postingSegmentsOf(url); // v391 DOVER: /apply/<company>/<job> too
  if (!id || rest.length > 0 || !companyOfSegment(company) || !JOB_UUID.test(id)) return null;
  return { company: companyOfSegment(company), id: id.toLowerCase() };
}

/** A posting's clean link: its job page on jobs.dover.com, without the query (?src=...). v391 DOVER: from every Dover host. */
export const doverJobUrl = (company: string, id: string) => `https://${DOVER_HOST}/${company}/${id}`;

/** The company a typed slug ("acme-robotics") or an address on Dover's hosts names, lower case; '' for none. */
export function doverCompany(input: string): string {
  const text = input.trim();
  if (!text.includes('/') && !text.includes('.')) return companyOfSegment(text);
  if (!DOVER_HOST_PATTERN.test(hostOfTyped(text))) return ''; // v39 FIX-P (D3)
  const url = boardUrlOf(text);
  return url ? companyOfSegment(postingSegmentsOf(url)[0]) : ''; // v391 DOVER: /apply/<company>/... names it too
}

/** v391 DOVER: a company's Dover id (a uuid, lower case) as a source keeps it, or null for none. */
export function doverClientId(value: unknown): string | null {
  return typeof value === 'string' && JOB_UUID.test(value.trim()) ? value.trim().toLowerCase() : null;
}

// v391 FIX-S (SP v391 FIXES-391 D4) ---------------------------------------------------------------------------------
/**
 * How a Dover source learnt its company's id (config `clientIdFrom`): a person's link (Add job, an admin's Retry read),
 * the extension's add, an import's link, Add source's job link, an admin's edit of the source with a job link in its
 * field (D9 ux-M1), or a run (from one of the company's stored jobs).
 */
export const DOVER_CLIENT_ID_FROM = ['link', 'extension', 'import', 'add_source', 'edit', 'run'] as const;
export type DoverClientIdFrom = (typeof DOVER_CLIENT_ID_FROM)[number];
/** Each way in the admin's words ("Dover id learnt from a person's link"). */
const CLIENT_ID_FROM_WORDS: Record<DoverClientIdFrom, string> = {
  link: "a person's link",
  extension: 'the extension',
  import: 'an import',
  add_source: 'Add source',
  edit: 'an edit of the source',
  run: 'one of its jobs',
};

/**
 * What an admin checks before turning a Dover source on: how its company id was learnt and the company name the job's
 * record gave then (`Dover id learnt from a person's link, for "Acme Robotics"`); null for a source with no id, or one
 * whose way of learning it is not recorded.
 */
export function doverLearntWords(config: Record<string, unknown>): string | null {
  const from = config.clientIdFrom;
  if (!doverClientId(config.clientId) || typeof from !== 'string' || !(DOVER_CLIENT_ID_FROM as readonly string[]).includes(from)) return null;
  const name = typeof config.clientName === 'string' ? config.clientName.replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, 200) : '';
  const how = `Dover id learnt from ${CLIENT_ID_FROM_WORDS[from as DoverClientIdFrom]}`;
  return name ? `${how}, for "${name}"` : `${how}; its job named no company`;
}
// end v391 FIX-S

function doverLink(url: BoardUrl): BoardLinkParts | null {
  const posting = doverPostingOf(url);
  return posting ? { board: posting.company, externalId: posting.id, canonical: [doverJobUrl(posting.company, posting.id)] } : null;
}

export const DOVER_BOARD = defineBoard({
  kind: 'dover',
  label: 'Dover',
  // v391 DOVER (K-dover): its sources run (a company's list and each new job, from Dover's job API).
  row: { access: 'structured_data', runs: true, precedence: 4, rawKeepDays: 30 },
  platform: 'dover',
  hosts: DOVER_HOSTS,
  domains: ['dover.com'],
  configKey: 'company',
  boardWords: 'Dover company',
  // v391 DOVER (K11): `clientId`, the company's Dover id, learnt from a job's record (never typed, imported or exported).
  // v391 FIX-S (D4): with the company name its record gave (`clientName`) and how it was learnt (`clientIdFrom`).
  configSchema: z.strictObject({
    company: z.string().min(1),
    clientId: z.string().optional(),
    clientName: z.string().optional(),
    clientIdFrom: z.enum(DOVER_CLIENT_ID_FROM).optional(),
    ...BOARD_CONFIG_COMMON,
  }),
  boardOf: doverCompany,
  configOfBoard: (board) => ({ company: board }),
  // v391 DOVER: every read of a Dover source is a request to Dover's API host (its pace, its holds).
  hostOf: (config) => (typeof config.company === 'string' && doverCompany(config.company) ? DOVER_API_HOST : null),
  // v391 DOVER: the board a posting's link names (any form), and a company's page on jobs.dover.com (jobs.dover.com/<company>);
  // never app.dover.com's other pages (its employers' app; v391 FIX-S, D4: nor their /<word>/<uuid> pages).
  boardOfUrl: (url, parts) => {
    const posting = doverPostingOf(url);
    if (posting) return posting.company;
    return boardHostOf(url) === DOVER_HOST && parts.length === 1 ? companyOfSegment(parts[0]) || null : null;
  },
  parseLink: doverLink,
  cleanLink: (url) => doverLink(url)?.canonical[0] ?? null,
  learntWords: doverLearntWords, // v391 FIX-S (D4)
  // One request at a time to all of Dover (its API host and its job hosts).
  lane: { key: 'dover.lane', label: 'Dover (all companies)', name: 'Dover' },
  // v391 DOVER (K-dover, K11): Add source takes a company's job link (read once: it names the company's Dover id) or its name.
  addSource: {
    field: 'company',
    label: 'Company on Dover',
    hint: "A job's link on Dover (TailorIT reads it once to learn the company's Dover id), or the name in jobs.dover.com/<name>.",
    placeholder: 'https://jobs.dover.com/acme/0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
    help: "Reads the company's job list and each new job from Dover's job API on its schedule, one request at a time, once BOT_USER_AGENT is set. A job's link gives TailorIT the company's Dover id; with the name alone, a run learns it from a job TailorIT has.",
    invalid: "Paste a job's link on Dover, or enter the name in jobs.dover.com/<name>.",
    required: "Paste a job's link on Dover, or enter the company's name there.",
    refusal: "Paste a job's link on Dover (jobs.dover.com/<name>/<job>), or enter the company's name there.",
    refusalField: 'Paste a Dover job link, or the name in jobs.dover.com/<name>.',
    what: 'Dover company',
    inputMode: 'url',
    boardOfInput: (input) => doverCompany(input) || null,
  },
  detail: (config) => {
    const company = configWords(config, 'company');
    if (!company) return null;
    // v391 DOVER: whether the source knows the company's Dover id yet (its runs need it: a job's read gives it).
    const line = `Company ${company} (jobs.dover.com/${company})${doverClientId(config.clientId) ? '' : "; its Dover id comes from one of its job links"}`;
    // v391 FIX-S (D4): how the id was learnt and the company its job named, on a line of its own (the admin checks it).
    const learnt = doverLearntWords(config);
    return learnt ? `${line}\n${learnt}` : line;
  },
  // v391 ROBOTS (SP v391 PLAN R0): Dover's job API (a job, a company's list: the owner's exception); its job pages obey robots.txt.
  apiEndpoints: [
    { hosts: String.raw`^app\.dover\.com$`, path: String.raw`^/api/v1/inbound/application-portal-job/[^/]+$` },
    { hosts: String.raw`^app\.dover\.com$`, path: String.raw`^/api/v1/careers-page/[^/]+/jobs$` },
  ],
  readsApiOnly: true, // v391 DOVER: its runs and its postings' reads ask these alone (its job pages are never read)
  examples: [
    {
      link: 'https://jobs.dover.com/acme-robotics/0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23?src=app',
      clean: 'https://jobs.dover.com/acme-robotics/0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
      board: 'acme-robotics',
      externalId: '0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
      found: 'acme-robotics',
    },
    // v391 DOVER (K12): the owner's application link on app.dover.com cleans to the job's page on jobs.dover.com.
    {
      link: 'https://app.dover.com/apply/acme-robotics/0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
      clean: 'https://jobs.dover.com/acme-robotics/0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
      board: 'acme-robotics',
      externalId: '0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
      found: 'acme-robotics',
    },
    // v391 FIX-S (D4): app.dover.com's other pages (Dover's employer app: a candidate's, a pipeline's) are no posting.
    {
      link: 'https://app.dover.com/candidates/0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
      clean: 'https://app.dover.com/candidates/0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
      board: null,
      externalId: null,
      found: null,
    },
    {
      link: 'https://app.dover.com/pipeline/0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
      clean: 'https://app.dover.com/pipeline/0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
      board: null,
      externalId: null,
      found: null,
    },
    // v39 FIX-P (D3): a company's own careers host serves the same pages (v391 DOVER: cleaned to jobs.dover.com).
    {
      link: 'https://acmerobotics.dover.com/acme-robotics/0F6C1A2B-3D4E-4F50-8A61-7B8C9D0E1F23',
      clean: 'https://jobs.dover.com/acme-robotics/0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
      board: 'acme-robotics',
      externalId: '0f6c1a2b-3d4e-4f50-8a61-7b8c9d0e1f23',
      found: 'acme-robotics',
    },
  ],
});
