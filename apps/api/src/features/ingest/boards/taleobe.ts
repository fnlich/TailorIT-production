import { TALEOBE_BOARD, TALEOBE_POSTING_ID, taleobeBoardName, taleobeBoardOf, taleobeSiteOfBoard } from '@tailorit/shared/sourcing';
import { str } from '../adapters/common';
import { readTaleobePosting, taleobeAdapter, taleobePageUrl } from '../adapters/taleobe';
import { IngestError } from '../types';
import { configString } from './read-json';
import type { ApiBoardDescriptor, PostingRef } from './types';

// v391 MORE-A: Taleo Business Edition's API part (its shared part: @tailorit/shared/sourcing TALEOBE_BOARD). A run reads
// the careers site's list, then each new job's page (adapters/taleobe.ts); a link to a posting (its page or its Apply
// page, cleaned to viewRequisition?cws=&org=&rid=) is read from its page, as a run reads it, a new kind of read: closed on
// Taleo's own words, "No such board" when the page sends the read to Taleo's dispatcher (never followed).

/** v391 MORE-A (SP v391 PLAN M-e): a Taleo Business Edition source's recorded terms note (at most 1,000 characters). */
export const TALEOBE_TERMS_NOTE =
  '2026-11-27: the owner asked TailorIT to read more job platforms (v3.9.1), Taleo Business Edition among them. Checked ' +
  "that day: a company's careers site (<cluster>.tbe.taleo.net/<cluster><NN>/ats/careers/v2/, org= and cws=) lists its " +
  'jobs on a plain server page (searchResults) and shows each job on viewRequisition with one schema.org JobPosting; the ' +
  "cluster's robots.txt answered 404 (no rules; asked again before reads). Conditions: one request at a time to Taleo " +
  'Business Edition, with the bot user agent (BOT_USER_AGENT); a redirect to the dispatcher or a login page is never ' +
  'followed (no such careers site); a 401 or 403 stops the reads; no cookie is sent back; the application pages and ' +
  'the candidate login are never read.';

/** The posting a ref names on its careers site (its board: "<host>/<cluster><NN>/<ORG>/<cws>"). */
function postingRefOf(board: string, rid: string): PostingRef | null {
  const site = taleobeSiteOfBoard(board);
  return site && TALEOBE_POSTING_ID.test(rid) ? { kind: 'taleobe', board: taleobeBoardName(site), externalId: rid, region: 'global' } : null;
}

export const TALEOBE: ApiBoardDescriptor<'taleobe'> = {
  board: TALEOBE_BOARD,
  adapter: taleobeAdapter,
  readKind: 'feed_read',
  terms: { status: 'allowed_with_conditions', url: null, note: TALEOBE_TERMS_NOTE },
  transferKeys: ['site'],
  importable: true,
  posting: {
    refOf: ({ source, sourceJobId }) => postingRefOf(taleobeBoardOf(configString(source.config, 'site')), sourceJobId),
    refOfLink: (read) => postingRefOf(read.board ?? '', read.externalId),
    apiUrl: (ref) => {
      const site = taleobeSiteOfBoard(ref.board);
      if (!site) throw new IngestError('TailorIT does not know this Taleo Business Edition careers site.');
      return taleobePageUrl(site, ref.externalId);
    },
    // Its page: open, closed on Taleo's own words, or can't read; named by the source's Company name, else the posting's.
    read: async (http, ref, options) => {
      const site = taleobeSiteOfBoard(ref.board);
      if (!site) throw new IngestError('TailorIT does not know this Taleo Business Edition careers site.');
      const read = await readTaleobePosting(http, site, ref.externalId, { companyName: str(options.config?.companyName), signal: options.signal });
      if (read.found) return { found: true, raw: read.raw, company: read.company };
      if (!('unreadable' in read)) return { found: false };
      return read.noBoard ? { found: false, unreadable: read.unreadable, noBoard: true } : { found: false, unreadable: read.unreadable };
    },
  },
};
