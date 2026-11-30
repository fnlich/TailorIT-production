import { GREENHOUSE_BOARD, greenhouseToken } from '@tailorit/shared/sourcing';
import { isRecord, type Json } from '../adapters/common';
import { GREENHOUSE_API, greenhouseAdapter, greenhousePosting, greenhouseRegionOf, payRangeOf } from '../adapters/greenhouse'; // v392 FIX-T (DT1): greenhouseRegionOf
import { IngestHttpError, type IngestHttp } from '../http';
import { configString, readPostingJson } from './read-json';
import type { ApiBoardDescriptor, BoardLinkRead, PostingReadAnswer, PostingRef } from './types';

// v38 FRAME: Greenhouse's API part (its shared part: @tailorit/shared/sourcing GREENHOUSE_BOARD). One posting:
// /v1/boards/{token}/jobs/{id}?pay_transparency=true, the endpoint a run asks for pay ranges (its pay range rides along,
// so it counts as checked). A link is read through the autofill contract's addable posting (autofill/jobs.ts).
//
// v39 GH (SP v39 PLAN G3, G4; the owner's "some link is expired, but it is not working"):
//   G3 A Greenhouse posting is read only through Greenhouse's API (an embed page is never read: an unknown or closed
//      embed answers a 302 to the board's own embed list, a 200 board page). `refOfLink` is a second door to that read
//      (jobs/add/board-link.ts: a Greenhouse posting link that reaches the page reader is read here, never as a page),
//      for the global boards TailorIT reads (v392 EMBED, E5-e: and its EU boards' links). Greenhouse keeps today's
//      identity (no readKind: its runs and reads are not gated on BOT_USER_AGENT).
//   G4 A link's read (`confirmGone`: every path that reads a job's link) answers a posting gone (404 "Job not found")
//      as closed only when its board answers itself (the board resource, /v1/boards/{token}: one more request, only after
//      that 404); a board that does not exist is can't read (`no_posting`: "check the link"), never closed. A failed
//      board check is the read's failure (try later). A run's and a re-check's reads keep today's answer.

const apiUrl = (ref: PostingRef) =>
  `${GREENHOUSE_API}/${encodeURIComponent(ref.board)}/jobs/${encodeURIComponent(ref.externalId)}?pay_transparency=true`;

/** v39 GH (G4): a board's own resource, /v1/boards/{token}. */
export const greenhouseBoardApiUrl = (board: string) => `${GREENHOUSE_API}/${encodeURIComponent(board)}`;

/**
 * v39 GH (G4): whether a Greenhouse board answers itself (its board resource answers a board: 200 and an object), so a
 * 404 of one of its postings is the board's own word that the posting is gone. False for a board Greenhouse does not
 * have (404 or 410, or an answer that is no board); a failed read (a 5xx or 429 past the client's retries, a held host,
 * robots.txt, a timeout) is thrown. The one board check every Greenhouse link read makes (jobs/add/embedded-board.ts's
 * company pages too).
 */
export async function greenhouseBoardAnswers(http: IngestHttp, board: string, signal?: AbortSignal): Promise<boolean> {
  return (await greenhouseBoardState(http, board, signal)) === 'board';
}

/**
 * v39 FIX-P (SP v39 FIXES-39 D3, D4): what the board check said: `board` (it answers itself), `missing` (Greenhouse has no
 * such board: a 404 or 410, the platform's own word: its link adds no source, "No such board"), or `unclear` (an answer
 * that is no board: can't read, but no sign the board is gone). A failed read is thrown, as greenhouseBoardAnswers says.
 */
export async function greenhouseBoardState(http: IngestHttp, board: string, signal?: AbortSignal): Promise<'board' | 'missing' | 'unclear'> {
  try {
    const answer = await http.getJson(greenhouseBoardApiUrl(board), { signal, allow: [404] });
    if (answer.status === 404) return 'missing';
    return isRecord(answer.data) ? 'board' : 'unclear';
  } catch (error) {
    if (error instanceof IngestHttpError && (error.status === 404 || error.status === 410)) return 'missing';
    throw error;
  }
}

/**
 * v39 GH (G3): the posting a Greenhouse link names (parseAtsUrl's board and id, through the API's link reader); null for
 * a link that names no board. v392 EMBED (SP v392 PLAN E5-e): an EU board's link too (job-boards.eu.greenhouse.io,
 * boards.eu.greenhouse.io: region `eu`), read through Greenhouse's global Job Board API as any board's (it answers EU
 * boards; there is no EU API host): the job keeps the API's absolute_url, its EU link. The pinned addablePosting and
 * agentApplicationUrl are unchanged: an EU job is read and published, not auto-applied.
 */
export function greenhouseRefOfLink(read: BoardLinkRead): PostingRef | null {
  if (!read.board) return null;
  const board = greenhouseToken(read.board);
  const region = /^https:\/\/[a-z-]+\.eu\./.test(read.canonical[0] ?? '') ? 'eu' : 'global'; // v392 EMBED (E5-e)
  return board ? { kind: 'greenhouse', board, externalId: read.externalId, region } : null;
}

export const GREENHOUSE: ApiBoardDescriptor<'greenhouse'> = {
  board: GREENHOUSE_BOARD,
  adapter: greenhouseAdapter,
  // 12 §3.1 (read 2026-11-14: "use"): the documented Job Board API.
  terms: { status: 'allowed', url: 'https://developers.greenhouse.io/job-board.html' },
  transferKeys: ['token'],
  importable: true,
  posting: {
    refOf: ({ source, sourceJobId, jobUrl }) => {
      const board = greenhouseToken(configString(source.config, 'token'));
      // v392 FIX-T (SP v392 FIXES-392 DT1): a job whose Apply link is on Greenhouse's EU host (its EU board's page or embed
      // form) is read as the EU board's, so its re-check keeps the EU host's embed form.
      const region = greenhouseRegionOf(jobUrl) === 'eu.' ? 'eu' : 'global';
      return board ? { kind: 'greenhouse', board, externalId: sourceJobId, region } : null;
    },
    refOfLink: greenhouseRefOfLink, // v39 GH (G3)
    apiUrl,
    read: async (http, ref, options): Promise<PostingReadAnswer> => {
      // v39 GH (G6): the board this read asked names a company-site posting's Apply link (its embed form). v392 FIX-T (SP
      // v392 FIXES-392 DT1; REVIEW392-beh MEDIUM-1): on the board's region's host, as the board's own links write it (an EU
      // board's: job-boards.eu.greenhouse.io; the pinned rule opens no EU board, so such a job stays manual).
      const parse = (data: Json, companyName: string) => greenhousePosting(data, companyName, ref.board, ref.region === 'eu' ? 'eu.' : '');
      const answer = await readPostingJson(http, apiUrl(ref), GREENHOUSE_BOARD.label, ref, options, parse, (raw, data) => {
        raw.supplement = { salary: payRangeOf(data) };
      });
      // v39 GH (G4): a link's read closes on the board's own word only.
      if (answer.found || !options.confirmGone) return answer;
      // v39 FIX-P (D3, D4): a board Greenhouse does not have (404, 410) is no such board (no source, "No such board").
      const state = await greenhouseBoardState(http, ref.board, options.signal);
      if (state === 'board') return answer;
      return state === 'missing' ? { found: false, unreadable: 'no_posting', noBoard: true } : { found: false, unreadable: 'no_posting' };
    },
  },
};
