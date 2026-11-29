import { boardUrlOf, SUCCESSFACTORS_BOARD, successFactorsBoardOf, successFactorsJobUrl, successFactorsPostingOf, successFactorsSiteOf, type SuccessFactorsSite } from '@tailorit/shared/sourcing';
import { str } from '../adapters/common';
import {
  readSuccessFactorsList,
  successFactorsAdapter,
  successFactorsListUrl,
  successFactorsPosting,
  type SuccessFactorsList,
} from '../adapters/successfactors';
import { IngestError } from '../types';
import { readSharedFeed } from './feed-cache';
import { configString } from './read-json';
import type { ApiBoardDescriptor, PostingRef } from './types';

// v38 ATS-D: SAP SuccessFactors' API part (its shared part: @tailorit/shared/sourcing SUCCESSFACTORS_BOARD).
// v391 NPLAT (SP v391 PLAN N-a as R0 overrides it): read, through its one API: a company's XML job list (adapters/
// successfactors.ts), a new kind of read. A run keeps every job of the list with its text; a link (any form naming a
// company and a req id, on any SAP career host) is found in its company's list by its req id, read through the read's feed
// cache (keyed `successfactors:<host>/<company>`: the links of one company, an import, read it once). A job the list does
// not name is can't verify (v391 FIX-S, D9 ux-L6: `unlisted`, as HiBob's), never closed: only a run's list read whole
// that no longer names a job closes it, after two misses (store.ts markMissing). The job pages, which robots.txt disallows, are never read. A company SAP
// does not know is "No such board" for a link, and not found for a run.

/**
 * v391 NPLAT (SP v391 PLAN N-a, R-l): the dated note a SuccessFactors source records (job_sources.terms_note, at most
 * 1,000 characters; migration 0082 writes it on any source of the kind made before, none of which was ever read).
 */
export const SUCCESSFACTORS_TERMS_NOTE =
  "2026-11-27: the owner decided TailorIT reads SAP SuccessFactors job lists (the robots policy of that day: a job " +
  "platform's API is read without robots.txt, its pages still obey it). Checked that day: a company's XML job list " +
  "(/career?company=<id>&career_ns=job_listing_summary&resultType=XML) answers with no key, with each posted job's " +
  'title, req id and text; robots.txt disallows every page, so the job pages are never read. Conditions: one request at ' +
  'a time to all of SuccessFactors (its lane), with the bot user agent (BOT_USER_AGENT); the list is read once a run, at ' +
  'most SUCCESSFACTORS_LIST_MAX jobs; no cookie is sent back; a job closes only when two whole lists no longer name it.';

/** A posting's career site, from a ref's board (<host>/<company>). */
function siteOfRef(ref: PostingRef): SuccessFactorsSite {
  const site = successFactorsSiteOf(ref.board);
  if (!site) throw new IngestError('TailorIT does not know this SuccessFactors career site.');
  return site;
}

/** A req id as SuccessFactors writes it. */
const REQ_ID = /^\d{1,12}$/;

export const SUCCESSFACTORS: ApiBoardDescriptor<'successfactors'> = {
  board: SUCCESSFACTORS_BOARD,
  adapter: successFactorsAdapter,
  readKind: 'feed_read', // v391 NPLAT
  terms: { status: 'allowed_with_conditions', url: null, note: SUCCESSFACTORS_TERMS_NOTE },
  transferKeys: ['site'], // v391 NPLAT
  importable: true, // v391 NPLAT
  posting: {
    refOf: ({ source, sourceJobId }) => {
      const board = successFactorsBoardOf(configString(source.config, 'site'));
      return board && REQ_ID.test(sourceJobId) ? { kind: 'successfactors', board, externalId: sourceJobId, region: 'global' } : null;
    },
    // parseAtsUrl's board is the company id alone: the board is the link's host and company.
    refOfLink: (read) => {
      const url = boardUrlOf(read.url);
      const posting = url ? successFactorsPostingOf(url) : null;
      if (!url || !posting || posting.id !== read.externalId) return null;
      const site = { host: url.hostname.toLowerCase().replace(/\.+$/, ''), company: posting.company };
      return { kind: 'successfactors', board: `${site.host}/${site.company}`, externalId: posting.id, region: 'global', page: successFactorsJobUrl(site, posting.id) };
    },
    apiUrl: (ref) => successFactorsListUrl(siteOfRef(ref)),
    // From the company's list (see the top): named by the source's companyName, else by the list's one company, else by
    // none (Add job asks the person: never the company id).
    read: async (http, ref, options) => {
      const site = siteOfRef(ref);
      const list = await readSharedFeed<SuccessFactorsList>(options, `successfactors:${ref.board}`, (signal) =>
        readSuccessFactorsList(http, site, { max: Number.POSITIVE_INFINITY, signal }),
      );
      if (list.kind === 'gone') return { found: false, unreadable: 'no_posting', noBoard: true };
      const job = list.jobs.get(ref.externalId);
      // Not on the list: not posted now (or not yet); the list alone never closes a link (R0: can't verify). v391 FIX-S
      // (SP v391 FIXES-391 D9 ux-L6): `unlisted`, as HiBob's ("The posting is not on its board's public list.").
      if (!job) return { found: false, unreadable: 'unlisted' };
      return { found: true, raw: successFactorsPosting(job, site, str(options.config?.companyName) ?? list.company ?? '') };
    },
  },
};
