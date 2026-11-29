import { HIREOLOGY_BOARD, hireologyCompany, hireologyJobUrl } from '@tailorit/shared/sourcing';
import { str } from '../adapters/common';
import { hireologyAdapter, readHireologyPosting } from '../adapters/hireology';
import { configString } from './read-json';
import type { ApiBoardDescriptor, PostingRef } from './types';

// v391 MORE-B (SP v391 PLAN M-e, M-g "MORE-B", R0): Hireology's API part (its shared part: @tailorit/shared/sourcing
// HIREOLOGY_BOARD). A run reads the company's page (its jobs' cards), then each job's page (adapters/hireology.ts); a link
// to a posting (careers.hireology.com/<company>/<id>/description) is read from its page: a 410 is closed; a 404 is closed
// only when the company's own page answers (a link's read: confirmGone), else "no such board".

/** SP v391 PLAN M-e (D8): a Hireology source's recorded terms note (at most 1,000 characters). */
export const HIREOLOGY_TERMS_NOTE =
  '2026-11-27: the owner asked TailorIT to read more job platforms (v3.9.1); Hireology was checked on 2026-11-28: a ' +
  "company's careers page (careers.hireology.com/<company>) shows its jobs as cards, and each job's page " +
  "(/<company>/<id>/description) carries one schema.org JobPosting; robots.txt allows every page. A closed posting's " +
  'page answers 410. Conditions: one request at a time to Hireology, with the bot user agent (BOT_USER_AGENT); GET ' +
  'only; its /api/ paths and the application are never read; no cookie is sent back.';

/** A posting's id. */
const JOB_ID = /^\d{1,12}$/;

/** The posting a ref names on its company's site, or null. */
function postingRefOf(company: string, id: string): PostingRef | null {
  return company && JOB_ID.test(id) ? { kind: 'hireology', board: company, externalId: id, region: 'global' } : null;
}

export const HIREOLOGY: ApiBoardDescriptor<'hireology'> = {
  board: HIREOLOGY_BOARD,
  adapter: hireologyAdapter,
  readKind: 'feed_read',
  terms: { status: 'allowed_with_conditions', url: null, note: HIREOLOGY_TERMS_NOTE },
  transferKeys: ['company'],
  importable: true,
  posting: {
    refOf: ({ source, sourceJobId }) => postingRefOf(hireologyCompany(configString(source.config, 'company')), sourceJobId),
    refOfLink: (read) => postingRefOf(hireologyCompany(read.board ?? ''), read.externalId),
    apiUrl: (ref) => hireologyJobUrl(ref.board, ref.externalId),
    // Named by the source's companyName, else by the posting's employer; else none (Add job asks the person).
    read: async (http, ref, options) => {
      const read = await readHireologyPosting(http, ref.board, ref.externalId, {
        companyName: str(options.config?.companyName),
        signal: options.signal,
        confirmGone: options.confirmGone === true,
      });
      if (read.found) return { found: true, raw: read.raw, company: read.company };
      if (!('unreadable' in read)) return { found: false };
      return read.noBoard ? { found: false, unreadable: read.unreadable, noBoard: true } : { found: false, unreadable: read.unreadable };
    },
  },
};
