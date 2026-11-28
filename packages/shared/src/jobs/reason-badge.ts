import { BOARD_DESCRIPTORS, NEVER_READ_BOARD_KINDS, boardHostOf, boardUrlOf, type BoardDescriptor } from '../sourcing/boards/index';
import type { JobVerifyReason } from './add';

// v39 REASON (SP v39 PLAN "R", the owner, 2026-11-27: "show the reason that can't be verified as badge so that admin can
// recognize easily (e.g. career site, ..., unsupported site"): why TailorIT could not read a link, as a short badge on
// every Admin › Review row that has a verify reason (Couldn't verify's rows, its Approve confirm, Edit job), the sentence
// (JOB_VERIFY_REASON_ADMIN_TEXT) kept under it as the detail. One function, verifyReasonBadge(reason, url); the API's
// Reason filter and its counts read the same rules in SQL (verifyBadgeSqlParts: the same host patterns, so a row's badge
// and the filter that finds it never differ).
//
// A reason has one badge, but `no_posting` (the page names no posting TailorIT can list) says where the link is:
//   - a company's own site: "Career site";
//   - a job platform TailorIT reads (a board kind of the registry): "No job data";
//   - a job site TailorIT recognises but does not read (a never-read kind, LinkedIn, a job board, an ATS without a board
//     kind): "Unsupported site", as `unreadable_host` (a site TailorIT never reads: such a row never waits in Couldn't
//     verify, so the owner's "unsupported site" there is a link on a platform TailorIT doesn't support).
// The platform's name goes before the badge's words when the link is on a known platform ("Dover · Blocks robots"): the
// board registry's (its lane's name, else its label), else VERIFY_JOB_SITES'. Nothing is asked of any host.
// v39 FIX-P (SP v39 FIXES-39 D4): a link whose platform answered that its board does not exist (its note's `noBoard`:
// Greenhouse has no such board, CareerPlug no such company, the site no Bullhorn portal) is "No such board", whatever
// its host; "Terms" says what is wrong ("Terms block").

/** A badge's tone (the web draws each with its design tokens; the words always say it, never the colour alone). */
export type VerifyBadgeTone = 'info' | 'warning' | 'neutral' | 'pending' | 'danger';

/** The badges that are no reason of their own: `no_posting`'s three, and `unreadable_host`'s (Unsupported site). */
type SiteBadgeKey = 'career_site' | 'no_job_data' | 'unsupported_site';

/**
 * A badge (the Reason filter's values): a reason's own, or one of `no_posting`'s by site. v39 FIX-P (D4): or `no_board`,
 * a `no_posting` note whose platform said the board does not exist.
 */
export type VerifyBadgeKey = Exclude<JobVerifyReason, 'no_posting' | 'unreadable_host'> | SiteBadgeKey | 'no_board';

/**
 * Each badge's words (two or three plain words) and tone, in the Reason filter's order. A reason another package adds
 * needs its line here (a typed Record: the typecheck and reason-badge.test.ts fail without it).
 */
export const VERIFY_BADGES: Readonly<Record<VerifyBadgeKey, { readonly label: string; readonly tone: VerifyBadgeTone }>> = {
  career_site: { label: 'Career site', tone: 'info' },
  no_job_data: { label: 'No job data', tone: 'warning' },
  unsupported_site: { label: 'Unsupported site', tone: 'neutral' },
  no_board: { label: 'No such board', tone: 'danger' }, // v39 FIX-P (D4)
  robots: { label: 'Blocks robots', tone: 'neutral' },
  bot_check: { label: 'Bot check', tone: 'neutral' },
  needs_login: { label: 'Login needed', tone: 'neutral' },
  not_set_up: { label: 'Page reads off', tone: 'warning' },
  unavailable: { label: 'Try later', tone: 'pending' },
  blocked: { label: 'Blocked for now', tone: 'pending' },
  unlisted: { label: 'Unlisted', tone: 'info' },
  opted_out: { label: 'Opted out', tone: 'neutral' },
  terms: { label: 'Terms block', tone: 'neutral' }, // v39 FIX-P (D4): what is wrong with the terms
  closed: { label: 'Closed', tone: 'danger' },
  invalid_link: { label: 'Invalid link', tone: 'danger' },
  rejected: { label: 'Rejected', tone: 'danger' },
};

/** Every badge, in the Reason filter's order (a zod enum's values). */
export const VERIFY_BADGE_KEYS = Object.keys(VERIFY_BADGES) as [VerifyBadgeKey, ...VerifyBadgeKey[]];

/** Where a link is: a company's own site, a job platform TailorIT reads, or a job site it does not read. */
export type VerifyLinkSite = 'company' | 'platform' | 'unsupported';

/** `no_posting`'s badge on each site. */
export const VERIFY_SITE_BADGE: Readonly<Record<VerifyLinkSite, SiteBadgeKey>> = {
  company: 'career_site',
  platform: 'no_job_data',
  unsupported: 'unsupported_site',
};

/**
 * Job sites TailorIT recognises without a board kind (none reads them): their names and registrable domains. A platform
 * that gets a board kind is the registry's from then on (the registry is asked first), so its line here can go.
 */
export const VERIFY_JOB_SITES: ReadonlyArray<{ readonly name: string; readonly domains: readonly string[] }> = [
  { name: 'LinkedIn', domains: ['linkedin.com', 'lnkd.in'] },
  { name: 'Indeed', domains: ['indeed.com'] },
  { name: 'Glassdoor', domains: ['glassdoor.com'] },
  { name: 'ZipRecruiter', domains: ['ziprecruiter.com'] },
  { name: 'Monster', domains: ['monster.com'] },
  { name: 'Dice', domains: ['dice.com'] },
  { name: 'Wellfound', domains: ['wellfound.com', 'angel.co'] },
  { name: 'Built In', domains: ['builtin.com'] },
  { name: 'HiBob', domains: ['hibob.com'] },
  { name: 'Paycor', domains: ['recruitingbypaycor.com'] },
  { name: 'Eightfold', domains: ['eightfold.ai'] },
  // v39 FIX-P (SP v39 FIXES-39 D3; REVIEW39-ux L5): UKG Ready's other host (its entertimeonline.com links are the
  // `ukgready` kind's); its links are read as they were.
  { name: 'UKG Ready', domains: ['saashr.com'] },
];

/** A domain list as a host pattern: the domain itself or any host under it. */
const domainsPattern = (domains: readonly string[]): string | null =>
  domains.length === 0 ? null : `(?:^|\\.)(?:${domains.map((domain) => domain.toLowerCase().replace(/\./g, '\\.')).join('|')})$`;

/** A board's hosts: its own pattern, its lane's (Workday's tenants' myworkday.com) and its domains'. */
const boardPatterns = (board: BoardDescriptor): string[] =>
  [board.hosts, board.lane?.hosts ?? null, domainsPattern(board.domains)].filter((part): part is string => Boolean(part));

const NEVER_READ = new Set<string>(NEVER_READ_BOARD_KINDS);
const BOARDS = (BOARD_DESCRIPTORS as readonly BoardDescriptor[]).filter((board) => boardPatterns(board).length > 0);

/** One pattern of many (each anchored on its own), as JavaScript and PostgreSQL's `~` both read it. */
const anyOf = (patterns: readonly string[]): string => patterns.map((pattern) => `(?:${pattern})`).join('|');

/**
 * The hosts of the job platforms TailorIT reads (every board kind but the never-read ones), and of the job sites it
 * recognises but does not read (the never-read kinds and VERIFY_JOB_SITES): portable patterns (the registry's hosts
 * patterns and domain suffixes), read alike by verifyLinkSite and the API's SQL.
 */
export const VERIFY_PLATFORM_HOST_PATTERN = anyOf(BOARDS.filter((board) => !NEVER_READ.has(board.kind)).flatMap(boardPatterns));
export const VERIFY_UNSUPPORTED_HOST_PATTERN = anyOf([
  ...BOARDS.filter((board) => NEVER_READ.has(board.kind)).flatMap(boardPatterns),
  ...VERIFY_JOB_SITES.map((site) => domainsPattern(site.domains)!),
]);
const PLATFORM_HOSTS = new RegExp(VERIFY_PLATFORM_HOST_PATTERN);
const UNSUPPORTED_HOSTS = new RegExp(VERIFY_UNSUPPORTED_HOST_PATTERN);

// v39 INT: a path board's links live on its companies' own sites (Bullhorn's portal, BoardDescriptor.linkPath): on a host
// no platform or job site claims, a link whose path is one's is that platform's ("Bullhorn · No job data", never "Career
// site"). Read on the whole address in lower case, alike by verifyLinkSite and the API's SQL (as mcp/platform.ts reads it).
/** A path board's addresses on any host, as a portable pattern over a whole address in lower case. */
const linkPathPattern = (linkPath: string): string =>
  `^https?://[^/?#]+(?:/[^?#]*)?${linkPath.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:[/?#]|$)`;
const PATH_BOARDS = (BOARD_DESCRIPTORS as readonly BoardDescriptor[]).filter((board) => board.linkPath && !NEVER_READ.has(board.kind));
/** The addresses of the path boards TailorIT reads (null: none); a never-read path board has no pattern (a test says so). */
export const VERIFY_PLATFORM_PATH_PATTERN: string | null = PATH_BOARDS.length ? anyOf(PATH_BOARDS.map((board) => linkPathPattern(board.linkPath!))) : null;
const PATH_NAMED = PATH_BOARDS.map((board) => ({ name: board.lane?.name ?? board.runLabel ?? board.label, path: new RegExp(linkPathPattern(board.linkPath!)) }));

/** A link's host as the patterns read it (lower case, no trailing dot), or null for no http(s) address. */
function hostOfLink(url: string | null | undefined): string | null {
  const parsed = url ? boardUrlOf(url) : null;
  return parsed ? boardHostOf(parsed) : null;
}

/** Where a host is (see VerifyLinkSite): a platform's host first, then a job site's, else a company's own site. */
export function verifyHostSite(host: string): VerifyLinkSite {
  const name = host.trim().toLowerCase().replace(/\.+$/, '');
  if (PLATFORM_HOSTS.test(name)) return 'platform';
  if (UNSUPPORTED_HOSTS.test(name)) return 'unsupported';
  return 'company';
}

/** Where a link is (a company's own site for anything that is no http(s) address); v39 INT: a path board's by its path. */
export function verifyLinkSite(url: string | null | undefined): VerifyLinkSite {
  const host = hostOfLink(url);
  if (!host) return 'company';
  const site = verifyHostSite(host);
  return site === 'company' && PATH_NAMED.some((named) => named.path.test(url!.toLowerCase())) ? 'platform' : site;
}

/**
 * The names of the known platforms and job sites, each with its hosts, in the order a host is matched: the registry's by
 * its own hosts (a board's exact hosts first: Workday's two kinds), then by its domains, then VERIFY_JOB_SITES'.
 */
const NAMED: ReadonlyArray<{ readonly name: string; readonly hosts: RegExp }> = [
  ...BOARDS.flatMap((board) => (board.hosts ? [{ board, pattern: board.hosts }] : [])),
  ...BOARDS.flatMap((board) => boardPatterns(board).filter((pattern) => pattern !== board.hosts).map((pattern) => ({ board, pattern }))),
].map(({ board, pattern }) => ({ name: board.lane?.name ?? board.runLabel ?? board.label, hosts: new RegExp(pattern) }))
  .concat(VERIFY_JOB_SITES.map((site) => ({ name: site.name, hosts: new RegExp(domainsPattern(site.domains)!) })));

/**
 * The platform's name of a link on a known platform or job site ("Greenhouse", "Workday", "LinkedIn"), else null.
 * v39 INT: a path board's link on a company's own site (Bullhorn's portal) is named by its path when no host names it.
 */
export function verifyPlatformName(url: string | null | undefined): string | null {
  const host = hostOfLink(url);
  if (!host) return null;
  return NAMED.find((entry) => entry.hosts.test(host))?.name ?? PATH_NAMED.find((named) => named.path.test(url!.toLowerCase()))?.name ?? null;
}

/**
 * A reason's badge key on a link's site (`no_posting` by its site; `unreadable_host` is "Unsupported site"). v39 FIX-P
 * (D4): a `no_posting` note whose platform said its board does not exist (`noBoard`) is "No such board".
 */
export function verifyBadgeKeyOf(reason: JobVerifyReason, site: VerifyLinkSite, noBoard = false): VerifyBadgeKey {
  if (reason === 'no_posting') return noBoard ? 'no_board' : VERIFY_SITE_BADGE[site];
  if (reason === 'unreadable_host') return 'unsupported_site';
  return reason;
}

/** A badge as a row draws it. */
export interface VerifyReasonBadge {
  /** The Reason filter's value. */
  key: VerifyBadgeKey;
  /** Its words ("Blocks robots"). */
  label: string;
  tone: VerifyBadgeTone;
  /** The platform's name when the link is on a known platform ("Dover"); absent for a company's own site. */
  platform?: string;
}

/** Why TailorIT could not read `url`, as a badge (see the top). v39 FIX-P (D4): `noBoard`, the note's (see verifyBadgeKeyOf). */
export function verifyReasonBadge(reason: JobVerifyReason, url: string | null | undefined, noBoard = false): VerifyReasonBadge {
  const key = verifyBadgeKeyOf(reason, verifyLinkSite(url), noBoard);
  const platform = verifyPlatformName(url);
  return { key, ...VERIFY_BADGES[key], ...(platform ? { platform } : {}) };
}

/** A badge's words with its platform: "Dover · Blocks robots", or "Career site". */
export function verifyBadgeText(badge: Pick<VerifyReasonBadge, 'label' | 'platform'>): string {
  return badge.platform ? `${badge.platform} · ${badge.label}` : badge.label;
}

/**
 * The SQL of a link's badge key (the API's Reason filter and counts): `reason` and `host` are SQL expressions (a note's
 * reason, its link's host), `params` the two host patterns in the order the SQL's `?`s take them. Only the code's own
 * words are written into the SQL (the reasons and keys are checked to be plain names). v39 INT: with `url` (its link's
 * address), a path board's link on a company's host is the platform's too (VERIFY_PLATFORM_PATH_PATTERN, a third value).
 */
export function verifyBadgeSql(reason: string, host: string, url?: string, noBoard?: string): { sql: string; params: string[] } {
  const plain = (word: string) => {
    if (!/^[a-z_]+$/.test(word)) throw new Error(`Not a plain name: ${word}`);
    return `'${word}'`;
  };
  const hostText = `lower(rtrim(${host}, '.'))`;
  const byPath = url !== undefined && VERIFY_PLATFORM_PATH_PATTERN !== null; // v39 INT
  const bySite =
    `CASE WHEN ${hostText} ~ ? THEN ${plain(VERIFY_SITE_BADGE.platform)} WHEN ${hostText} ~ ? THEN ${plain(VERIFY_SITE_BADGE.unsupported)} ` +
    (byPath ? `WHEN lower(${url}) ~ ? THEN ${plain(VERIFY_SITE_BADGE.platform)} ` : '') +
    `ELSE ${plain(VERIFY_SITE_BADGE.company)} END`;
  // v39 FIX-P (D4): with `noBoard` (an SQL boolean: the note's no_board), a no_posting note of no such board is its badge.
  const noPosting = noBoard !== undefined ? `CASE WHEN ${noBoard} THEN ${plain('no_board')} ELSE ${bySite} END` : bySite;
  return {
    sql: `(CASE ${reason} WHEN 'no_posting' THEN ${noPosting} WHEN 'unreadable_host' THEN ${plain('unsupported_site')} ELSE ${reason} END)`,
    params: [VERIFY_PLATFORM_HOST_PATTERN, VERIFY_UNSUPPORTED_HOST_PATTERN, ...(byPath ? [VERIFY_PLATFORM_PATH_PATTERN!] : [])],
  };
}
