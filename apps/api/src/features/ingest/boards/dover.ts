import { DOVER_BOARD, doverClientId, doverCompany } from '@tailorit/shared/sourcing';
import { DOVER_OTHER_BOARD, doverAdapter, doverJobApiUrl, readDoverJob, readDoverJobRecord } from '../adapters/dover';
import { str } from '../adapters/common'; // v391 FIX-S (D4)
import { configString } from './read-json';
import type { ApiBoardDescriptor, PostingRef } from './types';

// v39 ATS (SP v39 PLAN "P"): Dover's API part (its shared part: @tailorit/shared/sourcing DOVER_BOARD).
// v391 DOVER (SP v391 PLAN K-dover, K-common; the owner, 2026-11-27): Dover is read, through its job API alone (the
// owner's named exception: "Allow these 3 APIs only", then "api job description fetch, api job list fetch first"): a run
// reads a company's list and each job's record (adapters/dover.ts); a job's link in any of its forms (Add job, an import,
// the extension, MCP, the link queue, Retry read) and the re-checks read the job's record. A link's read names the
// company's Dover id (`sourceConfig`: its source keeps it where it has none: jobs/add/board-link.ts keepSourceConfig),
// and Add source learns it from a job's link typed in its field (learnSourceConfig: one read, even of a closed job).
// Gone: the record's 404 or `active: false`; not public (`is_private`): can't read, never a close. It leaves the
// never-read rule (its descriptor's `neverRead` is gone).
// v391 FIX-S (SP v391 FIXES-391 D4; REVIEW391-beh M2): a source that knows its company's id never takes another
// company's job: a link read under it whose record names another client answers can't read in words (DOVER_OTHER_BOARD)
// and adds nothing under its company; what a read teaches a source with no id yet (the first learning) is kept with the
// company name the record gave and how it came (`clientIdFrom`, learntFromKey), which Admin › Sources shows.

/**
 * v391 DOVER (K-common; SP v391 PLAN R-l): the dated note a Dover source records (job_sources.terms_note, at most 1,000
 * characters; migration 0081 writes it on the sources made before).
 */
export const DOVER_TERMS_NOTE =
  '2026-11-27: the owner asked TailorIT to read Dover and allowed its job API by name ("Allow these 3 APIs only"; then ' +
  '"api job description fetch, api job list fetch first"). Checked that day: app.dover.com/api/v1/inbound/' +
  "application-portal-job/<job> (one job with its text, places, pay and application questions) and app.dover.com/api/v1/" +
  "careers-page/<company id>/jobs (a company's list, no text) are the keyless JSON Dover's own job pages load; robots.txt " +
  "disallows /api/, which TailorIT's policy for job platforms' APIs does not ask (v3.9.1); Dover's job pages are never " +
  'read. Conditions: GET only, one request at a time to Dover (its lane), with the bot user agent (BOT_USER_AGENT); a job ' +
  "its company's list leaves out is never closed for it; the referrer's name and any application answers are never " +
  'read or stored.';

/** A job's id: a uuid (lower case). */
const JOB_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const postingRef = (company: string, id: string): PostingRef | null =>
  company && JOB_UUID.test(id) ? { kind: 'dover', board: company, externalId: id.toLowerCase(), region: 'global' } : null;

export const DOVER: ApiBoardDescriptor<'dover'> = {
  board: DOVER_BOARD,
  adapter: doverAdapter,
  readKind: 'feed_read', // v391 DOVER (SP v391 PLAN R-k): with BOT_USER_AGENT
  terms: { status: 'allowed_with_conditions', url: null, note: DOVER_TERMS_NOTE },
  transferKeys: ['company'], // v391 DOVER (K11): never its learnt clientId
  importable: true,
  posting: {
    // A stored link: the source's company (else the job's own link's), the job's uuid.
    refOf: ({ source, sourceJobId, jobUrl }) => postingRef(doverCompany(configString(source.config, 'company')) || doverCompany(jobUrl ?? ''), sourceJobId),
    refOfLink: (read) => (read.board ? postingRef(doverCompany(read.board), read.externalId) : null),
    apiUrl: (ref) => doverJobApiUrl(ref.externalId),
    // Named by the source's companyName, else the record's client_name (fetchPosting applies the company's facts).
    // v391 FIX-S (D4): under a source that knows its company's id, a record of another client is no job of this board.
    read: async (http, ref, options) => {
      const read = await readDoverJob(http, ref.externalId, ref.board, options.signal, doverClientId(options.config?.clientId));
      if ('otherClient' in read) return { found: false, unreadable: 'no_posting', words: DOVER_OTHER_BOARD };
      if (read.found) return { found: true, raw: read.raw, company: read.company, ...(read.clientId ? { sourceConfig: learntOf(read.clientId, read.company.name) } : {}) };
      return 'unreadable' in read ? { found: false, unreadable: read.unreadable } : { found: false };
    },
  },
  // v391 DOVER (K11): Add source's job link names the company's Dover id (its record's client_id, even a closed job's).
  // v391 FIX-S (D4): with the company name the record gives.
  learnSourceConfig: async (http, ref, signal) => {
    const record = await readDoverJobRecord(http, ref.externalId, signal);
    const clientId = doverClientId(record?.client_id);
    return clientId ? learntOf(clientId, str(record?.client_name)) : null;
  },
  learntFromKey: 'clientIdFrom', // v391 FIX-S (D4)
  otherBoardWords: DOVER_OTHER_BOARD, // v391 FIX-S (D4, D9 ux-M1): Add source's and an edit's refusal
};

/** v391 FIX-S (D4): what a record teaches a source: its company's id first, then the company name it gave (if any). */
function learntOf(clientId: string, name: string | null | undefined): Record<string, string> {
  return name ? { clientId, clientName: name } : { clientId };
}
