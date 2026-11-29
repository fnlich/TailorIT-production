import { ISOLVEDHIRE_BOARD, isolvedHireJobUrl, isolvedHireSite } from '@tailorit/shared/sourcing';
import { str } from '../adapters/common';
import { isolvedHireAdapter, readIsolvedHirePosting } from '../adapters/isolvedhire';
import { configString } from './read-json';
import type { ApiBoardDescriptor, PostingRef } from './types';

// v391 MORE-B (SP v391 PLAN M-e, M-g "MORE-B", R0): isolved Hire's (ApplicantPro's) API part (its shared part:
// @tailorit/shared/sourcing ISOLVEDHIRE_BOARD). A run reads the site's board page (its list's settings), its job list
// API, then each job's page for its text (adapters/isolvedhire.ts); a link to a posting (<site>/jobs/<id>[.html]) is read
// from its page alone (the list has no text; R6: a page for data no API gives): a 404 or 410 is closed, an unknown site's
// notset.php redirect "no such board".

/** SP v391 PLAN M-e (D8): an isolved Hire source's recorded terms note (at most 1,000 characters). */
export const ISOLVEDHIRE_TERMS_NOTE =
  '2026-11-27: the owner asked TailorIT to read more job platforms (v3.9.1); isolved Hire (ApplicantPro) was checked on ' +
  "2026-11-28: a site's board page (<company>.isolvedhire.com/jobs/) names its job list API (/core/jobs/<n>, keyless " +
  "JSON, no text) and each posting's page carries one schema.org JobPosting; robots.txt allows them (it disallows the " +
  "admin and internal job pages, never read). A gone posting's page answers 404; an unknown site's pages redirect to " +
  'notset.php, never followed. Conditions: one request at a time to the platform, with the bot user agent ' +
  '(BOT_USER_AGENT); GET only; internal jobs and the application form are never read; no cookie is sent back.';

/** A posting's id. */
const JOB_ID = /^\d{1,12}$/;

/** The posting a ref names on its site, or null. */
function postingRefOf(site: string, id: string): PostingRef | null {
  return site && JOB_ID.test(id) ? { kind: 'isolvedhire', board: site, externalId: id, region: 'global' } : null;
}

export const ISOLVEDHIRE: ApiBoardDescriptor<'isolvedhire'> = {
  board: ISOLVEDHIRE_BOARD,
  adapter: isolvedHireAdapter,
  readKind: 'feed_read',
  terms: { status: 'allowed_with_conditions', url: null, note: ISOLVEDHIRE_TERMS_NOTE },
  transferKeys: ['site'],
  importable: true,
  posting: {
    refOf: ({ source, sourceJobId }) => postingRefOf(isolvedHireSite(configString(source.config, 'site')), sourceJobId),
    refOfLink: (read) => postingRefOf(isolvedHireSite(read.board ?? ''), read.externalId),
    apiUrl: (ref) => isolvedHireJobUrl(ref.board, ref.externalId),
    // Named by the source's companyName, else by the posting's employer; else none (Add job asks the person).
    read: async (http, ref, options) => {
      const read = await readIsolvedHirePosting(http, ref.board, ref.externalId, { companyName: str(options.config?.companyName), signal: options.signal });
      if (read.found) return { found: true, raw: read.raw, company: read.company };
      if (!('unreadable' in read)) return { found: false };
      return read.noBoard ? { found: false, unreadable: read.unreadable, noBoard: true } : { found: false, unreadable: read.unreadable };
    },
  },
};
