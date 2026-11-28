import { DOVER_BOARD } from '@tailorit/shared/sourcing';
import { notReadAdapter } from '../adapters/not-read';
import { NEVER_READ_BOARD_KINDS } from '../career/platforms';
import { notReadPostings } from './not-read';
import type { ApiBoardDescriptor } from './types';

// v39 ATS (SP v39 PLAN "P"; SP v39 EVIDENCE.md C1): Dover's API part (its shared part: @tailorit/shared/sourcing
// DOVER_BOARD). Never read: a job page on jobs.dover.com is an empty shell (an unknown job answers the same bytes), and
// the job's data is on Dover's /api/, which robots.txt disallows on jobs.dover.com and app.dover.com. A link's verdict is
// can't read (`robots`: "This site doesn't allow automated reading…"), with no request; the adder keeps the job as theirs.

/** v39 ATS (SP v39 PLAN "P"): the dated note a Dover source records (none is made: it is never read). */
export const DOVER_TERMS_NOTE =
  '2026-11-27: the owner asked TailorIT to verify Dover job links (the request of 2026-11-27). Checked that day: a job ' +
  "page on jobs.dover.com is a script-drawn shell with no job in it (an unknown job's page is the same), and the job's " +
  "data is on Dover's /api/, which robots.txt disallows on jobs.dover.com and app.dover.com. Conditions: TailorIT sends " +
  "Dover no request; a link is recognised and cleaned, and its job stays its adder's own (can't read).";

export const doverAdapter = notReadAdapter('dover', 'Dover job page', ['*.dover.com'] /* v39 FIX-P (D3): its app and company hosts too */, "Dover's job data asks every robot not to read it (robots.txt).");

export const DOVER: ApiBoardDescriptor<'dover'> = {
  board: DOVER_BOARD,
  adapter: doverAdapter,
  terms: { status: 'allowed_with_conditions', url: null, note: DOVER_TERMS_NOTE },
  posting: notReadPostings('dover', NEVER_READ_BOARD_KINDS.dover),
};
