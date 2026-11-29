import { JIBE_BOARD, jibeCompany } from '@tailorit/shared/sourcing';
import { str } from '../adapters/common';
import { jibeAdapter, jibeCompanyNameOf, jibeListUrl, jibePostingOf, readJibeList, readJibePage, JIBE_LINK_LIST_MAX, type JibeList } from '../adapters/jibe';
import { storedSourceJobId } from '../normalize';
import { IngestError, SourceNotFoundError } from '../types';
import { readSharedFeed } from './feed-cache';
import { configString } from './read-json';
import type { ApiBoardDescriptor, PostingRef } from './types';

// v391 MORE-B (SP v391 PLAN M-e, M-g "MORE-B", R0): Jibe's API part (its shared part: @tailorit/shared/sourcing
// JIBE_BOARD). A run reads the company's job list API (adapters/jibe.ts: every job with its full text, no page read); a
// link to a posting (<company>.jibeapply.com/jobs/<id>) is found in that list (through the read's feed cache: one read for
// a company's links), API first; only a posting the list does not name is read from its own page (a 404 or 410 there:
// closed). A list that failed is try later, never a page read.

/** SP v391 PLAN M-e (D8): a Jibe source's recorded terms note (at most 1,000 characters). */
export const JIBE_TERMS_NOTE =
  "2026-11-27: the owner asked TailorIT to read more job platforms (v3.9.1); Jibe (iCIMS's candidate site) was checked " +
  "on 2026-11-28: a company's job list API (<company>.jibeapply.com/api/jobs, keyless JSON with each job's full text, " +
  "its employer and its iCIMS application link) is what its own job search page reads; robots.txt allows every page " +
  "(the owner's policy: an API request asks no robots.txt; a page still does). A closed or unknown posting's page " +
  'answers 404. Conditions: one request at a time to Jibe, with the bot user agent (BOT_USER_AGENT); GET only; a ' +
  "posting's page only for a job the list does not name; the application (on iCIMS) is never read; no cookie is sent back.";

/** A posting's id on Jibe. */
const JOB_ID = /^\d{1,15}$/;

/** The posting a ref names on its company's site, or null. */
function postingRefOf(company: string, id: string): PostingRef | null {
  return company && JOB_ID.test(id) ? { kind: 'jibe', board: company, externalId: id, region: 'global' } : null;
}

export const JIBE: ApiBoardDescriptor<'jibe'> = {
  board: JIBE_BOARD,
  adapter: jibeAdapter,
  readKind: 'feed_read',
  terms: { status: 'allowed_with_conditions', url: null, note: JIBE_TERMS_NOTE },
  transferKeys: ['company'],
  importable: true,
  posting: {
    refOf: ({ source, sourceJobId }) => postingRefOf(jibeCompany(configString(source.config, 'company')), sourceJobId),
    refOfLink: (read) => postingRefOf(jibeCompany(read.board ?? ''), read.externalId),
    apiUrl: (ref) => jibeListUrl(ref.board, 1),
    // Named by the source's companyName, else by the job's own employer (or the list's one employer); else none (Add job
    // asks the person: jobs/add/board-link.ts), never the host's name.
    read: async (http, ref, options) => {
      const named = str(options.config?.companyName);
      let list: JibeList;
      try {
        list = await readSharedFeed<JibeList>(options, `jibe:${ref.board}`, (signal) => readJibeList(http, ref.board, { max: JIBE_LINK_LIST_MAX, signal }));
      } catch (error) {
        // The company's list answered 404: its address, not this posting, says so: try later.
        if (error instanceof SourceNotFoundError) return { found: false, unreadable: 'unavailable' };
        throw error;
      }
      const job = list.jobs.get(storedSourceJobId(ref.externalId));
      if (job) {
        const raw = jibePostingOf(job, ref.board, jibeCompanyNameOf(job, list, named) ?? '');
        if (!raw) throw new IngestError("Jibe's job has no title.");
        return { found: true, raw, company: { name: str(job.hiring_organization) ?? list.employer } };
      }
      // SP v391 PLAN R0 (R6): a job the API does not list is read from its own page (robots.txt asked first).
      const page = await readJibePage(http, ref.board, ref.externalId, { companyName: named, signal: options.signal });
      return page.found ? { found: true, raw: page.raw, company: page.company } : { found: false };
    },
  },
};
