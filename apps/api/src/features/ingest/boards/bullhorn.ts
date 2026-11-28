import { BULLHORN_BOARD, boardUrlOf, bullhornPortalOf, bullhornPortalOfConfig, type BullhornPortal } from '@tailorit/shared/sourcing';
import { isSiteHost } from '../../job-reviews/hosts';
import {
  bullhornAdapter,
  bullhornCompanyFacts,
  BullhornSettingsError, // v39 FIX-P (D3, D4)
  bullhornCompanyNameOf,
  bullhornPosting,
  readBullhornJob,
  readBullhornSettings,
  type BullhornSettings,
} from '../adapters/bullhorn';
import { str } from '../adapters/common';
import { IngestError } from '../types';
import { readSharedFeed } from './feed-cache';
import type { ApiBoardDescriptor, PostingRef } from './types';

// v39 BULL (SP v39 PLAN P "Bullhorn OSCP"; EVIDENCE.md §C3): a company's Bullhorn career portal, the API's part (its shared
// part: @tailorit/shared/sourcing BULLHORN_BOARD; its reads: adapters/bullhorn.ts). A job's link
// (<site>/…/wp-content/plugins/bullhorn-oscp/[?query]#/jobs/<id>, on the company's own site) is recognised by its path
// (the link reader's boardDescriptorOfPath) and read here on every path a link takes (Add job, the extension, MCP,
// imports, the link queue, Retry read: jobs/add/board-link.ts): the portal's app.json (through the feed cache: once per
// portal for a run, reused briefly by links), then its job from Bullhorn's REST host. A board found from a person's link
// is a source made off, waiting for an admin (board-link.ts, today's flow). A site that asked TailorIT not to read it
// (crawl_opt_outs) is refused before this read (jobs/add/page.ts) and by its runs (the adapter).

/** v39 BULL: a Bullhorn source's recorded terms note (a new source's: job_sources.terms_note). */
export const BULLHORN_TERMS_NOTE =
  "2026-11-27: the owner asked TailorIT to read Bullhorn career portals (Bullhorn's open-source Career Portal a company " +
  "serves from its own WordPress site). Checked that day: the portal's settings file (…/wp-content/plugins/bullhorn-oscp/" +
  "app.json) and Bullhorn's public REST host (public-rest<N>.bullhornstaffing.com: query/JobBoardPost, search/JobOrder) " +
  "answer with no key; the company sites' robots.txt allows the plugin's folder and the REST host has none (404). " +
  'Conditions: one request at a time to all of Bullhorn (its lane), with the bot user agent (BOT_USER_AGENT), robots.txt ' +
  "first; the settings validated (only Bullhorn's REST host, on 443, no redirect followed); no cookie ever sent back (the " +
  "REST host sets bot-manager cookies); never the apply form (a POST); a site that opted out is never read.";

/** A portal TailorIT may read: its host a public name (never a local or private one: isSiteHost). */
function readablePortal(portal: BullhornPortal | null): BullhornPortal | null {
  return portal && isSiteHost(portal.host) ? portal : null;
}

/** A job's ref on a portal, or null. */
function postingRef(portal: BullhornPortal | null, id: string | null): PostingRef | null {
  const readable = readablePortal(portal);
  return readable && id && /^[1-9]\d{0,11}$/.test(id) ? { kind: 'bullhorn', board: readable.site, externalId: id, region: 'global' } : null;
}

/** The portal a ref names (its board is the portal's site). */
function portalOfRef(ref: PostingRef): BullhornPortal {
  const url = boardUrlOf(ref.board);
  const portal = readablePortal(url ? bullhornPortalOf(url) : null);
  if (!portal || portal.site !== ref.board) throw new IngestError('This job names no Bullhorn portal TailorIT reads.');
  return portal;
}

export const BULLHORN: ApiBoardDescriptor<'bullhorn'> = {
  board: BULLHORN_BOARD,
  adapter: bullhornAdapter,
  readKind: 'feed_read',
  terms: { status: 'allowed_with_conditions', url: null, note: BULLHORN_TERMS_NOTE },
  transferKeys: ['site'],
  importable: true,
  posting: {
    refOf: ({ source, sourceJobId }) => postingRef(bullhornPortalOfConfig(source.config), sourceJobId),
    refOfLink: (read) => {
      const url = boardUrlOf(read.url);
      const portal = url ? bullhornPortalOf(url) : null;
      return portal && portal.site === read.board ? postingRef(portal, read.externalId) : null;
    },
    // A job: the portal's settings (shared through the read's feed cache), then the job from Bullhorn's REST host.
    read: async (http, ref, options) => {
      const portal = portalOfRef(ref);
      let settings: BullhornSettings;
      try {
        settings = await readSharedFeed<BullhornSettings>(options, `bullhorn:${portal.site}`, (signal) => readBullhornSettings(http, portal, signal));
      } catch (error) {
        // v39 FIX-P (SP v39 FIXES-39 D3, D4): a site with no portal settings TailorIT takes (none there, a redirect away,
        // not JSON, settings it refuses, a site that is not public) has no Bullhorn board: can't read, no such board (its
        // link adds no source; Couldn't verify says "No such board").
        if (error instanceof BullhornSettingsError) return { found: false, unreadable: 'no_posting', noBoard: true };
        throw error;
      }
      const read = await readBullhornJob(http, settings, ref.externalId, options.signal);
      if (read.kind === 'closed') return { found: false };
      if (read.kind === 'unavailable') return { found: false, unreadable: 'unavailable' };
      const raw = bullhornPosting(read.job, settings, bullhornCompanyNameOf(settings, str(options.config?.companyName)));
      if (!raw) throw new IngestError("Bullhorn's job has no title.");
      return { found: true, raw, company: bullhornCompanyFacts(settings) };
    },
  },
};
