import { z } from 'zod';
import { BOARD_CONFIG_COMMON, defineBoard } from './define';
import type { BoardLinkParts, BoardUrl } from './types';
import { boardHostOf, boardSegmentsOf, boardUrlOf, configWords } from './url';

// v38 ATS-C (SP v38 PLAN A2, "Final coverage" row 2): SmartRecruiters. v391 SR (SP v391 PLAN K-sr; the owner,
// 2026-11-27): a source of its own, read through SmartRecruiters' Posting API (api.smartrecruiters.com, keyless JSON: the
// owner's named exception to its robots.txt, R0), never a page.
//   - A posting's links on jobs.smartrecruiters.com, every one cleaned to the owner's form
//     https://jobs.smartrecruiters.com/<Company>/<postingId> (the company as the link writes it: its case counts; the
//     posting's id as the link names it, its number, or its publication's uuid in lower case):
//       /<Company>/<number>-<slug>[?oga=true]   the posting's page and its apply step (the slug dropped)
//       /<Company>/<number>                      the same, with no slug
//       /<Company>/<uuid>                        the clean form of the two below
//       /oneclick-ui/company/<Company>/publication/<uuid>[/screening]   its one-click application
//       /external-referrals/company/<Company>/publication/<uuid>         its referral page
//     The query (jr_id, dcr_ci, oga, source...) is dropped.
//   - The extension's parseAtsUrl (hash-pinned) reads /<Company>/<uuid> whose uuid's first group is all digits as the
//     posting number of that group (K9): this descriptor's reader comes first on its host (`parseLinkFirst`), so such a
//     link is its uuid's posting.
//   - A source is a company (config `company`, as written: the API reads it in any case), its runs read the company's
//     list (/v1/companies/<Company>/postings) and each new job's details (/v1/companies/<Company>/postings/<id>); the
//     API's own answers live in the API's adapters/smartrecruiters.ts.

/** SmartRecruiters' candidate host (the one its links name). */
export const SMARTRECRUITERS_HOST = 'jobs.smartrecruiters.com';
/** v391 SR: SmartRecruiters' Posting API host (a source's reads go there). */
export const SMARTRECRUITERS_API_HOST = 'api.smartrecruiters.com';
/** A company's name as its links write it (the extension's rule: @tailorit/shared/autofill lookup.ts). */
const COMPANY = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
/** A posting's own segment: its number, then its slug after a hyphen. */
const POSTING = /^(\d{6,20})(?:-.*)?$/;
/** v391 SR: a posting's number (the API's `id`: its runs' and its stored links' posting id). */
export const SMARTRECRUITERS_POSTING_ID = /^\d{6,20}$/;
/** v391 SR: a posting's publication uuid (the API's `uuid`: a one-click or referral link's id). */
export const SMARTRECRUITERS_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The host's own first segments, which are no company. */
const RESERVED: ReadonlySet<string> = new Set(['oneclick-ui', 'external-referrals']);

/** A SmartRecruiters posting a link names: its company (as written), its id and its clean link. */
export interface SmartRecruitersLink {
  company: string;
  /** The posting's number, or (a one-click, referral or uuid link) its publication's uuid in lower case. */
  id: string;
  /** v391 SR: whether `id` is the publication's uuid (else the posting's number). */
  uuid: boolean;
  /** v391 SR: the owner's clean link, https://jobs.smartrecruiters.com/<Company>/<id>. */
  clean: string;
}

/** v391 SR: the owner's clean link of a company's posting (its number or its uuid). */
export const smartRecruitersJobUrl = (company: string, id: string): string => `https://${SMARTRECRUITERS_HOST}/${company}/${id}`;

/** A link's parts, the company as written and the id as the clean link keeps it. */
function linkOf(company: string, id: string, uuid: boolean): SmartRecruitersLink | null {
  if (!COMPANY.test(company) || RESERVED.has(company)) return null;
  const kept = uuid ? id.toLowerCase() : id;
  return { company, id: kept, uuid, clean: smartRecruitersJobUrl(company, kept) };
}

/** The posting a link on jobs.smartrecruiters.com names (any of the forms above), or null. */
export function smartRecruitersLinkOf(url: BoardUrl): SmartRecruitersLink | null {
  if (boardHostOf(url) !== SMARTRECRUITERS_HOST) return null;
  const parts = boardSegmentsOf(url);
  if (parts[0] === 'oneclick-ui' || parts[0] === 'external-referrals') {
    const [first, word, company, publication, id, ...tail] = parts;
    if (word !== 'company' || publication !== 'publication' || !company || !id || !SMARTRECRUITERS_UUID.test(id)) return null;
    // A one-click application's screening step is the same posting; a referral page has no step.
    if (tail.length > 1 || (tail.length === 1 && (first !== 'oneclick-ui' || tail[0] !== 'screening'))) return null;
    return linkOf(company, id, true);
  }
  if (parts.length !== 2) return null;
  const [company, segment] = parts as [string, string];
  // v391 SR (K9): a whole uuid first, so one whose first group is all digits is never read as a number.
  if (SMARTRECRUITERS_UUID.test(segment)) return linkOf(company, segment, true);
  const posting = POSTING.exec(segment);
  return posting ? linkOf(company, posting[1]!, false) : null;
}

/** v391 SR: the company an address on jobs.smartrecruiters.com names (a posting's, a one-click's or its own page), or null. */
function companyOfUrl(url: BoardUrl, parts: readonly string[]): string | null {
  if (boardHostOf(url) !== SMARTRECRUITERS_HOST) return null;
  const posting = smartRecruitersLinkOf(url);
  if (posting) return posting.company;
  const [first, word, company] = parts;
  const named = RESERVED.has(first ?? '') ? (word === 'company' ? company : undefined) : first;
  return named && COMPANY.test(named) && !RESERVED.has(named) ? named : null;
}

/** The company a typed name or an address on jobs.smartrecruiters.com names, as written; '' for none. */
export function smartRecruitersCompany(input: string): string {
  const text = input.trim();
  if (!text) return '';
  if (!text.includes('/') && !text.includes('.')) return COMPANY.test(text) && !RESERVED.has(text) ? text : '';
  const url = boardUrlOf(text);
  return url ? (companyOfUrl(url, boardSegmentsOf(url)) ?? '') : '';
}

/** v391 SR: the posting a link names, as the link reader's parts (its clean link first). */
function parseLink(url: BoardUrl): BoardLinkParts | null {
  const posting = smartRecruitersLinkOf(url);
  return posting ? { board: posting.company, externalId: posting.id, canonical: [posting.clean] } : null;
}

export const SMARTRECRUITERS_BOARD = defineBoard({
  kind: 'smartrecruiters',
  label: 'SmartRecruiters',
  row: { access: 'structured_data', runs: true, precedence: 4, rawKeepDays: 30 }, // v391 SR: runs (K-sr)
  platform: 'smartrecruiters',
  hosts: String.raw`^jobs\.smartrecruiters\.com$`,
  domains: ['smartrecruiters.com'],
  atsKind: 'smartrecruiters',
  configKey: 'company',
  boardWords: 'SmartRecruiters company',
  configSchema: z.strictObject({ company: z.string().min(1), ...BOARD_CONFIG_COMMON }),
  keepsCase: true, // {company} is case-sensitive
  boardOf: smartRecruitersCompany,
  configOfBoard: (board) => ({ company: board }),
  // v391 SR: its reads go to the Posting API's host (a source's host: its holds' and Admin › Hosts' row).
  hostOf: (config) => (typeof config.company === 'string' && smartRecruitersCompany(config.company) ? SMARTRECRUITERS_API_HOST : null),
  // v391 SR: the company a posting's, a one-click application's or the company's own page names (discovery, imports).
  boardOfUrl: (url, parts) => companyOfUrl(url, parts),
  // v391 SR (K9): its own reader of every form, asked before parseAtsUrl on its host.
  parseLink,
  parseLinkFirst: true,
  cleanLink: (url) => smartRecruitersLinkOf(url)?.clean ?? null,
  // SP v38 PLAN A4: one request at a time to SmartRecruiters. v391 ROBOTS (SP v391 PLAN R-a): its Posting API's host
  // (api.smartrecruiters.com) takes the same turns.
  lane: {
    key: 'smartrecruiters.lane',
    label: 'SmartRecruiters (all companies)',
    name: 'SmartRecruiters',
    hosts: String.raw`^(?:jobs|api)\.smartrecruiters\.com$`, // v391 ROBOTS
  },
  // v391 SR: Add source's field: a company by its name in its links, or any address of it.
  addSource: {
    field: 'company',
    label: 'Company on SmartRecruiters',
    hint: 'The name after jobs.smartrecruiters.com/ in its job links, as written (its case counts), or one of its job links.',
    placeholder: 'https://jobs.smartrecruiters.com/AcmeRobotics1',
    help: "Reads the company's job list and each new job's details through SmartRecruiters' job API on its schedule, one request at a time, once BOT_USER_AGENT is set.",
    invalid: 'Enter the name in jobs.smartrecruiters.com/<Company>, or an address on it.',
    required: "Enter the company's SmartRecruiters name or one of its job links.",
    refusal: "Enter the company's name on SmartRecruiters, or an address on jobs.smartrecruiters.com/<Company>.",
    refusalField: 'Enter the name in jobs.smartrecruiters.com/<Company>, or its address.',
    what: 'SmartRecruiters company',
  },
  detail: (config) => (configWords(config, 'company') ? `Company ${configWords(config, 'company')}` : null),
  // v391 ROBOTS (SP v391 PLAN R0): the Posting API (a company's postings, one posting: the owner's exception); its job pages obey robots.txt.
  apiEndpoints: [{ hosts: String.raw`^api\.smartrecruiters\.com$`, path: String.raw`^/v1/companies/[^/]+/postings(?:/[^/]+)?$` }],
  readsApiOnly: true, // v391 SR: its runs and its postings' reads ask the Posting API alone
  examples: [
    {
      link: 'https://jobs.smartrecruiters.com/AcmeRobotics1/744000100000001-robotics-engineer?oga=true&jr_id=0a1b2c3d4e5f',
      clean: 'https://jobs.smartrecruiters.com/AcmeRobotics1/744000100000001',
      board: 'AcmeRobotics1',
      externalId: '744000100000001',
      found: 'AcmeRobotics1',
    },
    {
      link: 'https://jobs.smartrecruiters.com/oneclick-ui/company/AcmeRobotics1/publication/0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d?dcr_ci=AcmeRobotics1&jr_id=0a1b',
      clean: 'https://jobs.smartrecruiters.com/AcmeRobotics1/0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
      board: 'AcmeRobotics1',
      externalId: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
      found: 'AcmeRobotics1',
    },
    {
      link: 'https://jobs.smartrecruiters.com/external-referrals/company/AcmeRobotics1/publication/0A1B2C3D-4E5F-4A6B-8C7D-9E0F1A2B3C4D?dcr_ci=AcmeRobotics1',
      clean: 'https://jobs.smartrecruiters.com/AcmeRobotics1/0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
      board: 'AcmeRobotics1',
      externalId: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
      found: 'AcmeRobotics1',
    },
    // v391 SR (K9): a uuid whose first group is all digits is its uuid's posting, never the number 11111111.
    {
      link: 'https://jobs.smartrecruiters.com/AcmeRobotics1/11111111-2222-4333-8444-555555555555?jr_id=6a5961a3',
      clean: 'https://jobs.smartrecruiters.com/AcmeRobotics1/11111111-2222-4333-8444-555555555555',
      board: 'AcmeRobotics1',
      externalId: '11111111-2222-4333-8444-555555555555',
      found: 'AcmeRobotics1',
    },
  ],
});
