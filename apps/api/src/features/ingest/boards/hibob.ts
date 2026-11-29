import { HIBOB_BOARD, hibobCompany } from '@tailorit/shared/sourcing';
import { str } from '../adapters/common';
import { hibobAdapter, hibobListUrl, hibobPosting, readHibobList, type HibobList } from '../adapters/hibob';
import { IngestError } from '../types';
import { readSharedFeed } from './feed-cache';
import { configString } from './read-json';
import type { ApiBoardDescriptor, PostingRef } from './types';

// v391 MORE-A: HiBob's API part (its shared part: @tailorit/shared/sourcing HIBOB_BOARD). A run reads the company's list
// (adapters/hibob.ts); a link to a posting (<company>.careers.hibob.com/jobs/<uuid>[/apply]) is read from that list too
// (HiBob has no read of one job), through the read's feed cache (`hibob:<company>`: links of one company read it once).
// A job the list doesn't name can't be verified (`unlisted`), never closed by a link's read: only two whole lists of a
// source's runs close it. The list names no employer: the source's Company name names the job, else none (Add job asks).

/** v391 MORE-A (SP v391 PLAN M-e): a HiBob source's recorded terms note (at most 1,000 characters). */
export const HIBOB_TERMS_NOTE =
  '2026-11-27: the owner asked TailorIT to read more job platforms (v3.9.1), HiBob among them, and set the policy: a ' +
  "platform's job data API is read without robots.txt (Workday aside); its pages keep obeying it. Checked that day: a " +
  "company's careers site (<company>.careers.hibob.com) loads its job list as keyless JSON (/api/job-ad) with the header " +
  "companyIdentifier: <company>, the site's own subdomain its page sends (a name, not a key); the list holds each job's " +
  'text. Conditions: one request at a time to HiBob, with the bot user agent (BOT_USER_AGENT); a 401 stops the reads; ' +
  'no cookie is sent back; the application form is never read or kept; the company is named by the source, never by ' +
  'its subdomain.';

/** A job's id: a UUID. */
const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The posting a ref names on its company's list. */
function postingRefOf(company: string, id: string): PostingRef | null {
  return company && JOB_ID.test(id) ? { kind: 'hibob', board: company, externalId: id.toLowerCase(), region: 'global' } : null;
}

export const HIBOB: ApiBoardDescriptor<'hibob'> = {
  board: HIBOB_BOARD,
  adapter: hibobAdapter,
  readKind: 'feed_read',
  terms: { status: 'allowed_with_conditions', url: null, note: HIBOB_TERMS_NOTE },
  transferKeys: ['company'],
  importable: true,
  posting: {
    refOf: ({ source, sourceJobId }) => postingRefOf(hibobCompany(configString(source.config, 'company')), sourceJobId),
    refOfLink: (read) => postingRefOf(hibobCompany(read.board ?? ''), read.externalId),
    apiUrl: (ref) => hibobListUrl(ref.board),
    // From the company's list (read once and reused briefly): not listed is "can't verify" (never closed); named by the
    // source's Company name, else by none (the read's company is asked for: jobs/add/board-link.ts).
    read: async (http, ref, options) => {
      const list = await readSharedFeed<HibobList>(options, `hibob:${ref.board}`, (signal) => readHibobList(http, ref.board, signal));
      const item = list.jobs.get(ref.externalId.toLowerCase());
      if (!item) return { found: false, unreadable: 'unlisted' };
      const raw = hibobPosting(item, ref.board, str(options.config?.companyName) ?? '');
      if (!raw) throw new IngestError("HiBob's job has no title.");
      return { found: true, raw };
    },
    // HiBob's list names no employer: nothing to read (the source's, an import row's or the person's company names it).
    companyName: () => Promise.resolve(null),
  },
};
