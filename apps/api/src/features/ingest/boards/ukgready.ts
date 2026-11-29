import { boardUrlOf, UKGREADY_BOARD, ukgReadyBoardOf, ukgReadyJobUrl, ukgReadyPostingOf, ukgReadySiteOf, type UkgReadySite } from '@tailorit/shared/sourcing';
import { str } from '../adapters/common';
import { readUkgReadyList, readUkgReadyPosting, ukgReadyAdapter, ukgReadyDetailUrl, UKGREADY_LINK_LIST_MAX, type UkgReadyList } from '../adapters/ukgready';
import { IngestError } from '../types';
import { readSharedFeed } from './feed-cache';
import { configString } from './read-json';
import type { ApiBoardDescriptor, PostingRef } from './types';

// v39 ATS (SP v39 PLAN "P"): UKG Ready's API part (its shared part: @tailorit/shared/sourcing UKGREADY_BOARD).
// v391 NPLAT (SP v391 PLAN N-b, M-g): read, on entertimeonline.com and saashr.com alike, through the JSON its careers
// page asks for (adapters/ukgready.ts), a new kind of read. A run reads the company's list, then each new job's details;
// a link (/ta/<company>.careers?ShowJob=<id>, its host kept) is read as its run reads it, the job's details: open; 400
// code 40198 (no longer active): closed; 400 code 40197 (an id the company does not know): closed only when the company's
// own list, read in the same read (through its feed cache, keyed `ukgready:<host>/<company>`; a kept list is read again
// fresh before it closes anything: board-link.ts), answers whole without it, else try later; 410 (no such company): "No
// such board". UKG Ready names no employer: the source's companyName names a job, else none (Add job asks the person).

/** v391 NPLAT (SP v391 PLAN N-b, R-l): the dated note a UKG Ready source records (at most 1,000 characters). */
export const UKGREADY_TERMS_NOTE =
  "2026-11-27: the owner decided TailorIT reads UKG Ready careers pages (the robots policy of that day: a job platform's " +
  'API is read without robots.txt, its pages still obey it). Checked that day: on secure<n>.entertimeonline.com and ' +
  "secure<n>.saashr.com, the careers page's own JSON (a company's job list, /ta/rest/ui/recruitment/companies/%7C<company>/" +
  'job-requisitions, and one job\'s details) answers with no key and no cookie; robots.txt disallows the pages, which ' +
  'are never read. Conditions: one request at a time to all of UKG Ready (its lane), with the bot user agent ' +
  "(BOT_USER_AGENT); at most UKGREADY_LIST_MAX listed jobs and UKGREADY_READS_PER_RUN jobs' details a run; no cookie is " +
  "sent or kept; a job's contact is never read; the company's name is the source's own.";

/** A posting's careers page, from a ref's board (<host>/<company>). */
function siteOfRef(ref: PostingRef): UkgReadySite {
  const site = ukgReadySiteOf(ref.board);
  if (!site) throw new IngestError('TailorIT does not know this UKG Ready careers page.');
  return site;
}

/** A job's id (ShowJob). */
const JOB_ID = /^\d{1,15}$/;

export const UKGREADY: ApiBoardDescriptor<'ukgready'> = {
  board: UKGREADY_BOARD,
  adapter: ukgReadyAdapter,
  readKind: 'feed_read', // v391 NPLAT
  terms: { status: 'allowed_with_conditions', url: null, note: UKGREADY_TERMS_NOTE },
  transferKeys: ['site'], // v391 NPLAT
  importable: true, // v391 NPLAT
  posting: {
    refOf: ({ source, sourceJobId }) => {
      const board = ukgReadyBoardOf(configString(source.config, 'site'));
      return board && JOB_ID.test(sourceJobId) ? { kind: 'ukgready', board, externalId: sourceJobId, region: 'global' } : null;
    },
    // The link's reader names the company alone: the board is the link's host and company.
    refOfLink: (read) => {
      const url = boardUrlOf(read.url);
      const posting = url ? ukgReadyPostingOf(url) : null;
      if (!posting || posting.id !== read.externalId) return null;
      return { kind: 'ukgready', board: `${posting.host}/${posting.company}`, externalId: posting.id, region: 'global', page: ukgReadyJobUrl(posting, posting.id) };
    },
    apiUrl: (ref) => ukgReadyDetailUrl(siteOfRef(ref), ref.externalId),
    read: async (http, ref, options) => {
      const site = siteOfRef(ref);
      const read = await readUkgReadyPosting(http, site, ref.externalId, { companyName: str(options.config?.companyName) ?? '', signal: options.signal });
      if (read.kind === 'open') return { found: true, raw: read.raw };
      if (read.kind === 'closed') return { found: false };
      if (read.kind === 'no_company') return { found: false, unreadable: 'no_posting', noBoard: true };
      // 40197: closed only on the company's own word, its list read whole without the job (a positive sign).
      const list = await readSharedFeed<UkgReadyList>(options, `ukgready:${ref.board}`, (signal) =>
        readUkgReadyList(http, site, { max: UKGREADY_LINK_LIST_MAX, signal }),
      );
      if (list.kind === 'no_company') return { found: false, unreadable: 'no_posting', noBoard: true };
      if (list.whole && !list.rows.has(ref.externalId)) return { found: false };
      return { found: false, unreadable: 'unavailable' };
    },
  },
};
