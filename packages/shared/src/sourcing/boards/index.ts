import { ADP_BOARD } from './adp'; // v38 ATS-B
import { ASHBY_BOARD } from './ashby';
import { AVATURE_BOARD } from './avature'; // v38 ATS-C
import { BAMBOOHR_BOARD } from './bamboohr';
import { BREEZY_BOARD } from './breezy';
import { BULLHORN_BOARD } from './bullhorn'; // v39 BULL
import { CAREER_SITE_BOARD } from './career-site';
import { CAREERPLUG_BOARD } from './careerplug'; // v39 ATS
import { CLEARCOMPANY_BOARD } from './clearcompany'; // v39 ATS
import { DAYFORCE_BOARD } from './dayforce'; // v38 ATS-B
import { DOVER_BOARD } from './dover'; // v39 ATS
import { EIGHTFOLD_BOARD } from './eightfold'; // v391 MORE-A
import { GEM_BOARD } from './gem'; // v38 ATS-A
import { GREENHOUSE_BOARD } from './greenhouse';
import { HIBOB_BOARD } from './hibob'; // v391 MORE-A
import { HIREOLOGY_BOARD } from './hireology'; // v391 MORE-B
import { ICIMS_BOARD } from './icims';
import { ISOLVEDHIRE_BOARD } from './isolvedhire'; // v391 MORE-B
import { JAZZHR_BOARD } from './jazzhr'; // v39 ATS
import { JIBE_BOARD } from './jibe'; // v391 MORE-B
import { JOBDIVA_BOARD } from './jobdiva'; // v38 ATS-D
import { JOBVITE_BOARD } from './jobvite'; // v38 ATS-C
import { JOIN_BOARD } from './join'; // v38 ATS-B
import { LEVER_BOARD } from './lever';
import { ORACLE_BOARD } from './oracle'; // v38 ATS-B
import { PAYCOM_BOARD } from './paycom'; // v38 ATS-C
import { PAYLOCITY_BOARD } from './paylocity'; // v38 ATS-C
import { PERSONIO_BOARD } from './personio';
import { PHENOM_BOARD } from './phenom'; // v38 ATS-D
import { PINPOINT_BOARD } from './pinpoint'; // v38 ATS-A
import { RECRUITEE_BOARD } from './recruitee';
import { RECRUITERFLOW_BOARD } from './recruiterflow'; // v38 ATS-B
import { RIPPLING_BOARD } from './rippling'; // v38 ATS-A
import { SMARTRECRUITERS_BOARD } from './smartrecruiters'; // v38 ATS-C
import { SUCCESSFACTORS_BOARD } from './successfactors'; // v38 ATS-D
import { TALEO_BOARD } from './taleo'; // v38 ATS-C
import { TALEOBE_BOARD } from './taleobe'; // v391 MORE-A
import { TEAMTAILOR_BOARD } from './teamtailor'; // v38 ATS-A
import type { BoardDescriptor, BoardLane, BoardNeverReadReason, BoardUrl } from './types'; // v391 ROBOTS: BoardNeverReadReason
import { UKG_BOARD } from './ukg'; // v38 ATS-D
import { UKGREADY_BOARD } from './ukgready'; // v39 ATS
import { boardHostOf, boardSegmentsOf, boardUrlOf } from './url';
import { WORKABLE_BOARD } from './workable';
import { WORKABLE_JOBS_BOARD } from './workable-jobs'; // v39 WORK
import { WORKDAY_BOARD } from './workday';
import { WORKDAY_SITE_BOARD } from './workday-site';
import { ZOHO_RECRUIT_BOARD } from './zoho-recruit'; // v38 ATS-B

// v38 FRAME (SP v38 PLAN A1): the board registry's shared part. One line per board kind, in this order (the order every
// list derived from it keeps: Admin's kind filters and Add source, the API's lists). A new platform adds its file and
// its line here (and its API part's line: apps/api/src/features/ingest/boards/index.ts). See docs/DEVELOPMENT.md "How to
// add a board kind".

export const BOARD_DESCRIPTORS = [
  GREENHOUSE_BOARD,
  LEVER_BOARD,
  ASHBY_BOARD,
  WORKABLE_BOARD,
  WORKDAY_BOARD,
  WORKDAY_SITE_BOARD,
  PERSONIO_BOARD,
  RECRUITEE_BOARD,
  BREEZY_BOARD,
  BAMBOOHR_BOARD,
  ICIMS_BOARD,
  CAREER_SITE_BOARD,
  // v38 <ID>: a wave-2 platform's line goes here.
  GEM_BOARD, // v38 ATS-A
  PINPOINT_BOARD, // v38 ATS-A
  RIPPLING_BOARD, // v38 ATS-A
  TEAMTAILOR_BOARD, // v38 ATS-A
  ORACLE_BOARD, // v38 ATS-B
  ADP_BOARD, // v38 ATS-B
  ZOHO_RECRUIT_BOARD, // v38 ATS-B
  JOIN_BOARD, // v38 ATS-B
  RECRUITERFLOW_BOARD, // v38 ATS-B
  DAYFORCE_BOARD, // v38 ATS-B
  SMARTRECRUITERS_BOARD, // v38 ATS-C
  JOBVITE_BOARD, // v38 ATS-C
  TALEO_BOARD, // v38 ATS-C
  AVATURE_BOARD, // v38 ATS-C
  PAYLOCITY_BOARD, // v38 ATS-C
  PAYCOM_BOARD, // v38 ATS-C
  UKG_BOARD, // v38 ATS-D
  SUCCESSFACTORS_BOARD, // v38 ATS-D
  PHENOM_BOARD, // v38 ATS-D
  JOBDIVA_BOARD, // v38 ATS-D
  WORKABLE_JOBS_BOARD, // v39 WORK
  CAREERPLUG_BOARD, // v39 ATS
  JAZZHR_BOARD, // v39 ATS
  DOVER_BOARD, // v39 ATS
  CLEARCOMPANY_BOARD, // v39 ATS
  UKGREADY_BOARD, // v39 ATS
  BULLHORN_BOARD, // v39 BULL
  HIBOB_BOARD, // v391 MORE-A
  EIGHTFOLD_BOARD, // v391 MORE-A
  TALEOBE_BOARD, // v391 MORE-A
  JIBE_BOARD, // v391 MORE-B
  ISOLVEDHIRE_BOARD, // v391 MORE-B
  HIREOLOGY_BOARD, // v391 MORE-B
] as const;

/** A board kind (a source kind with a descriptor). */
export type BoardSourceKind = (typeof BOARD_DESCRIPTORS)[number]['kind'];

/** Every board kind, in the registry's order. */
export const BOARD_SOURCE_KINDS: readonly BoardSourceKind[] = BOARD_DESCRIPTORS.map((board) => board.kind);

const BY_KIND: ReadonlyMap<string, BoardDescriptor> = new Map(BOARD_DESCRIPTORS.map((board) => [board.kind, board as BoardDescriptor]));

/**
 * Boards a test registered (registerBoardForTest): a test-only platform proves the plumbing a new platform plugs into (the
 * link reader, the clean link, the board an address names). Product boards are BOARD_DESCRIPTORS' lines, only.
 */
const TEST_BOARDS: BoardDescriptor[] = [];

/** Every board the lookups read: the registry's, then a test's. */
const lookupBoards = (): readonly BoardDescriptor[] =>
  TEST_BOARDS.length === 0 ? (BOARD_DESCRIPTORS as readonly BoardDescriptor[]) : [...(BOARD_DESCRIPTORS as readonly BoardDescriptor[]), ...TEST_BOARDS];

/**
 * Registers one more board until the answer is called. For tests only (as ingest/hosts.ts registerLaneForTest): the lists
 * derived at load (the kinds, labels, lanes) never hold it; the lookups below do.
 */
export function registerBoardForTest(board: BoardDescriptor): () => void {
  if (BY_KIND.has(board.kind) || TEST_BOARDS.some((known) => known.kind === board.kind)) throw new Error(`The board ${board.kind} is registered already.`);
  TEST_BOARDS.push(board);
  return () => {
    const at = TEST_BOARDS.indexOf(board);
    if (at >= 0) TEST_BOARDS.splice(at, 1);
  };
}

/** The descriptor of a board kind, or null for any other kind (a feed, an import, a page...). */
export function boardDescriptorOf(kind: string): BoardDescriptor | null {
  return BY_KIND.get(kind) ?? TEST_BOARDS.find((board) => board.kind === kind) ?? null;
}

/** Whether a kind is a board kind. */
export const isBoardSourceKind = (kind: string): kind is BoardSourceKind => BY_KIND.has(kind);

const HOST_PATTERNS = new Map<string, RegExp>();
/** A host pattern, compiled once. */
export function boardHostPattern(pattern: string): RegExp {
  let compiled = HOST_PATTERNS.get(pattern);
  if (!compiled) {
    compiled = new RegExp(pattern);
    HOST_PATTERNS.set(pattern, compiled);
  }
  return compiled;
}

/**
 * The board kind whose hosts a host is (lower case, a trailing dot allowed), the first in the registry's order: the link
 * reader's (`parseLink`), the clean link's and discovery's career-site check's. Null for a host no platform claims.
 */
export function boardDescriptorOfHost(host: string): BoardDescriptor | null {
  const name = host.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.+$/, '');
  if (!name) return null;
  for (const board of lookupBoards()) {
    if (board.hosts !== null && boardHostPattern(board.hosts).test(name)) return board;
  }
  return null;
}

// v39 BULL: a board kind whose links live on any host, recognised by their path (BoardDescriptor.linkPath: Bullhorn's
// career portal on a company's WordPress site).
/** The board kinds whose links are recognised by their path on any host, in the registry's order (a test's too). */
const pathBoards = (): readonly BoardDescriptor[] => lookupBoards().filter((board) => board.linkPath);

/** Whether an address's text holds a path board's path (a cheap test before the address is parsed). */
export function linkHasBoardPath(address: string): boolean {
  const boards = pathBoards();
  if (boards.length === 0) return false;
  const text = address.toLowerCase();
  return boards.some((board) => text.includes(board.linkPath!));
}

/**
 * The board kind whose links an address's path names on any host (BoardDescriptor.linkPath, its parseLink or boardOfUrl
 * reading it), the first in the registry's order; null for any other address. The link reader asks it when no kind
 * claims the address's host (boardDescriptorOfHost).
 */
export function boardDescriptorOfPath(url: BoardUrl): BoardDescriptor | null {
  const path = url.pathname.toLowerCase();
  for (const board of pathBoards()) {
    if (!path.includes(board.linkPath!)) continue;
    if (board.parseLink?.(url) || board.boardOfUrl?.(url, boardSegmentsOf(url))) return board;
  }
  return null;
}
// end v39 BULL

/**
 * A board's name as candidates and sources keep it (discovery's candidateName for a board kind): normalised by its kind,
 * at most 300 characters, lower case unless its kind keeps the case; null for none.
 */
export function boardNameFor(board: BoardDescriptor, raw: string): string | null {
  const normalized = board.boardOf(raw);
  if (!normalized || normalized.length > 300) return null;
  return board.keepsCase ? normalized : normalized.toLowerCase();
}

/** The board an address names (a posting's or a board's page on a board kind's host), as kept; null for none. */
export function boardOfAddress(address: string): { kind: BoardSourceKind; name: string } | null {
  const url = boardUrlOf(address);
  if (!url) return null;
  const parts = boardSegmentsOf(url);
  for (const board of lookupBoards()) {
    const raw = board.boardOfUrl?.(url, parts);
    if (!raw) continue;
    const name = boardNameFor(board, raw);
    return name ? { kind: board.kind as BoardSourceKind, name } : null;
  }
  return null;
}

// v38 FIX-APP (REVIEW38-ux L3, L13, L12)
/**
 * The platforms TailorIT recognises but never reads (the API's descriptors' `posting.unreadable`: SAP SuccessFactors'
 * robots.txt, Phenom's and JobDiva's bot checks): a job of theirs is its adder's for good (no Retry read), and no source
 * of theirs is ever listed. The API's conformance test (v38-fixapp-names) pins this list against its descriptors.
 * v391 ROBOTS (SP v391 PLAN R-g): derived from the descriptors' `neverRead` (the one rule: a kind leaves it by its own
 * descriptor), in the registry's order.
 */
export const NEVER_READ_BOARD_KINDS: readonly BoardSourceKind[] = (BOARD_DESCRIPTORS as readonly BoardDescriptor[])
  .filter((board) => board.neverRead !== undefined)
  .map((board) => board.kind as BoardSourceKind);

/** v391 ROBOTS (R-g): why a board kind is never read (its descriptor's `neverRead`), or null for a kind TailorIT reads. */
export function neverReadReasonOf(kind: string): BoardNeverReadReason | null {
  return boardDescriptorOf(kind)?.neverRead ?? null;
}

/** Whether a link is on a platform TailorIT never reads (NEVER_READ_BOARD_KINDS); false for anything else. */
export function isNeverReadLink(address: string | null | undefined): boolean {
  return neverReadReasonOfLink(address) !== null;
}

/**
 * v392 ROBOTS2 (SP v392 PLAN R-f): why a link's platform is never read (its descriptor's `neverRead`: ClearCompany's
 * `no_posting`, Phenom's `bot_check`), or null for a link TailorIT reads or no link. A link's can't-read note with this
 * reason is lasting (no Retry read).
 */
export function neverReadReasonOfLink(address: string | null | undefined): BoardNeverReadReason | null {
  const url = address ? boardUrlOf(address) : null;
  return (url ? boardDescriptorOfHost(boardHostOf(url))?.neverRead : undefined) ?? null;
}

/** The longest source name (job_sources.name, Add source's). */
const SOURCE_NAME_MAX = 100;

/**
 * A new source's name (Add source's default, a link read's, discovery's, an import's): the board, as before; for a kind
 * whose board is an id (`sourceName`: ADP, Paycom) its company when one is known, else the kind's words.
 */
export function sourceNameOf(kind: string, board: string, companyName?: string | null): string {
  const named = boardDescriptorOf(kind)?.sourceName;
  if (!named) return board;
  const company = typeof companyName === 'string' ? companyName.replace(/\s+/g, ' ').trim().slice(0, SOURCE_NAME_MAX).trim() : '';
  return company || named(board).slice(0, SOURCE_NAME_MAX);
}
// end v38 FIX-APP

/** The board kinds with a clean link of their own (none: every link keeps the generic canonical form). */
const CLEANING_BOARDS = (BOARD_DESCRIPTORS as readonly BoardDescriptor[]).filter((board) => board.cleanLink && board.hosts);
/** v39 BULL: the path boards with a clean link of their own (Bullhorn's portal). */
const PATH_CLEANING_BOARDS = (BOARD_DESCRIPTORS as readonly BoardDescriptor[]).filter((board) => board.cleanLink && board.linkPath);

/**
 * The clean form of a canonical link (SP v38 PLAN A2): its platform's cleanLink, or the link as it is. jobs/canonical.ts
 * canonicalJobUrl and identity.ts linkKey read it, so a platform's clean link is what jobs store and dedupe on.
 */
export function cleanBoardLink(canonical: string): string {
  if (CLEANING_BOARDS.length === 0 && TEST_BOARDS.length === 0 && PATH_CLEANING_BOARDS.length === 0) return canonical; // v39 BULL
  const url = boardUrlOf(canonical);
  if (!url) return canonical;
  // v39 BULL: on a host no kind claims, a path board's clean link (Bullhorn's portal on a company's site).
  const board = boardDescriptorOfHost(boardHostOf(url)) ?? boardDescriptorOfPath(url);
  return board?.cleanLink?.(url) ?? canonical;
}

/** v39 BULL: whether an address may have a path board's clean link (its path's text holds one's linkPath). */
export const pathHasCleanLinks = (address: string): boolean => linkHasBoardPath(address);

/** Whether the board kind of this host cleans its links (a cheap test before the clean link is worked out). */
export function hostHasCleanLinks(host: string): boolean {
  if (CLEANING_BOARDS.length === 0 && TEST_BOARDS.length === 0) return false;
  return Boolean(boardDescriptorOfHost(host)?.cleanLink);
}

// v39 GH (SP v39 PLAN G6)
/** The address a clean link is keyed by (its platform's keyLink: Greenhouse's embed form, its board page), or the link. */
export function boardKeyLink(clean: string): string {
  const url = boardUrlOf(clean);
  if (!url) return clean;
  return boardDescriptorOfHost(boardHostOf(url))?.keyLink?.(url) ?? clean;
}

/** The parameters ("<name>=<value>") a canonical link's platform names its posting by (linkParameters), for the shared form. */
export function boardLinkParameters(canonical: string): ReadonlySet<string> {
  const url = boardUrlOf(canonical);
  const board = url ? boardDescriptorOfHost(boardHostOf(url)) : undefined;
  return new Set(url && board?.linkParameters ? (board.linkParameters(url) ?? []) : []);
}
// end v39 GH

/** A lane as the registry gives it: its hosts and the kinds that declare it. */
export interface RegisteredBoardLane extends BoardLane {
  readonly hosts: string;
  readonly kinds: readonly BoardSourceKind[];
}

/** Every platform lane, once per key, in the registry's order (the first kind to declare it gives its words). */
export const BOARD_LANES: readonly RegisteredBoardLane[] = (() => {
  const lanes = new Map<string, { lane: BoardLane; hosts: string; kinds: BoardSourceKind[] }>();
  for (const board of BOARD_DESCRIPTORS as readonly BoardDescriptor[]) {
    if (!board.lane) continue;
    const known = lanes.get(board.lane.key);
    if (known) known.kinds.push(board.kind as BoardSourceKind);
    else lanes.set(board.lane.key, { lane: board.lane, hosts: board.lane.hosts ?? board.hosts!, kinds: [board.kind as BoardSourceKind] });
  }
  return [...lanes.values()].map(({ lane, hosts, kinds }) => Object.freeze({ ...lane, hosts, kinds: Object.freeze(kinds) }));
})();

/** The registrable domains of every board kind's hosts (a page there is no career site). */
export const BOARD_DOMAINS: readonly string[] = [...new Set((BOARD_DESCRIPTORS as readonly BoardDescriptor[]).flatMap((board) => board.domains))];

// v391 ROBOTS (SP v391 PLAN R0, R-a) and v392 ROBOTS2 (SP v392 PLAN R-a, R-b; the owner, 2026-11-29: "you don't need to
// rely on robots.txt for all ats platform", "so you should not rely on robots.txt for ats platforms(job description
// fetch, job list fetch, check if it is closed, ...)") ----------------------------------------------------- robots policy
//
// TailorIT asks no robots.txt before any request to a job platform's own host (isPlatformHost): a host a board kind's
// `hosts` names, its lane's `hosts`, or one of its `apiEndpoints`' hosts; never its `domains` (a company's own domain is
// no platform's host). Workday is one. For every purpose: runs (lists, sitemaps, pages, __NEXT_DATA__), a posting's
// read, the closed checks (the daily ones, the extension's reports, Retry read), Add job and the link queue, imports,
// discovery's checks and Test, the extension's reports and adds. A company's own site, a career site on a company's
// domain, the company page that embeds a board, a Bullhorn portal's pages (a company's site), Common Crawl, refdata,
// logos and the feeds (Himalayas, Jobicy, USAJOBS: no board kinds) still ask it. The API asks this rule in ONE place
// (core/http/robots-exemptions.ts robotsAppliesTo: the ingest client's robots hook, every request and every redirect
// hop, and the site reader). Pacing (lanes), the bot user agent, opt-outs, the terms gate, every hold on a 401, 403, 429
// or bot check, no cookie sent back, and the never-read platforms still apply.

/** v392 ROBOTS2 (SP v392 PLAN R-c): whether a board kind lives on hosts of its own, a job platform's (not career_site's or Bullhorn's portals'). */
export const isPlatformBoard = (board: Pick<BoardDescriptor, 'hosts'>): boolean => board.hosts !== null;

/**
 * v392 ROBOTS2 (SP v392 PLAN R-c): the board kinds on a job platform's own hosts (isPlatformBoard), in the registry's
 * order: no read of theirs asks robots.txt, so their sources' robots.txt verdict is `not_applicable` (the API's
 * NO_ROBOTS_KINDS; migration 0085 wrote it on the rows of before). career_site and bullhorn (a company's own site) keep
 * their verdicts.
 */
export const PLATFORM_BOARD_KINDS: readonly BoardSourceKind[] = (BOARD_DESCRIPTORS as readonly BoardDescriptor[])
  .filter(isPlatformBoard)
  .map((board) => board.kind as BoardSourceKind);

/** v392 ROBOTS2 (R-a): the host patterns of `boards`: each one's hosts, its lane's hosts and its API endpoints' hosts, once each. */
export function platformHostPatternsOf(boards: readonly BoardDescriptor[]): string[] {
  const patterns = boards.flatMap((board) => [board.hosts, board.lane?.hosts ?? null, ...(board.apiEndpoints ?? []).map((api) => api.hosts ?? board.hosts)]);
  return [...new Set(patterns.filter((pattern): pattern is string => typeof pattern === 'string'))];
}

/**
 * v392 ROBOTS2 (SP v392 PLAN R-a): every job platform's hosts (platformHostPatternsOf over the registry) as one portable
 * pattern, read alike by JavaScript and PostgreSQL's `~` (each anchored on its own).
 */
export const PLATFORM_HOST_PATTERN: string = platformHostPatternsOf(BOARD_DESCRIPTORS as readonly BoardDescriptor[])
  .map((pattern) => `(?:${pattern})`)
  .join('|');
const PLATFORM_HOSTS = new RegExp(PLATFORM_HOST_PATTERN);

/**
 * v392 ROBOTS2 (SP v392 PLAN R-a): whether a host (any case, a port or a trailing dot allowed) is a job platform's own
 * (see above): no request to it asks robots.txt. A test's board too. False for a company's host, a career site's, the
 * services' and an empty one.
 */
export function isPlatformHost(host: string): boolean {
  const name = host.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.+$/, '');
  if (!name) return false;
  if (TEST_BOARDS.length === 0) return PLATFORM_HOSTS.test(name);
  return platformHostPatternsOf(lookupBoards()).some((pattern) => boardHostPattern(pattern).test(name));
}

/** One job data API endpoint, as the registry declares it (isPlatformApiRequest). */
export interface PlatformApiEndpoint {
  /** The board kind that declares it. */
  readonly kind: string;
  /** Its portable host pattern, its portable path pattern, and its required query parameters (all of them; none: any query). */
  readonly hosts: string;
  readonly path: string;
  readonly query: readonly string[]; // v391 FIX-S (D6): several, all required
}

/**
 * Whether a board kind reads its API alone (`readsApiOnly`: its runs and its postings' reads). v392 ROBOTS2 (R-b): a
 * description (Admin's words); no longer the robots.txt verdict's rule (isPlatformBoard is).
 */
export const isApiOnlyBoard = (board: Pick<BoardDescriptor, 'readsApiOnly'>): boolean => board.readsApiOnly === true;

/** The board kinds that read their API alone (isApiOnlyBoard), in the registry's order (migration 0077 named v3.9.0's). */
export const API_ONLY_BOARD_KINDS: readonly BoardSourceKind[] = (BOARD_DESCRIPTORS as readonly BoardDescriptor[])
  .filter(isApiOnlyBoard)
  .map((board) => board.kind as BoardSourceKind);

/** The API endpoints of `boards`. */
function apiEndpointsOf(boards: readonly BoardDescriptor[]): PlatformApiEndpoint[] {
  return boards.flatMap((board) =>
    (board.apiEndpoints ?? []).map((api) => ({ kind: board.kind, hosts: api.hosts ?? board.hosts!, path: api.path, query: [...(api.query ?? [])] })), // v391 FIX-S (D6)
  );
}

const REGISTRY_ENDPOINTS = apiEndpointsOf(BOARD_DESCRIPTORS as readonly BoardDescriptor[]);

/** The registry's job data API endpoints, in its order (the conformance test reads them). */
export const PLATFORM_API_ENDPOINTS: readonly PlatformApiEndpoint[] = Object.freeze(REGISTRY_ENDPOINTS.map((entry) => Object.freeze(entry)));

/**
 * Whether a query (`?a=1&b=2`, or without its `?`) carries the parameter `<name>=<value>`, its name and its value each as
 * written or decoded. v391 FIX-S (D6; REVIEW391-beh L1): a name and a value decoded apart, so an encoded `=` (the
 * parameter `resultType%3DXML`, a name with no value) is not `resultType=XML`.
 */
function queryCarries(search: string, parameter: string): boolean {
  const decode = (text: string) => {
    try {
      return decodeURIComponent(text.replace(/\+/g, ' '));
    } catch {
      return text;
    }
  };
  const at = parameter.indexOf('=');
  const [name, value] = [parameter.slice(0, at), parameter.slice(at + 1)];
  return search
    .replace(/^\?/, '')
    .split('&')
    .some((pair) => {
      const split = pair.indexOf('=');
      if (split < 0) return false;
      return decode(pair.slice(0, split)) === name && decode(pair.slice(split + 1)) === value;
    });
}

/** The endpoints a host's requests may be (any case, a port or a trailing dot allowed). */
function endpointsOfHost(host: string): PlatformApiEndpoint[] {
  const name = host.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.+$/, '');
  if (!name) return [];
  const endpoints = TEST_BOARDS.length === 0 ? REGISTRY_ENDPOINTS : apiEndpointsOf(lookupBoards());
  return endpoints.filter((entry) => boardHostPattern(entry.hosts).test(name));
}

/**
 * Whether a request (its host, its path as the URL writes it, its query) is one to a job platform's job data API (an
 * endpoint a descriptor declares). v392 ROBOTS2 (R-b): a description (the conformance tests, Admin's words); the robots
 * policy asks isPlatformHost.
 */
export function isPlatformApiRequest(host: string, path: string, search = ''): boolean {
  // v391 FIX-S (D6): every required parameter (SuccessFactors' list names two; a job page's form carries one at most).
  return endpointsOfHost(host).some((entry) => boardHostPattern(entry.path).test(path) && entry.query.every((parameter) => queryCarries(search, parameter)));
}

/** The API endpoints on a host. */
export const apiEndpointsOfHost = (host: string): readonly PlatformApiEndpoint[] => endpointsOfHost(host);
// v392 ROBOTS2 (R-b): laneObeysRobots and laneHasApiEndpoints are gone (no lane obeys robots.txt).
// end v391 ROBOTS

export type { BoardUrl };
export * from './types';
export { BOARD_CONFIG_COMMON, defineBoard, isPortableHostPattern } from './define';
export { boardHostOf, boardSegmentsOf, boardUrlOf, configWords, hostOfTyped, tenantLabelOf, tenantLabelOfHost } from './url';
export { feedCompanyOf } from './feeds';
export { ASHBY_BOARD, ashbyBoard } from './ashby';
export { BAMBOOHR_BOARD, BAMBOOHR_OWN_LABELS, bamboohrCompany, bamboohrCompanyOfTyped } from './bamboohr';
export { BREEZY_BOARD, breezyCompany, breezyCompanyOfTyped } from './breezy'; // v38 ATS-A: breezyCompanyOfTyped
export { CAREER_SITE_BOARD } from './career-site';
export { GEM_API_HOST, GEM_BOARD, GEM_JOBS_HOST, gemBoard, gemPostLink } from './gem'; // v38 ATS-A
export { GREENHOUSE_BOARD, greenhouseEmbedKeyLink, greenhouseEmbedParameters, greenhouseEmbedPostingLink, greenhouseEmbedUrl, greenhouseToken } from './greenhouse'; // v39 GH: the embed helpers
export { ICIMS_BOARD, ICIMS_BOARD_HOST, ICIMS_SERVICE_HOST, icimsBoardOf, icimsBoardOfTyped, icimsHostOf, isIcimsBoardHost } from './icims';
export { LEVER_BOARD, leverRegionOf, leverSite } from './lever';
export { PERSONIO_BOARD, personioBoardName, personioCompany } from './personio';
export { PINPOINT_BOARD, pinpointCompany, pinpointCompanyOfTyped } from './pinpoint'; // v38 ATS-A
export { RECRUITEE_BOARD, recruiteeCompany, recruiteeCompanyOfTyped, recruiteeOfferOf } from './recruitee'; // v38 ATS-A: the last two
export { RIPPLING_API_HOST, RIPPLING_ATS_HOST, RIPPLING_BOARD, ripplingBoard, ripplingPostingLink } from './rippling'; // v38 ATS-A
export { TEAMTAILOR_BOARD, teamtailorCompany, teamtailorCompanyOfTyped } from './teamtailor'; // v38 ATS-A
export { WORKABLE_BOARD, workableAccount } from './workable';
export { isWorkdayHost, WORKDAY_BOARD, WORKDAY_HOSTS, WORKDAY_LANE, workdayTenant } from './workday';
export { WORKDAY_SITE_BOARD, workdaySiteConfig, workdaySiteName, workdaySiteOfAddress } from './workday-site';
export { WORKDAY_LIST_STOPS_AT, workdayListWarningWords } from './workday-site'; // v392 FIX-T (DT3): Admin › Sources' warning
// v38 ATS-B: Oracle Recruiting Cloud, ADP Workforce Now, Zoho Recruit, Join.com, Recruiterflow, Dayforce.
export { ADP_BOARD, ADP_DEFAULT_CC_ID, ADP_GUEST_PAGE, ADP_HOST, ADP_JOB_ID, adpBoardName, adpBoardOf, adpCenterOf, adpCenterOfConfig, adpPostingOf, adpPostingUrl, type AdpCenter } from './adp';
export { DAYFORCE_BOARD, DAYFORCE_DEFAULT_LOCALE, DAYFORCE_HOST, DAYFORCE_POSTING_ID, dayforceBoardName, dayforceBoardOf, dayforcePostingOf, dayforcePostingUrl, dayforceSiteOf, dayforceSiteOfConfig, type DayforcePosting, type DayforceSite } from './dayforce'; // v391 DAYFORCE: the job site's helpers
export { JOIN_BOARD, JOIN_HOST, joinCompanyOf, joinJobOf, joinJobUrl } from './join';
export { isOracleHost, ORACLE_BOARD, ORACLE_HOSTS, ORACLE_POSTING_ID, oracleBoardOf, oraclePostingOf, oraclePostingUrl, oracleSiteOf, oracleSiteOfConfig, type OracleSite } from './oracle';
export { RECRUITERFLOW_BOARD, RECRUITERFLOW_HOST, RECRUITERFLOW_JOB_ID, recruiterflowCompanyOf, recruiterflowJobOf, recruiterflowJobUrl } from './recruiterflow';
export { isZohoRecruitHost, ZOHO_JOB_ID, ZOHO_RECRUIT_BOARD, ZOHO_RECRUIT_HOSTS, ZOHO_RECRUIT_PORTAL, zohoRecruitHostOf, zohoRecruitJobOf, zohoRecruitJobUrl } from './zoho-recruit';
// v38 ATS-C
export {
  SMARTRECRUITERS_API_HOST, // v391 SR
  SMARTRECRUITERS_BOARD,
  SMARTRECRUITERS_HOST,
  SMARTRECRUITERS_POSTING_ID, // v391 SR
  SMARTRECRUITERS_UUID, // v391 SR
  smartRecruitersCompany,
  smartRecruitersJobUrl, // v391 SR
  smartRecruitersLinkOf,
  type SmartRecruitersLink,
} from './smartrecruiters';
export { JOBVITE_BOARD, JOBVITE_HOST, jobviteCompany, jobviteLinkOf } from './jobvite';
export { TALEO_BOARD, TALEO_HOSTS, taleoLinkOf, taleoTenant } from './taleo';
export { AVATURE_BOARD, AVATURE_HOSTS, avatureHostOf, avatureLinkOf, avatureSite } from './avature';
export { PAYLOCITY_BOARD, PAYLOCITY_HOST, paylocityBoard, paylocityBoardUrl, paylocityDetailsUrl, paylocityLinkOf } from './paylocity';
export { PAYCOM_BOARD, PAYCOM_HOST, paycomClientKey, paycomJobUrl, paycomLinkOf } from './paycom';
// v38 ATS-D
export { UKG_BOARD, ukgPostingOf, ukgPostingUrl, ukgTenant } from './ukg';
export {
  isSuccessFactorsHost, // v391 NPLAT
  SUCCESSFACTORS_BOARD,
  successFactorsBoardOf, // v391 NPLAT
  successFactorsCompany,
  successFactorsJobUrl, // v391 NPLAT
  successFactorsPostingOf,
  successFactorsSiteOf, // v391 NPLAT
  successFactorsSiteOfConfig, // v391 NPLAT
  type SuccessFactorsSite, // v391 NPLAT
} from './successfactors';
export { PHENOM_BOARD, phenomPostingOf, phenomTenant } from './phenom';
export { JOBDIVA_BOARD, jobDivaPortalKey, jobDivaPostingOf } from './jobdiva';
// v39 WORK
export {
  WORKABLE_JOBS_BOARD,
  WORKABLE_JOBS_HOST,
  workableJobsCompanyOf,
  workableJobsCompanyUrl,
  workableJobsViewOf,
  workableJobsViewUrl,
  workableViewId,
  workableViewIdOfUuid,
} from './workable-jobs';
// v39 ATS
export { CAREERPLUG_BOARD, careerplugCompany, careerplugCompanyOfTyped, careerplugJobUrl, careerplugPostingOf } from './careerplug';
export { JAZZHR_BOARD, jazzhrBoardUrl, jazzhrCompany, jazzhrCompanyOfTyped, jazzhrJobUrl, jazzhrPostingOf } from './jazzhr';
export { DOVER_BOARD, doverCompany, doverJobUrl, doverPostingOf } from './dover';
export { DOVER_API_HOST, doverClientId } from './dover'; // v391 DOVER
export { DOVER_CLIENT_ID_FROM, doverLearntWords, type DoverClientIdFrom } from './dover'; // v391 FIX-S (D4)
export { CLEARCOMPANY_BOARD, clearCompanyJobUrl, clearCompanyName, clearCompanyPostingOf } from './clearcompany';
export {
  isUkgReadyHost, // v391 NPLAT
  UKGREADY_BOARD,
  ukgReadyBoardOf, // v391 NPLAT
  ukgReadyCompany,
  ukgReadyJobUrl,
  ukgReadyPostingOf,
  ukgReadySiteOf, // v391 NPLAT
  ukgReadySiteOfConfig, // v391 NPLAT
  type UkgReadySite, // v391 NPLAT
} from './ukgready';
// v39 BULL
export {
  BULLHORN_BOARD,
  BULLHORN_CORP_TOKEN,
  BULLHORN_PLUGIN_PATH,
  BULLHORN_REST_HOSTS,
  BULLHORN_SWIMLANE,
  bullhornPortalOf,
  bullhornPortalOfConfig,
  bullhornPostingLink,
  bullhornSite,
  bullhornSiteOfTyped,
  type BullhornPortal,
} from './bullhorn';
// v391 MORE-A
export { HIBOB_BOARD, HIBOB_HOSTS, hibobCompany, hibobCompanyOfTyped, hibobJobUrl, hibobPostingOf } from './hibob';
export { EIGHTFOLD_BOARD, EIGHTFOLD_HOSTS, EIGHTFOLD_POSTING_ID, eightfoldCompany, eightfoldCompanyOfTyped, eightfoldJobUrl, eightfoldPostingOf } from './eightfold';
export {
  TALEOBE_BOARD,
  TALEOBE_HOSTS,
  TALEOBE_POSTING_ID,
  taleobeBoardName,
  taleobeBoardOf,
  taleobeJobUrl,
  taleobeListUrl,
  taleobePostingOf,
  taleobeSiteOfBoard,
  type TaleobeSite,
} from './taleobe';
// end v391 MORE-A
// v391 MORE-B
export { JIBE_BOARD, jibeCompany, jibeCompanyOfTyped, jibeJobUrl, jibePostingOf } from './jibe';
export { ISOLVEDHIRE_BOARD, isolvedHireBoardUrl, isolvedHireJobUrl, isolvedHirePostingOf, isolvedHireSite, isolvedHireSiteOfTyped } from './isolvedhire';
export { HIREOLOGY_BOARD, HIREOLOGY_HOST, hireologyBoardUrl, hireologyCompany, hireologyCompanyOfTyped, hireologyJobUrl, hireologyPostingOf } from './hireology';
// end v391 MORE-B
