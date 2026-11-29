import {
  boardUrlOf,
  DAYFORCE_BOARD,
  DAYFORCE_POSTING_ID,
  dayforceBoardName,
  dayforcePostingOf,
  dayforcePostingUrl,
  dayforceSiteOf,
  dayforceSiteOfConfig,
  type DayforceSite,
} from '@tailorit/shared/sourcing';
import { str } from '../adapters/common';
import {
  dayforceAdapter,
  dayforceFeedCompanyOf,
  dayforceFeedPosting,
  dayforceFeedUrl,
  readDayforceFeed,
  readDayforcePosting,
  withDayforcePage,
  type DayforceFeed,
} from '../adapters/dayforce';
import { IngestHttpError } from '../http';
import { RobotsRefusal } from '../robots';
import { IngestError } from '../types';
import { readSharedFeed } from './feed-cache';
import { configString } from './read-json';
import type { ApiBoardDescriptor, PostingRef } from './types';

// v38 ATS-B: Dayforce's API part (its shared part: @tailorit/shared/sourcing DAYFORCE_BOARD). v3.8 read a link to a posting
// (jobs.dayforcehcm.com/[<locale>/]<namespace>/<portal>/jobs/<id>) from its page's Next.js data alone, and kept it under
// its client's source (made off, by Add job). 404, Dayforce's own "not found" page or a past expiry: closed.
// v391 DAYFORCE (SP v391 PLAN K-dayforce, "Wave-2 settlements" 2): a client's job site ("{company}/{site}") is a source
// that runs (adapters/dayforce.ts: its job feed, then new jobs' pages for their places), and every read of one posting
// (a link, an import, the link queue, the extension, a re-check) reads API first: the site's job feed, through the
// read's feed cache (keyed `dayforce:<company>/<site>`, so the links of one site read it once), finds the job (its
// title, plain-text description, pay and company), and its page gives its places; a job the feed does not list (an
// empty feed is no sign) is read from its page alone, which says whether it is gone. A feed that fails is "try later"
// (the page is never read in its place).

/**
 * v391 DAYFORCE (SP v391 PLAN K-dayforce, R-l): a Dayforce source's recorded terms note (job_sources.terms_note, at most
 * 1,000 characters). Migration 0080 writes it over v3.8's note on the sources made before.
 */
export const DAYFORCE_TERMS_NOTE =
  "2026-11-27: the owner asked TailorIT to read Dayforce job sites, API first. Checked that day: a site's job feed " +
  '(www.dayforcehcm.com/api/<company>/V1/JobFeeds?internalJobBoardCode=<site>&includeActivePostingOnly=true) answers ' +
  "a redirect to the client's regional server (<region>-services.dayforcehcm.com, same path and query), whose JSON " +
  "lists the site's open jobs with their text, pay and company; both hosts' robots.txt disallow every robot, and the " +
  "owner named this path, and that one redirect, as an exception. A job's page on jobs.dayforcehcm.com (no robots.txt " +
  'rules) gives its places. Conditions: one request at a time to all of Dayforce, with the bot user agent ' +
  '(BOT_USER_AGENT); one redirect at most, to a regional server only; a job page only for a new job (at most ' +
  'DAYFORCE_READS_PER_RUN a run), a job the feed does not list, or a re-check; a job closes only when its page is ' +
  "gone; no cookie is sent back; the client's mailbox is never read or stored.";

/** Whether two job sites are one (Dayforce's codes are compared in any case; each is kept as written). */
const sameSite = (a: DayforceSite, b: DayforceSite) => a.company.toLowerCase() === b.company.toLowerCase() && a.site.toLowerCase() === b.site.toLowerCase();

/** A ref's job site ("{company}/{site}"), or IngestError. */
function siteOfRef(ref: PostingRef): DayforceSite {
  const site = dayforceSiteOf(ref.board);
  if (!site) throw new IngestError("TailorIT does not know this Dayforce posting's job site.");
  return site;
}

/** The posting's own page: the ref's link when it names this posting on this site (its locale as written, else en-US); null for none. */
function ownPageOf(ref: PostingRef, site: DayforceSite): string | null {
  const page = ref.page ? boardUrlOf(ref.page) : null;
  const own = page ? dayforcePostingOf(page) : null;
  return own && own.id === ref.externalId && sameSite({ company: own.namespace, site: own.portal }, site) ? dayforcePostingUrl(own) : null;
}

export const DAYFORCE: ApiBoardDescriptor<'dayforce'> = {
  board: DAYFORCE_BOARD,
  adapter: dayforceAdapter,
  readKind: 'feed_read',
  terms: { status: 'allowed_with_conditions', url: null, note: DAYFORCE_TERMS_NOTE },
  // Its sources have no robots.txt verdict: the feed is the platform's API (no robots.txt), and each job page's read asks
  // robots.txt itself (the ingest client), as Workday's one-posting kind's do; a verdict judged on the pages would stop
  // the feed's reads too. v391 DAYFORCE: kept for a kind that runs.
  noRobots: true,
  transferKeys: ['site'], // v391 DAYFORCE
  importable: true, // v391 DAYFORCE
  posting: {
    // By its job site, its id and its job's own link. v391 DAYFORCE: the site as the job's own link writes it when it is
    // the source's in another case; a source a link made before v3.9.1 names its client alone ({ tenant }): the job's own
    // link names the site, when it is that client's.
    refOf: ({ source, sourceJobId, jobUrl }) => {
      if (!DAYFORCE_POSTING_ID.test(sourceJobId)) return null;
      const url = jobUrl ? boardUrlOf(jobUrl) : null;
      const own = url ? dayforcePostingOf(url) : null;
      const ownSite = own && own.id === sourceJobId ? { company: own.namespace, site: own.portal } : null;
      const kept = dayforceSiteOfConfig(source.config);
      const tenant = configString(source.config, 'tenant').trim().toLowerCase();
      const site = kept ? (ownSite && sameSite(ownSite, kept) ? ownSite : kept) : ownSite && tenant && ownSite.company.toLowerCase() === tenant ? ownSite : null;
      return site ? { kind: 'dayforce', board: dayforceBoardName(site), externalId: sourceJobId, region: 'global', page: jobUrl } : null;
    },
    // v391 DAYFORCE: parseAtsUrl's board is the client's namespace alone; the source's is the link's job site.
    refOfLink: (read) => {
      const url = boardUrlOf(read.url);
      const posting = url ? dayforcePostingOf(url) : null;
      return read.board && posting && posting.id === read.externalId
        ? {
            kind: 'dayforce',
            board: dayforceBoardName({ company: posting.namespace, site: posting.portal }),
            externalId: read.externalId,
            region: 'global',
            page: dayforcePostingUrl(posting),
          }
        : null;
    },
    apiUrl: (ref) => dayforceFeedUrl(siteOfRef(ref)),
    // Named by the source's companyName, else by the feed's CompanyName (a job it does not list: the feed's one employer,
    // else its site's correspondence name; v38 FIX-APP D1: never the client's namespace).
    read: async (http, ref, options) => {
      const site = siteOfRef(ref);
      const now = (options.now ?? (() => new Date()))();
      let feed: DayforceFeed;
      try {
        feed = await readSharedFeed<DayforceFeed>(options, `dayforce:${dayforceBoardName(site).toLowerCase()}`, (signal) => readDayforceFeed(http, site, signal));
      } catch (error) {
        // The feed is the site's resource: its 404 says nothing of this posting (try later, never closed).
        if (error instanceof IngestHttpError && (error.status === 404 || error.status === 410)) return { found: false, unreadable: 'unavailable' };
        throw error;
      }
      const named = str(options.config?.companyName);
      const own = ownPageOf(ref, site);
      const job = feed.jobs.get(ref.externalId);
      if (job) {
        // The link's own clean link (its locale as written: the owner's rule), else the feed's.
        const listed = { ...dayforceFeedPosting(job, named ?? job.companyName ?? ''), ...(own ? { url: own } : {}) };
        let read;
        try {
          read = await readDayforcePosting(http, own ?? job.url, ref.externalId, { namespace: site.company, companyName: listed.company.name || null, signal: options.signal, now });
        } catch (error) {
          // robots.txt refuses its page: the feed's job, with no places.
          if (error instanceof RobotsRefusal && error.reason === 'disallowed') return { found: true, raw: listed, company: { name: job.companyName } };
          throw error;
        }
        if (!read.found) return { found: false };
        return { found: true, raw: withDayforcePage(listed, read.raw), company: { name: job.companyName, logoUrl: read.company?.logoUrl ?? null } };
      }
      if (!own) throw new IngestError("TailorIT does not know this Dayforce posting's page.");
      const read = await readDayforcePosting(http, own, ref.externalId, { namespace: site.company, companyName: named ?? dayforceFeedCompanyOf(feed), signal: options.signal, now });
      return read.found ? { found: true, raw: read.raw, ...(read.company ? { company: read.company } : {}) } : { found: false };
    },
  },
};
