import { z } from 'zod';
import { BOARD_CONFIG_COMMON, defineBoard } from './define';
import type { BoardUrl } from './types';
import { boardHostOf, boardUrlOf, configText, configWords } from './url';

// v39 BULL (SP v39 PLAN P "Bullhorn OSCP"; REQUEST.md: "wp-content(https://<company>/wp-content/plugins/bullhorn-oscp/
// #/jobs/9559, …/bullhorn-oscp/?jr_id=…#/jobs/188)"; EVIDENCE.md §C3): Bullhorn's open-source Career Portal, which a
// staffing company serves from its own WordPress site, at <site>/<folders>/wp-content/plugins/bullhorn-oscp/. The page is
// a script-drawn shell: it loads ./app.json (the company's corpToken, its swimlane, a port, its companyName), then asks
// Bullhorn's public REST host public-rest<swimlane>.bullhornstaffing.com for its jobs. A job lives only in the fragment
// (#/jobs/<id>, which browsers never send), so its link is recognised by its PATH on ANY host (`linkPath`), never by a
// host: no host is Bullhorn's alone (`hosts` null), and the lane names Bullhorn's REST hosts.
//
// A board is one portal: its `site`, https://<host><folders>/wp-content/plugins/bullhorn-oscp/ (the host in lower case,
// the folders as written, the trailing slash kept). Its clean job link is <site>#/jobs/<id> (the query before `#`, such
// as jr_id, dropped; the fragment's route kept; @tailorit/shared jobs/identity.ts linkKey keeps the job's id, so two jobs
// of one portal never share a key). The API's part (apps/api/src/features/ingest/boards/bullhorn.ts) reads app.json and
// the REST host (its settings validated: only public-rest<N>.bullhornstaffing.com on 443).

/** Bullhorn's public REST hosts, one per swimlane (public-rest44.bullhornstaffing.com): the lane's hosts. */
export const BULLHORN_REST_HOSTS = String.raw`^public-rest\d{1,3}\.bullhornstaffing\.com$`;
const BULLHORN_REST_HOST = new RegExp(BULLHORN_REST_HOSTS);

/** The plugin's folder in a WordPress site's path, in lower case: every portal link holds it (`linkPath`). */
export const BULLHORN_PLUGIN_PATH = '/wp-content/plugins/bullhorn-oscp';

/**
 * A portal's path: the site's own folders first (WordPress in a sub-folder: at most 8, each as written), then the plugin's
 * folder, and its index page, its settings file or nothing after it (any case for the plugin's part).
 */
const PORTAL_PATH = /^((?:\/[A-Za-z0-9._~%-]{1,100}){0,8}?)\/wp-content\/plugins\/bullhorn-oscp\/?(?:index\.html?|app\.json)?$/i;
/** A job's route in the portal's fragment: #/jobs/<id>, a word step after it ("/apply") and a query of its own allowed. */
const JOB_ROUTE = /^#\/jobs\/([1-9]\d{0,11})(?:\/[A-Za-z-]{1,20})?\/?(?:\?.*)?$/;
/** A portal's host: a dotted DNS name whose last label is letters (never an IP address or a one-label name). */
const SITE_HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
/** The longest site TailorIT keeps (a board name's limit). */
const SITE_MAX = 300;

/** A company's Bullhorn portal an address is on: its site, its host, and the job its fragment names (null for none). */
export interface BullhornPortal {
  site: string;
  host: string;
  id: string | null;
}

/**
 * The portal an address is on (see the top), or null for any other address: another path, a port of its own, an IP
 * address, or one of Bullhorn's own REST hosts.
 */
export function bullhornPortalOf(url: BoardUrl): BullhornPortal | null {
  if (url.port !== '') return null;
  const host = boardHostOf(url);
  if (!SITE_HOST.test(host) || BULLHORN_REST_HOST.test(host)) return null;
  const path = PORTAL_PATH.exec(url.pathname);
  if (!path) return null;
  const site = `https://${host}${path[1]}${BULLHORN_PLUGIN_PATH}/`;
  if (site.length > SITE_MAX) return null;
  const id = url.hash ? (JOB_ROUTE.exec(url.hash)?.[1] ?? null) : null;
  return { site, host, id };
}

/** A job's clean link on a portal: the portal's site (its slash kept), then the job's route. */
export const bullhornPostingLink = (site: string, id: string): string => `${site}#/jobs/${id}`;

/**
 * The portal a typed address names, as its site (Add source, an import's link, discovery): the portal's address, a job's
 * link on it or its settings file; '' for anything else (a bare host names no portal: WordPress may sit in a folder).
 */
export function bullhornSite(input: string): string {
  const text = input.trim();
  if (!text.toLowerCase().includes(BULLHORN_PLUGIN_PATH)) return '';
  const url = boardUrlOf(text);
  return url ? (bullhornPortalOf(url)?.site ?? '') : '';
}

/** Add source's check under the field (the web's): the portal a typed address names, or null. */
export const bullhornSiteOfTyped = (input: string): string | null => bullhornSite(input) || null;

/** A source's portal (its config's `site`), or null when it names none. */
export function bullhornPortalOfConfig(config: Record<string, unknown>): BullhornPortal | null {
  const site = configText(config, 'site');
  const url = site ? boardUrlOf(site) : null;
  const portal = url ? bullhornPortalOf(url) : null;
  return portal && portal.site === site ? portal : null;
}

/** A corpToken as Bullhorn names a company (app.json's service.corpToken): letters and digits, at most 20. */
export const BULLHORN_CORP_TOKEN = /^[A-Za-z0-9]{1,20}$/;
/** A swimlane (app.json's service.swimlane): its REST host's number. */
export const BULLHORN_SWIMLANE = /^\d{1,3}$/;

/** The portal's address without its scheme and the plugin's folder: "harborline-talent.dev/careers". */
function portalWords(site: string): string {
  return site.replace(/^https:\/\//, '').replace(/\/wp-content\/plugins\/bullhorn-oscp\/$/, '');
}

export const BULLHORN_BOARD = defineBoard({
  kind: 'bullhorn',
  label: 'Bullhorn',
  row: { access: 'public_api', runs: true, precedence: 4, rawKeepDays: 30 },
  platform: 'bullhorn',
  // A portal lives on its company's own site: no host is Bullhorn's alone (its links are recognised by their path).
  hosts: null,
  domains: ['bullhornstaffing.com'],
  configKey: 'site',
  boardWords: 'Bullhorn portal',
  configSchema: z.strictObject({
    site: z.string().min(1),
    // Learned from the portal's app.json by a run (Admin › Sources shows them); the reads always ask app.json again.
    corpToken: z.string().regex(BULLHORN_CORP_TOKEN).optional(),
    swimlane: z.string().regex(BULLHORN_SWIMLANE).optional(),
    ...BOARD_CONFIG_COMMON,
  }),
  // The site's folders keep their case (a site's path may be case-sensitive).
  keepsCase: true,
  linkPath: BULLHORN_PLUGIN_PATH,
  boardOf: bullhornSite,
  configOfBoard: (board) => ({ site: board }),
  hostOf: (config) => bullhornPortalOfConfig(config)?.host ?? null,
  boardOfUrl: (url) => bullhornPortalOf(url)?.site ?? null,
  parseLink: (url) => {
    const portal = bullhornPortalOf(url);
    return portal?.id ? { board: portal.site, externalId: portal.id, canonical: [bullhornPostingLink(portal.site, portal.id)] } : null;
  },
  cleanLink: (url) => {
    const portal = bullhornPortalOf(url);
    return portal?.id ? bullhornPostingLink(portal.site, portal.id) : null;
  },
  // Every portal asks Bullhorn's REST hosts: one request at a time to all of them.
  lane: {
    key: 'bullhorn.lane',
    label: 'Bullhorn (all portals)',
    name: 'Bullhorn',
    hosts: BULLHORN_REST_HOSTS,
  },
  addSource: {
    field: 'site',
    label: 'Bullhorn portal address',
    hint: "The portal's address on the company's site (…/wp-content/plugins/bullhorn-oscp/), or a job's link on it.",
    placeholder: 'https://www.example.com/wp-content/plugins/bullhorn-oscp/',
    help: "Reads the portal's open jobs from Bullhorn's public job API on its schedule, one request at a time, once BOT_USER_AGENT is set.",
    invalid: 'Enter an address with /wp-content/plugins/bullhorn-oscp/ in it.',
    required: "Enter the Bullhorn portal's address.",
    refusal: "Enter the portal's address on the company's site (…/wp-content/plugins/bullhorn-oscp/), or a job's link on it.",
    refusalField: 'Enter an address with /wp-content/plugins/bullhorn-oscp/ in it.',
    what: 'Bullhorn portal',
    inputMode: 'url',
    boardOfInput: bullhornSiteOfTyped,
  },
  // A new source is named by its company when one is known, else by its portal's address.
  sourceName: (board) => `Bullhorn portal ${portalWords(board)}`,
  detail: (config) => {
    const site = configWords(config, 'site');
    if (!site) return null;
    const corp = configWords(config, 'corpToken');
    return `Portal ${portalWords(site)}${corp ? ` (corp ${corp})` : ''}`;
  },
  // v391 ROBOTS (SP v391 PLAN R0): Bullhorn's public REST API (a portal's open jobs, one job); the portal's own site obeys robots.txt.
  apiEndpoints: [{ hosts: String.raw`^public-rest\d{1,3}\.bullhornstaffing\.com$`, path: String.raw`^/rest-services/[^/]+/(?:search/JobOrder|query/JobBoardPost)$` }],
  examples: [
    {
      link: 'https://www.northwind-staffing.dev/wp-content/plugins/bullhorn-oscp/?jr_id=6af7a6088242286400647607#/jobs/188',
      clean: 'https://www.northwind-staffing.dev/wp-content/plugins/bullhorn-oscp/#/jobs/188',
      board: 'https://www.northwind-staffing.dev/wp-content/plugins/bullhorn-oscp/',
      externalId: '188',
      found: 'https://www.northwind-staffing.dev/wp-content/plugins/bullhorn-oscp/',
    },
    {
      link: 'https://harborline-talent.dev/Careers/wp-content/plugins/bullhorn-oscp/#/jobs/9559',
      clean: 'https://harborline-talent.dev/Careers/wp-content/plugins/bullhorn-oscp/#/jobs/9559',
      board: 'https://harborline-talent.dev/Careers/wp-content/plugins/bullhorn-oscp/',
      externalId: '9559',
      found: 'https://harborline-talent.dev/Careers/wp-content/plugins/bullhorn-oscp/',
    },
    {
      link: 'http://Harborline-Talent.dev/wp-content/plugins/bullhorn-oscp/index.html?utm_source=newsletter#/jobs/77/apply',
      clean: 'https://harborline-talent.dev/wp-content/plugins/bullhorn-oscp/#/jobs/77',
      board: 'https://harborline-talent.dev/wp-content/plugins/bullhorn-oscp/',
      externalId: '77',
      found: 'https://harborline-talent.dev/wp-content/plugins/bullhorn-oscp/',
    },
    {
      // The portal's list (no job): its board, no posting.
      link: 'https://www.northwind-staffing.dev/wp-content/plugins/bullhorn-oscp/#/jobs',
      clean: 'https://www.northwind-staffing.dev/wp-content/plugins/bullhorn-oscp#/jobs',
      board: null,
      externalId: null,
      found: 'https://www.northwind-staffing.dev/wp-content/plugins/bullhorn-oscp/',
    },
  ],
});
