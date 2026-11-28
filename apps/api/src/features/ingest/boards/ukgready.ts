import { UKGREADY_BOARD } from '@tailorit/shared/sourcing';
import { notReadAdapter } from '../adapters/not-read';
import { NEVER_READ_BOARD_KINDS } from '../career/platforms';
import { notReadPostings } from './not-read';
import type { ApiBoardDescriptor } from './types';

// v39 ATS (SP v39 PLAN "P"; SP v39 EVIDENCE.md C6): UKG Ready's API part on entertimeonline.com (its shared part:
// @tailorit/shared/sourcing UKGREADY_BOARD). Never read: robots.txt on secure.entertimeonline.com and
// secure5.entertimeonline.com disallows every path for every robot. A link's verdict is can't read (`robots`), with no
// request; the adder keeps the job as their own. UKG Ready's saashr.com links are not this kind's (unchanged).

/** v39 ATS (SP v39 PLAN "P"): the dated note a UKG Ready source records (none is made: it is never read). */
export const UKGREADY_TERMS_NOTE =
  '2026-11-27: the owner asked TailorIT to verify UKG Ready job links on entertimeonline.com (the request of ' +
  '2026-11-27). Checked that day: robots.txt on secure.entertimeonline.com and secure5.entertimeonline.com disallows ' +
  'every path for every robot (User-agent: *, Disallow: /), the careers pages and their job list alike. Conditions: ' +
  "TailorIT sends these hosts no request; a link is recognised and cleaned, and its job stays its adder's own (can't read).";

export const ukgReadyAdapter = notReadAdapter(
  'ukgready',
  'UKG Ready careers page',
  ['*.entertimeonline.com'],
  "UKG Ready's entertimeonline.com hosts ask every robot not to read any page (robots.txt).",
);

export const UKGREADY: ApiBoardDescriptor<'ukgready'> = {
  board: UKGREADY_BOARD,
  adapter: ukgReadyAdapter,
  terms: { status: 'allowed_with_conditions', url: null, note: UKGREADY_TERMS_NOTE },
  posting: notReadPostings('ukgready', NEVER_READ_BOARD_KINDS.ukgready),
};
