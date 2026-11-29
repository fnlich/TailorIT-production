import { z } from 'zod';
import { BOARD_CONFIG_COMMON, defineBoard } from './define';
import type { BoardUrl } from './types';
import { boardHostOf, boardSegmentsOf, boardUrlOf, configWords } from './url';

// v391 MORE-A (SP v391 PLAN M-e, M-g; EVIDENCE-3 §9): a company's Taleo Business Edition careers site (Oracle's Taleo for
// small companies; another product than Taleo Enterprise, the `taleo` kind, whose hosts exclude it). One careers website
// is <cluster>.tbe.taleo.net/<cluster><NN>/ats/careers/v2/... with ?org=<ORG>&cws=<n> (the company's account, as written,
// and its careers website's number): its list is searchResults?org=&cws= (server HTML: one row per job, a plain GET),
// a posting's page viewRequisition?org=&cws=&rid=<id> (server HTML with a schema.org JobPosting); its Apply button's page
// applyRequisition names the same posting. A posting's clean link is its viewRequisition page with org, cws and rid only
// (in the canonical form's order: cws, org, rid). An org this cluster path doesn't serve answers a redirect to Taleo's
// dispatcher (and an unknown one on to a login page): never followed, it is no such board. Taleo's other pages (the
// dispatcher, its logins, the recruiters' /ats/ pages) are no posting. The board is "<host>/<cluster><NN>/<ORG>/<cws>",
// its org's case kept. Its platform is Taleo's (`taleo`: the board alias 'taleo:<board>'). The API's adapters/taleobe.ts
// reads it.

/** A cluster's host, <cluster>.tbe.taleo.net (letters: phg, chp...); never the static files' host. */
export const TALEOBE_HOSTS = String.raw`^(?!static)[a-z]{2,8}\.tbe\.taleo\.net$`;
const TALEOBE_HOST = new RegExp(TALEOBE_HOSTS);
/** The cluster's path segment (<cluster><NN>: phg04). */
const CLUSTER = /^[a-z]{2,8}\d{1,3}$/;
const ORG = /^[A-Za-z0-9_-]{1,40}$/;
const CWS = /^\d{1,6}$/;
/** A posting's id (rid): digits. */
export const TALEOBE_POSTING_ID = /^\d{1,12}$/;
/** A careers website's pages that name it (the list, a new search, a posting, its Apply page). */
const SITE_PAGES: ReadonlySet<string> = new Set(['searchResults', 'jobSearch', 'viewRequisition', 'applyRequisition']);
/** The pages that name one posting in their rid. */
const POSTING_PAGES: ReadonlySet<string> = new Set(['viewRequisition', 'applyRequisition']);
/** A board as kept: "<host>/<cluster><NN>/<ORG>/<cws>". */
const BOARD = /^([a-z]{2,8}\.tbe\.taleo\.net)\/([a-z]{2,8}\d{1,3})\/([A-Za-z0-9_-]{1,40})\/(\d{1,6})$/;

/** A careers website on Taleo Business Edition: its host, cluster path, org (as written) and number. */
export interface TaleobeSite {
  host: string;
  cluster: string;
  org: string;
  cws: string;
}

/** The one value of a query parameter, or null when it is absent or given more than once. */
function onlyValue(url: BoardUrl, name: string): string | null {
  const values = [...url.searchParams].filter(([key]) => key === name).map(([, value]) => value);
  return values.length === 1 ? values[0]! : null;
}

/** A careers website's board name ("phg.tbe.taleo.net/phg04/ACME/40"). */
export const taleobeBoardName = (site: TaleobeSite) => `${site.host}/${site.cluster}/${site.org}/${site.cws}`;

/** The careers website a board name names, or null. */
export function taleobeSiteOfBoard(board: string): TaleobeSite | null {
  const match = BOARD.exec(board.trim());
  if (!match) return null;
  const host = match[1]!.toLowerCase();
  return TALEOBE_HOST.test(host) ? { host, cluster: match[2]!.toLowerCase(), org: match[3]!, cws: match[4]! } : null;
}

/** The careers website and page an address on a cluster's host names: /<cluster>/ats/careers/v2/<page>?org=&cws= (or the older jobSearch.jsp). */
function sitePageOf(url: BoardUrl): { site: TaleobeSite; page: string } | null {
  const host = boardHostOf(url);
  if (!TALEOBE_HOST.test(host)) return null;
  const parts = boardSegmentsOf(url);
  const cluster = parts[0]?.toLowerCase() ?? '';
  if (!CLUSTER.test(cluster) || parts[1] !== 'ats' || parts[2] !== 'careers') return null;
  let page: string | null = null;
  if (parts.length === 5 && parts[3] === 'v2' && SITE_PAGES.has(parts[4]!)) page = parts[4]!;
  else if (parts.length === 4 && parts[3] === 'jobSearch.jsp') page = 'jobSearch';
  const org = onlyValue(url, 'org');
  const cws = onlyValue(url, 'cws');
  if (page === null || org === null || cws === null || !ORG.test(org) || !CWS.test(cws)) return null;
  return { site: { host, cluster, org, cws }, page };
}

/** The careers website an address names (any of its pages) or a board name names, as its board; '' for none. */
export function taleobeBoardOf(input: string): string {
  const text = input.trim();
  const named = taleobeSiteOfBoard(text);
  if (named) return taleobeBoardName(named);
  const url = boardUrlOf(text);
  const read = url ? sitePageOf(url) : null;
  return read ? taleobeBoardName(read.site) : '';
}

/** A careers website's list (its search results, every job). */
export const taleobeListUrl = (site: TaleobeSite) =>
  `https://${site.host}/${site.cluster}/ats/careers/v2/searchResults?org=${encodeURIComponent(site.org)}&cws=${site.cws}`;
/** A posting's clean link: its page with cws, org and rid (the canonical form's order). */
export const taleobeJobUrl = (site: TaleobeSite, rid: string) =>
  `https://${site.host}/${site.cluster}/ats/careers/v2/viewRequisition?cws=${site.cws}&org=${encodeURIComponent(site.org)}&rid=${rid}`;

/** The posting an address names (its page or its Apply page): its careers website and rid; else null. */
export function taleobePostingOf(url: BoardUrl): { site: TaleobeSite; rid: string } | null {
  const read = sitePageOf(url);
  if (!read || !POSTING_PAGES.has(read.page)) return null;
  const rid = onlyValue(url, 'rid');
  return rid !== null && TALEOBE_POSTING_ID.test(rid) ? { site: read.site, rid } : null;
}

export const TALEOBE_BOARD = defineBoard({
  kind: 'taleobe',
  label: 'Taleo Business Edition',
  row: { access: 'structured_data', runs: true, precedence: 4, rawKeepDays: 30 },
  platform: 'taleo',
  hosts: TALEOBE_HOSTS,
  domains: ['taleo.net'],
  configKey: 'site',
  boardWords: 'Taleo Business Edition careers site',
  configSchema: z.strictObject({ site: z.string().min(1), ...BOARD_CONFIG_COMMON }),
  keepsCase: true,
  boardOf: taleobeBoardOf,
  configOfBoard: (board) => ({ site: board }),
  hostOf: (config) => (typeof config.site === 'string' ? (taleobeSiteOfBoard(taleobeBoardOf(config.site))?.host ?? null) : null),
  boardOfUrl: (url) => {
    const read = sitePageOf(url);
    return read ? taleobeBoardName(read.site) : null;
  },
  parseLink: (url) => {
    const posting = taleobePostingOf(url);
    return posting ? { board: taleobeBoardName(posting.site), externalId: posting.rid, canonical: [taleobeJobUrl(posting.site, posting.rid)] } : null;
  },
  // A posting's page and its Apply page clean to the page with cws, org and rid alone (no tracking, no other parameter).
  cleanLink: (url) => {
    const posting = taleobePostingOf(url);
    return posting ? taleobeJobUrl(posting.site, posting.rid) : null;
  },
  // Every company's careers site is on Oracle's Taleo Business Edition servers: one request at a time to all of them.
  lane: { key: 'taleobe.lane', label: 'Taleo Business Edition (all companies)', name: 'Taleo Business Edition' },
  addSource: {
    field: 'site',
    label: 'Taleo Business Edition careers page',
    hint: "Its job list's address (…/ats/careers/v2/searchResults?org=…&cws=…), or one job's link.",
    placeholder: 'https://phx.tbe.taleo.net/phx01/ats/careers/v2/searchResults?org=ACME&cws=1',
    help: "Reads the careers site's job list and each new job's page on its schedule, one request at a time, once BOT_USER_AGENT is set.",
    invalid: 'Paste an address on <cluster>.tbe.taleo.net that names org= and cws=.',
    required: "Paste the careers site's job list address or one job's link.",
    refusal: 'Paste a Taleo Business Edition careers page: an address on <cluster>.tbe.taleo.net with org= and cws=.',
    refusalField: 'Paste an address on <cluster>.tbe.taleo.net with org= and cws=.',
    what: 'Taleo Business Edition careers site',
    inputMode: 'url',
  },
  detail: (config) => {
    const site = taleobeSiteOfBoard(configWords(config, 'site'));
    return site ? `Account ${site.org}, careers site ${site.cws} (${site.host}/${site.cluster})` : null;
  },
  examples: [
    {
      // A posting's page as people paste it (TBE's own order, a board's tracking mark).
      link: 'https://chp.tbe.taleo.net/chp02/ats/careers/v2/viewRequisition?org=ACMEROBOTICS&cws=3&rid=2741&utm_source=LinkedIn',
      clean: 'https://chp.tbe.taleo.net/chp02/ats/careers/v2/viewRequisition?cws=3&org=ACMEROBOTICS&rid=2741',
      board: 'chp.tbe.taleo.net/chp02/ACMEROBOTICS/3',
      externalId: '2741',
      found: 'chp.tbe.taleo.net/chp02/ACMEROBOTICS/3',
    },
    {
      // Its Apply page names the same posting.
      link: 'https://chp.tbe.taleo.net/chp02/ats/careers/v2/applyRequisition?org=ACMEROBOTICS&cws=3&rid=2742',
      clean: 'https://chp.tbe.taleo.net/chp02/ats/careers/v2/viewRequisition?cws=3&org=ACMEROBOTICS&rid=2742',
      board: 'chp.tbe.taleo.net/chp02/ACMEROBOTICS/3',
      externalId: '2742',
      found: 'chp.tbe.taleo.net/chp02/ACMEROBOTICS/3',
    },
    {
      // The careers site's list: its board, no posting.
      link: 'https://chp.tbe.taleo.net/chp02/ats/careers/v2/searchResults?org=ACMEROBOTICS&cws=3',
      clean: 'https://chp.tbe.taleo.net/chp02/ats/careers/v2/searchResults?cws=3&org=ACMEROBOTICS',
      board: null,
      externalId: null,
      found: 'chp.tbe.taleo.net/chp02/ACMEROBOTICS/3',
    },
  ],
});
