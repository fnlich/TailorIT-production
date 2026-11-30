import { CLEARCOMPANY_BOARD } from '@tailorit/shared/sourcing';
import { notReadAdapter } from '../adapters/not-read';
import { neverReadReasonOfBoard } from '../career/platforms'; // v391 ROBOTS (R-g): the descriptor's rule
import { notReadPostings } from './not-read';
import type { ApiBoardDescriptor } from './types';

// v39 ATS (SP v39 PLAN "P"; SP v39 EVIDENCE.md C4): ClearCompany's API part (its shared part: @tailorit/shared/sourcing
// CLEARCOMPANY_BOARD). Never read. A link's verdict is can't read, with no request; the adder keeps the job as their own.
// v392 ROBOTS2 (SP v392 PLAN R-f): no platform's robots.txt is asked any more, so the reason is no longer robots.txt's:
// each page is one script shell and no job API is known (SP v391 EVIDENCE-2), so the verdict is `no_posting` ("ClearCompany
// · Unsupported site"); migration 0085 moved the notes kept before.

/** v39 ATS (SP v39 PLAN "P"): the dated note a ClearCompany source records (none is made: it is never read). */
export const CLEARCOMPANY_TERMS_NOTE =
  '2026-11-27: the owner asked TailorIT to verify ClearCompany job links (the request of 2026-11-27). Checked that day: ' +
  "robots.txt on a company's <company>.clearcompany.com host disallows every path for every robot (User-agent: *, " +
  "Disallow: /), the job pages, their apply steps and the job list alike. Conditions: TailorIT sends these sites no " +
  "request; a link is recognised and cleaned, and its job stays its adder's own (can't read). " +
  // v392 ROBOTS2 (SP v392 PLAN R-f): the reason it stays unread now.
  "2026-11-29: TailorIT asks no job platform's robots.txt; ClearCompany stays unread because each page is one script " +
  'shell with no job data and no job API is known.';

export const clearCompanyAdapter = notReadAdapter(
  'clearcompany',
  'ClearCompany career site',
  ['*.clearcompany.com'],
  "ClearCompany's career sites hold no job data TailorIT can read (each page is one script shell).", // v392 ROBOTS2 (R-f)
);

export const CLEARCOMPANY: ApiBoardDescriptor<'clearcompany'> = {
  board: CLEARCOMPANY_BOARD,
  adapter: clearCompanyAdapter,
  terms: { status: 'allowed_with_conditions', url: null, note: CLEARCOMPANY_TERMS_NOTE },
  posting: notReadPostings('clearcompany', neverReadReasonOfBoard(CLEARCOMPANY_BOARD)), // v391 ROBOTS (R-g): the descriptor's never-read rule
};
