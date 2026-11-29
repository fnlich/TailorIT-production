import { z } from 'zod';
import { BOARD_CONFIG_COMMON, defineBoard } from './define';
import type { BoardUrl } from './types';
import { boardHostOf, boardSegmentsOf, boardUrlOf, configWords } from './url';

// v38 ATS-B: Dayforce job postings (SP v38 REQUEST.md 17, EVIDENCE.md §17; the API's adapters/dayforce.ts). v3.8 read
// them one at a time (a link's page), by the client's namespace.
// v391 DAYFORCE (SP v391 PLAN K-dayforce, the owner's rules of 2026-11-27): a Dayforce job site is a source. A board is one
// client's job site, "{company}/{site}": the client's namespace (clientNamespace, "acme") and the site's code
// (careerSiteCode, "CAREERS"), both kept exactly as written (a site's code repeats across clients: the two are one
// value, the config's `site`, as Oracle's "<host>/<SITE>"). A run reads the site's job feed (the API's adapters/dayforce.ts:
// www.dayforcehcm.com/api/{company}/V1/JobFeeds, one redirect to the client's regional server) and each new job's page
// for its places. A posting's clean link is https://jobs.dayforcehcm.com/{locale}/{company}/{site}/jobs/{id}: the locale
// as the link wrote it, en-US when it names none.

/** Dayforce's candidate host. */
export const DAYFORCE_HOST = 'jobs.dayforcehcm.com';
const LOCALE = /^[A-Za-z]{2,3}-[A-Za-z]{2}$/;
const SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;
export const DAYFORCE_POSTING_ID = /^\d{1,15}$/;
/** v391 DAYFORCE (the owner's rule): a clean link's locale when the link names none. */
export const DAYFORCE_DEFAULT_LOCALE = 'en-US';

/** A posting's page: [<locale>/]<namespace>/<portal>/jobs/<id>, then nothing, /apply or /apply/manualApplication. */
export interface DayforcePosting {
  locale: string | null;
  namespace: string;
  portal: string;
  id: string;
}

/** The posting a link names (its page or its application's steps), with its locale, namespace and portal as written. */
export function dayforcePostingOf(url: BoardUrl): DayforcePosting | null {
  if (boardHostOf(url) !== DAYFORCE_HOST) return null;
  const parts = boardSegmentsOf(url);
  const locale = parts[0] && LOCALE.test(parts[0]) && parts.length >= 5 ? parts.shift()! : null;
  const [namespace, portal, jobs, id, ...tail] = parts;
  if (!namespace || !portal || !SEGMENT.test(namespace) || !SEGMENT.test(portal) || jobs !== 'jobs' || !id || !DAYFORCE_POSTING_ID.test(id)) return null;
  const apply = tail.length === 0 || (tail[0] === 'apply' && (tail.length === 1 || (tail.length === 2 && tail[1] === 'manualApplication')));
  return apply ? { locale, namespace, portal, id } : null;
}

/**
 * A posting's clean link: https://jobs.dayforcehcm.com/<locale>/<namespace>/<portal>/jobs/<id> (REQUEST.md 17). v391
 * DAYFORCE (the owner's rule): the locale as the link wrote it, en-US when it wrote none.
 */
export const dayforcePostingUrl = (posting: DayforcePosting) =>
  `https://${DAYFORCE_HOST}/${posting.locale ?? DAYFORCE_DEFAULT_LOCALE}/${posting.namespace}/${posting.portal}/jobs/${posting.id}`;

// v391 DAYFORCE -------------------------------------------------------------------------------------- a client's job site

/** One client's job site: its company (the client's namespace) and its site's code, both as written. */
export interface DayforceSite {
  company: string;
  site: string;
}

/**
 * The site a job site's path names ([<locale>/]<company>/<site>, then nothing, /jobs, or a posting's page and its
 * application's steps); null for any other path.
 */
function siteOfParts(parts: readonly string[]): DayforceSite | null {
  // A first segment that reads as a locale is one (en-US/<company> names no site).
  const rest = parts[0] && LOCALE.test(parts[0]) ? parts.slice(1) : [...parts];
  const [company, site, jobs, id] = rest;
  if (!company || !site || !SEGMENT.test(company) || !SEGMENT.test(site)) return null;
  if (rest.length === 2) return { company, site };
  if (jobs !== 'jobs') return null;
  return rest.length === 3 || (id !== undefined && DAYFORCE_POSTING_ID.test(id)) ? { company, site } : null;
}

/**
 * The job site a board's name ("{company}/{site}") or any address of it names (a posting, the site's own page); null
 * for none (another host, an address naming no site, a client's namespace alone).
 */
export function dayforceSiteOf(input: string): DayforceSite | null {
  const text = input.trim();
  if (!text) return null;
  const bare = /^([A-Za-z0-9_-]{1,64})\/([A-Za-z0-9_-]{1,64})$/.exec(text);
  if (bare) return { company: bare[1]!, site: bare[2]! };
  const url = boardUrlOf(text);
  if (!url || boardHostOf(url) !== DAYFORCE_HOST) return null;
  return siteOfParts(boardSegmentsOf(url));
}

/** A job site's board name, "{company}/{site}" as written. */
export const dayforceBoardName = (site: DayforceSite) => `${site.company}/${site.site}`;

/** The board a name or an address names, "{company}/{site}"; '' when it names none. */
export function dayforceBoardOf(input: string): string {
  const site = dayforceSiteOf(input);
  return site ? dayforceBoardName(site) : '';
}

/**
 * The job site a source's config names ({ site: "{company}/{site}" }), or null: a source a link made before v3.9.1
 * names its client alone ({ tenant: "<namespace>" }: migration 0080 gave a site to those whose links name one).
 */
export function dayforceSiteOfConfig(config: Record<string, unknown>): DayforceSite | null {
  return typeof config.site === 'string' ? dayforceSiteOf(config.site) : null;
}
// end v391 DAYFORCE

export const DAYFORCE_BOARD = defineBoard({
  kind: 'dayforce',
  // v391 DAYFORCE (SP v391 PLAN K5): a job site's source, no longer one posting's (migration 0080 writes the row's label).
  label: 'Dayforce',
  row: { access: 'structured_data', runs: true, precedence: 4, rawKeepDays: 30 },
  platform: 'dayforce',
  hosts: String.raw`^jobs\.dayforcehcm\.com$`,
  domains: ['dayforcehcm.com'],
  atsKind: 'dayforce',
  // v391 DAYFORCE (PLAN K3): one value names the job site, "{company}/{site}" (a site's code alone repeats across clients).
  configKey: 'site',
  boardWords: 'Dayforce job site',
  configSchema: z.strictObject({ site: z.string().min(1), ...BOARD_CONFIG_COMMON }),
  // The company and the site as written (the owner's rule), compared in any case.
  keepsCase: true,
  boardOf: dayforceBoardOf,
  configOfBoard: (board) => ({ site: dayforceBoardOf(board) || board }),
  hostOf: () => DAYFORCE_HOST,
  boardOfUrl: (url, parts) => {
    const site = boardHostOf(url) === DAYFORCE_HOST ? siteOfParts(parts) : null;
    return site ? dayforceBoardName(site) : null;
  },
  // v38 FIX-A (SP v38 FIXES-38 D4, REVIEW38-beh M12): one request at a time to Dayforce's job sites, at the lanes' pace
  // (LANE_DEFAULT_MIN_INTERVAL_MS), as every v3.8 platform.
  // v391 ROBOTS (SP v391 PLAN R-a, R-j): its job feeds' hosts (www.dayforcehcm.com and the regional <region>-services
  // host it sends a feed's read on to) take the same turns.
  lane: {
    key: 'dayforce.lane',
    label: 'Dayforce (all job sites)',
    name: 'Dayforce',
    hosts: String.raw`^(?:jobs|www|[a-z0-9]+-services)\.dayforcehcm\.com$`, // v391 ROBOTS
  },
  // v391 ROBOTS (SP v391 PLAN R0): a site's job feed (/api/{company}/V1/JobFeeds, the owner's exception) on www.dayforcehcm.com and on the regional server it sends the read on to; its job pages obey robots.txt.
  apiEndpoints: [
    { hosts: String.raw`^www\.dayforcehcm\.com$`, path: String.raw`^/api/[^/]+/V1/JobFeeds$` },
    { hosts: String.raw`^[a-z0-9]+-services\.dayforcehcm\.com$`, path: String.raw`^/api/[^/]+/V1/JobFeeds$` },
  ],
  // REQUEST.md 17: keep the locale, drop the query and the application's steps (the portal is the customer's own). v391
  // DAYFORCE: en-US when the link names no locale.
  cleanLink: (url) => {
    const posting = dayforcePostingOf(url);
    return posting ? dayforcePostingUrl(posting) : null;
  },
  // v391 DAYFORCE (PLAN K3): Add source takes a job site by any page of it (a job's link too) or "{company}/{site}".
  addSource: {
    field: 'site',
    label: 'Dayforce job site',
    hint: 'A job link or any page of the job site: jobs.dayforcehcm.com/<locale>/<company>/<site>.',
    placeholder: 'https://jobs.dayforcehcm.com/en-US/acme/CANDIDATEPORTAL',
    help: "Reads the site's job feed on its schedule, and each new job's page for its places, one request at a time, once BOT_USER_AGENT is set.",
    invalid: 'Enter an address on jobs.dayforcehcm.com that names the company and the site (/acme/CANDIDATEPORTAL).',
    required: "Enter the job site's address.",
    refusal: 'Enter a page of the Dayforce job site: an address on jobs.dayforcehcm.com with the company and the site in it.',
    refusalField: 'Enter an address that names the company and the site.',
    what: 'Dayforce job site',
    inputMode: 'url',
    companyHint: "Dayforce's job feed names the company. Type it to choose it yourself.",
  },
  // v391 DAYFORCE (PLAN K3): Admin › Sources shows the company and the site. v391 FIX-U (SP v391 FIXES-391 D9, ux owner
  // 1): "Reads: Dayforce company <namespace> · Site <code>": the owner's word "company", set apart from the employer's
  // "Company" (the feed's CompanyName) the sheet shows too.
  detail: (config) => {
    const site = dayforceSiteOfConfig(config);
    if (site) return `Dayforce company ${site.company} · Site ${site.site}`;
    const tenant = configWords(config, 'tenant');
    return tenant ? `Dayforce company ${tenant} · Site not named yet: edit the source and add it` : configWords(config, 'site') || null;
  },
  examples: [
    {
      link: 'https://jobs.dayforcehcm.com/en-GB/acmeinsurance/candidateportal/jobs/2468?jr_id=6b0400000000000000000002',
      clean: 'https://jobs.dayforcehcm.com/en-GB/acmeinsurance/candidateportal/jobs/2468',
      board: 'acmeinsurance',
      externalId: '2468',
      found: 'acmeinsurance/candidateportal',
    },
    {
      link: 'https://jobs.dayforcehcm.com/en-US/globex/CAREERS/jobs/1357/apply/manualApplication?applicationSource=Manual',
      clean: 'https://jobs.dayforcehcm.com/en-US/globex/CAREERS/jobs/1357',
      board: 'globex',
      externalId: '1357',
      found: 'globex/CAREERS',
    },
    // v391 DAYFORCE: a link with no locale is cleaned to en-US; a tracking mark goes.
    {
      link: 'https://jobs.dayforcehcm.com/northwindtraders/NWTCorporateCareers/jobs/10501?source=LinkedIn',
      clean: 'https://jobs.dayforcehcm.com/en-US/northwindtraders/NWTCorporateCareers/jobs/10501',
      board: 'northwindtraders',
      externalId: '10501',
      found: 'northwindtraders/NWTCorporateCareers',
    },
  ],
});
