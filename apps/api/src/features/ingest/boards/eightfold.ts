import { EIGHTFOLD_BOARD, EIGHTFOLD_POSTING_ID, eightfoldCompany, eightfoldJobUrl } from '@tailorit/shared/sourcing';
import { str } from '../adapters/common';
import { eightfoldAdapter, readEightfoldPosting } from '../adapters/eightfold';
import { configString } from './read-json';
import type { ApiBoardDescriptor, PostingRef } from './types';

// v391 MORE-A: Eightfold's API part (its shared part: @tailorit/shared/sourcing EIGHTFOLD_BOARD). A run reads the careers
// site's job search, then each new job's page (adapters/eightfold.ts); a link to a posting (any of its forms, cleaned to
// <company>.eightfold.ai/careers/job/<pid>) is read from its page, as a run reads it, a new kind of read. Eightfold has no
// closed sign: a link's read is open or can't read, never closed (two whole lists of a source's runs close a job).

/** v391 MORE-A (SP v391 PLAN M-e): an Eightfold source's recorded terms note (at most 1,000 characters). */
export const EIGHTFOLD_TERMS_NOTE =
  '2026-11-27: the owner asked TailorIT to read more job platforms (v3.9.1), Eightfold among them, and set the policy: ' +
  "a platform's job data API is read without robots.txt (Workday aside); its pages keep obeying it. Checked that day: a " +
  "company's careers site (<company>.eightfold.ai) lists its jobs through its own job search (/api/pcsx/search, keyless " +
  "JSON, the company's domain as its pages name it) and shows each job on /careers/job/<pid> with one schema.org " +
  "JobPosting; its robots.txt allows /careers and /api/pcsx. Eightfold's older job API answered 403 and is never asked. " +
  'Conditions: one request at a time to Eightfold, with the bot user agent (BOT_USER_AGENT); a 401 or 403 stops the ' +
  "reads; no cookie is sent back; the application form, its reCAPTCHA and the employees' career hub are never read.";

/** The posting a ref names on its careers site. */
function postingRefOf(company: string, pid: string): PostingRef | null {
  return company && EIGHTFOLD_POSTING_ID.test(pid) ? { kind: 'eightfold', board: company, externalId: pid, region: 'global' } : null;
}

export const EIGHTFOLD: ApiBoardDescriptor<'eightfold'> = {
  board: EIGHTFOLD_BOARD,
  adapter: eightfoldAdapter,
  readKind: 'feed_read',
  terms: { status: 'allowed_with_conditions', url: null, note: EIGHTFOLD_TERMS_NOTE },
  transferKeys: ['tenant'],
  importable: true,
  posting: {
    refOf: ({ source, sourceJobId }) => postingRefOf(eightfoldCompany(configString(source.config, 'tenant')), sourceJobId),
    refOfLink: (read) => postingRefOf(eightfoldCompany(read.board ?? ''), read.externalId),
    apiUrl: (ref) => eightfoldJobUrl(ref.board, ref.externalId),
    // Its page: open, or can't read (no_posting); named by the source's Company name, else the page's employer.
    read: async (http, ref, options) => {
      const read = await readEightfoldPosting(http, ref.board, ref.externalId, { companyName: str(options.config?.companyName), signal: options.signal });
      return read.found ? { found: true, raw: read.raw, company: read.company } : { found: false, unreadable: read.unreadable };
    },
  },
};
