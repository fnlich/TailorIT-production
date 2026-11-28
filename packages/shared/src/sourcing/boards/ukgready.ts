import { z } from 'zod';
import { BOARD_CONFIG_COMMON, defineBoard } from './define';
import type { BoardLinkParts, BoardUrl } from './types';
import { boardHostOf, configWords } from './url';

// v39 ATS (SP v39 PLAN "P", EVIDENCE.md C6): UKG Ready (Kronos Workforce Ready) career pages on entertimeonline.com,
// https://secure<n>.entertimeonline.com/ta/<Company>.careers?ShowJob=<id>[&lang=en-US] (the company code as written:
// "AcmeCo21401", "acmerobotics"; parseAtsUrl reads UKG Ready's secure<n>.saashr.com with a numeric company only, and
// those links stay as they are). robots.txt on both hosts the owner sent disallows every path for every robot
// (`User-agent: *`, `Disallow: /`), so TailorIT never reads them: a link is recognised and cleaned (ShowJob and lang kept,
// the rest dropped), and its verdict is can't read (`robots`), with no request (the API part). No company list is read.

/** UKG Ready's hosts on entertimeonline.com: secure.entertimeonline.com, secure5.entertimeonline.com... */
const UKGREADY_HOSTS = String.raw`^secure\d{0,2}\.entertimeonline\.com$`;
const UKGREADY_HOST = new RegExp(UKGREADY_HOSTS);
/** The careers page, the company's code in its path (letters and digits, as written). */
const CAREERS_PATH = /^\/ta\/([A-Za-z0-9_-]{1,60})\.careers\/?$/;
/** A posting's ShowJob: digits. A language ("en-US"). */
const JOB_ID = /^\d{1,15}$/;
const LANG = /^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})?$/;

/** The values of query parameter `name` (its exact name), as written. */
function valuesOf(url: BoardUrl, name: string): string[] {
  const values: string[] = [];
  for (const [key, value] of url.searchParams) if (key === name) values.push(value);
  return values;
}

/** The posting a UKG Ready address on entertimeonline.com names: its company code, ShowJob and language; else null. */
export function ukgReadyPostingOf(url: BoardUrl): { company: string; id: string; lang: string | null } | null {
  if (!UKGREADY_HOST.test(boardHostOf(url))) return null;
  const company = CAREERS_PATH.exec(url.pathname)?.[1];
  const jobs = valuesOf(url, 'ShowJob');
  if (!company || jobs.length !== 1 || !JOB_ID.test(jobs[0]!)) return null;
  const langs = valuesOf(url, 'lang');
  const lang = langs.length === 1 && LANG.test(langs[0]!) ? langs[0]! : null;
  return { company, id: jobs[0]!, lang };
}

/**
 * A posting's clean link: its careers page with ShowJob (and lang when the link names one), the parameters in the order
 * every stored link writes them (by name: lang before ShowJob).
 */
export function ukgReadyJobUrl(host: string, posting: { company: string; id: string; lang: string | null }): string {
  const lang = posting.lang ? `lang=${encodeURIComponent(posting.lang)}&` : '';
  return `https://${host}/ta/${posting.company}.careers?${lang}ShowJob=${posting.id}`;
}

/** The company code a typed code or an address names, as written; '' for none. */
export function ukgReadyCompany(input: string): string {
  const text = input.trim();
  if (/^[A-Za-z0-9_-]{1,60}$/.test(text)) return text;
  const at = /\/ta\/([A-Za-z0-9_-]{1,60})\.careers\b/.exec(text);
  return at && /entertimeonline\.com\//i.test(text) ? at[1]! : '';
}

function ukgReadyLink(url: BoardUrl): BoardLinkParts | null {
  const posting = ukgReadyPostingOf(url);
  return posting ? { board: posting.company, externalId: posting.id, canonical: [ukgReadyJobUrl(boardHostOf(url), posting)] } : null;
}

// v39 FIX-P (SP v39 FIXES-39 D5; REVIEW39-ux L4): shown as "UKG Ready (entertimeonline)", the host the owner named (a UKG
// Ready link on saashr.com is no link of this kind: the review badge names it "UKG Ready"). Migration 0075 writes the row.
export const UKGREADY_BOARD = defineBoard({
  kind: 'ukgready',
  label: 'UKG Ready (entertimeonline)',
  row: { access: 'structured_data', runs: false, precedence: 4, rawKeepDays: 30 },
  platform: 'ukgready',
  hosts: UKGREADY_HOSTS,
  domains: ['entertimeonline.com'],
  configKey: 'company',
  boardWords: 'UKG Ready (entertimeonline) company',
  configSchema: z.strictObject({ company: z.string().min(1), ...BOARD_CONFIG_COMMON }),
  // The company code keeps its case ("AcmeCo21401"), as its addresses write it.
  keepsCase: true,
  boardOf: ukgReadyCompany,
  configOfBoard: (board) => ({ company: board }),
  // A company's page is on one of UKG Ready's numbered hosts: no one host.
  hostOf: () => null,
  parseLink: ukgReadyLink,
  cleanLink: (url) => ukgReadyLink(url)?.canonical[0] ?? null,
  // UKG Ready's numbered hosts are one platform (none is read in v3.9).
  lane: { key: 'ukgready.lane', label: 'UKG Ready (entertimeonline, all companies)', name: 'UKG Ready (entertimeonline)' },
  detail: (config) => (configWords(config, 'company') ? `Company ${configWords(config, 'company')}` : null),
  examples: [
    {
      link: 'https://secure5.entertimeonline.com/ta/AcmeCo21401.careers?ShowJob=512345678&lang=en-US&jr_id=0a1b2c3d4e5f60718293a4b5',
      clean: 'https://secure5.entertimeonline.com/ta/AcmeCo21401.careers?lang=en-US&ShowJob=512345678',
      board: 'AcmeCo21401',
      externalId: '512345678',
      found: null,
    },
    {
      link: 'https://secure.entertimeonline.com/ta/acmerobotics.careers?ShowJob=901234567',
      clean: 'https://secure.entertimeonline.com/ta/acmerobotics.careers?ShowJob=901234567',
      board: 'acmerobotics',
      externalId: '901234567',
      found: null,
    },
  ],
});
