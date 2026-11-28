import { boardUrlOf, JAZZHR_BOARD, jazzhrCompany, jazzhrJobUrl, jazzhrPostingOf } from '@tailorit/shared/sourcing';
import { str } from '../adapters/common';
import { jazzhrAdapter, readJazzhrPosting } from '../adapters/jazzhr';
import { IngestError } from '../types';
import { configString } from './read-json';
import type { ApiBoardDescriptor, PostingRef } from './types';

// v39 ATS: JazzHR's API part (its shared part: @tailorit/shared/sourcing JAZZHR_BOARD). A run reads the company's list and
// each job's page (adapters/jazzhr.ts); a link to a posting (<company>.applytojob.com/apply/<code>/<slug>) is read as its
// run reads it: the posting's own page, a new kind of read. Gone: HTTP 410 (or 404). A posting's page is always its own
// link's (the slug is part of its address): a stored link whose job's link is not the posting's page reads nothing.

/** v39 ATS (SP v39 PLAN "P", A5's rule): a JazzHR source's recorded terms note (at most 1,000 characters). */
export const JAZZHR_TERMS_NOTE =
  "2026-11-27: the owner asked TailorIT to read JazzHR (ApplyToJob) boards. Checked that day: a company's list " +
  '(<company>.applytojob.com/apply) and each posting\'s page (/apply/<code>/<slug>: a schema.org JobPosting, or the job ' +
  'in its page\'s own fields) are the public pages of its careers site; robots.txt allows them (it disallows /cb only); a ' +
  'gone posting answers HTTP 410. Conditions: one request at a time to JazzHR, with the bot user agent (BOT_USER_AGENT); ' +
  'the application form is never read or kept, and no cookie is sent back.';

/** A posting's code (ten letters and digits, as written). */
const JOB_CODE = /^[A-Za-z0-9]{10}$/;

/** The posting's own page from its link, when it is the posting's (`company` and `code`); else null. */
function pageOf(link: string | null | undefined, company: string, code: string): string | null {
  const url = link ? boardUrlOf(link) : null;
  const posting = url ? jazzhrPostingOf(url) : null;
  return posting && posting.company === company && posting.code === code ? jazzhrJobUrl(company, code, posting.slug) : null;
}

/** A ref's page (read only when it is the posting's own: no address is built from the code alone). */
function refPage(ref: PostingRef): string {
  const page = pageOf(ref.page, ref.board, ref.externalId);
  if (!page) throw new IngestError("TailorIT doesn't have this JazzHR posting's own page to read.");
  return page;
}

export const JAZZHR: ApiBoardDescriptor<'jazzhr'> = {
  board: JAZZHR_BOARD,
  adapter: jazzhrAdapter,
  readKind: 'feed_read',
  terms: { status: 'allowed_with_conditions', url: null, note: JAZZHR_TERMS_NOTE },
  transferKeys: ['company'],
  importable: true,
  posting: {
    refOf: ({ source, sourceJobId, jobUrl }) => {
      const company = jazzhrCompany(configString(source.config, 'company'));
      const page = company && JOB_CODE.test(sourceJobId) ? pageOf(jobUrl, company, sourceJobId) : null;
      return page ? { kind: 'jazzhr', board: company, externalId: sourceJobId, region: 'global', page } : null;
    },
    refOfLink: (read) => {
      const company = jazzhrCompany(read.board ?? '');
      const page = company && JOB_CODE.test(read.externalId) ? (pageOf(read.canonical[0], company, read.externalId) ?? pageOf(read.url, company, read.externalId)) : null;
      return page ? { kind: 'jazzhr', board: company, externalId: read.externalId, region: 'global', page } : null;
    },
    apiUrl: (ref) => refPage(ref),
    // Named by the source's companyName, else by the posting's employer.
    read: async (http, ref, options) => {
      const read = await readJazzhrPosting(http, refPage(ref), { companyName: str(options.config?.companyName), signal: options.signal });
      return read.found ? { found: true, raw: read.raw, company: read.company } : { found: false };
    },
  },
};
