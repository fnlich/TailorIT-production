import { z } from 'zod';
import { parseAtsUrl } from '../../autofill/lookup'; // v39 GH (G1): the extension's reading of an embed link
import { BOARD_CONFIG_COMMON, defineBoard } from './define';
import type { BoardUrl } from './types';
import { boardHostOf, boardSegmentsOf, configWords, NOT_A_BOARD } from './url';

// v38 FRAME: Greenhouse job boards (boards-api.greenhouse.io/v1/boards/{token}/jobs; the API's adapters/greenhouse.ts).
// v39 GH (SP v39 PLAN G1, G6): an embed link's clean link is its posting's embed form (greenhouseEmbedPostingLink),
// keyed as the posting's job-board page (greenhouseEmbedKeyLink), its posting id kept in the shared form
// (greenhouseEmbedParameters).

/** The board token as typed: a token, or a board URL (boards.greenhouse.io/acme, job-boards.greenhouse.io/acme). */
export function greenhouseToken(input: string): string {
  const text = input.trim();
  const fromUrl = /greenhouse\.io\/(?:v1\/boards\/|embed\/job_board\?for=)?([A-Za-z0-9_-]+)/i.exec(text);
  return (fromUrl?.[1] ?? text).replace(/[^A-Za-z0-9_-]/g, '');
}

/** Greenhouse's board hosts (the EU twins too: validation tells whether the global API reads the board). */
const GREENHOUSE_HOSTS: ReadonlySet<string> = new Set([
  'boards.greenhouse.io',
  'job-boards.greenhouse.io',
  'boards.eu.greenhouse.io',
  'job-boards.eu.greenhouse.io',
]);

/** A posting's job-board page, as parseAtsUrl writes it first (its canonical[0]): `<host>/<board>/jobs/<id>`. */
const GREENHOUSE_POSTING_PAGE = /^https:\/\/job-boards\.((?:eu\.)?)greenhouse\.io\/([A-Za-z0-9_-]+)\/jobs\/(\d+)$/;

/**
 * v39 GH (SP v39 PLAN G6): a posting's embed form, https://job-boards[.eu].greenhouse.io/embed/job_app?for=<board>&
 * token=<id>: Greenhouse's own page of the posting with its application form (it answers without a validityToken), the
 * Apply link of a posting whose board lives on the company's own site (its absolute_url is no Greenhouse address).
 * `region` is '' for Greenhouse's global boards, 'eu.' for its EU ones.
 */
export function greenhouseEmbedUrl(board: string, id: string, region: '' | 'eu.' = ''): string {
  return `https://job-boards.${region}greenhouse.io/embed/job_app?for=${encodeURIComponent(board)}&token=${encodeURIComponent(id)}`;
}

/** An embed link's posting (parseAtsUrl's board, id and region), or null for any other address. */
function embedPostingOf(url: BoardUrl): { board: string; id: string; region: '' | 'eu.'; page: string } | null {
  const host = boardHostOf(url);
  if (!GREENHOUSE_HOSTS.has(host)) return null;
  const parts = boardSegmentsOf(url);
  if (parts.length !== 2 || parts[0] !== 'embed' || parts[1] !== 'job_app') return null;
  const parsed = parseAtsUrl(`https://${host}${url.pathname}${url.search}`);
  const page = parsed?.kind === 'greenhouse' && parsed.board ? parsed.canonical[0] : undefined;
  const read = page ? GREENHOUSE_POSTING_PAGE.exec(page) : null;
  return read && page ? { board: read[2]!, id: read[3]!, region: read[1] === 'eu.' ? 'eu.' : '', page } : null;
}

/**
 * v39 GH (SP v39 PLAN G1, G6; the owner's "greenhouse embeded link ... is not working well"): a Greenhouse embed link
 * that names its board and its posting (`/embed/job_app?for=<board>&token=<id>`, on job-boards or boards, the EU twins
 * too, with a `validityToken`, a `jr_id` or any other parameter) is that posting's embed form (greenhouseEmbedUrl: the
 * board and id parseAtsUrl reads, its region kept; every other parameter gone). An embed without `for` or `token` (or
 * one whose board or id is not of Greenhouse's shape) is left as it is, and so is every other Greenhouse address (null).
 */
export function greenhouseEmbedPostingLink(url: BoardUrl): string | null {
  const posting = embedPostingOf(url);
  return posting ? greenhouseEmbedUrl(posting.board, posting.id, posting.region) : null;
}

/**
 * v39 GH (G6): an embed link is keyed as its posting's job-board page (parseAtsUrl's first canonical address), so an
 * embed link and the board's page of one posting are one link key (linkKey); null for any other address.
 */
export function greenhouseEmbedKeyLink(url: BoardUrl): string | null {
  return embedPostingOf(url)?.page ?? null;
}

/**
 * v39 GH (G6): an embed link's `token` is its posting's id (digits), never a person's secret: kept in the shared form
 * (shareableJobUrl drops every parameter whose name reads as a secret's); none for any other address.
 */
export function greenhouseEmbedParameters(url: BoardUrl): readonly string[] | null {
  const posting = embedPostingOf(url);
  return posting ? [`token=${posting.id}`] : null;
}

export const GREENHOUSE_BOARD = defineBoard({
  kind: 'greenhouse',
  label: 'Greenhouse',
  row: { access: 'public_api', runs: true, precedence: 4, rawKeepDays: 30 },
  platform: 'greenhouse',
  hosts: String.raw`^(?:job-)?boards(?:\.eu)?\.greenhouse\.io$`,
  domains: ['greenhouse.io'],
  atsKind: 'greenhouse',
  configKey: 'token',
  configSchema: z.strictObject({ token: z.string().min(1), ...BOARD_CONFIG_COMMON }),
  boardOf: greenhouseToken,
  configOfBoard: (board) => ({ token: board }),
  hostOf: () => 'boards-api.greenhouse.io',
  boardOfUrl: (url, parts) => {
    if (!GREENHOUSE_HOSTS.has(boardHostOf(url))) return null;
    if (parts[0] === 'embed') return url.searchParams.get('for') || null;
    return parts[0] && !NOT_A_BOARD.has(parts[0].toLowerCase()) ? parts[0] : null;
  },
  cleanLink: greenhouseEmbedPostingLink, // v39 GH (G1, G6)
  keyLink: greenhouseEmbedKeyLink, // v39 GH (G6)
  linkParameters: greenhouseEmbedParameters, // v39 GH (G6)
  detail: (config) => `Board ${configWords(config, 'token')}`,
  // v391 ROBOTS (SP v391 PLAN R0): its boards' job data: Greenhouse's Job Board API (a board, its jobs, a job).
  apiEndpoints: [{ hosts: String.raw`^boards-api\.greenhouse\.io$`, path: String.raw`^/v1/boards/` }],
  readsApiOnly: true, // its runs and its postings' reads ask these alone
  examples: [
    {
      link: 'https://job-boards.greenhouse.io/acmerobotics/jobs/4012345678?gh_src=a1b2c3',
      clean: 'https://job-boards.greenhouse.io/acmerobotics/jobs/4012345678',
      board: 'acmerobotics',
      externalId: '4012345678',
      found: 'acmerobotics',
    },
    // v39 GH (G1, G6): an embed link is its embed form (validityToken and jr_id gone), on either host, the EU twin keeping
    // its region.
    {
      link: 'https://job-boards.greenhouse.io/embed/job_app?for=acmerobotics&validityToken=Zq81xV0pLmT4&token=4012345679&jr_id=6ace7f7d4391',
      clean: 'https://job-boards.greenhouse.io/embed/job_app?for=acmerobotics&token=4012345679',
      board: 'acmerobotics',
      externalId: '4012345679',
      found: 'acmerobotics',
    },
    {
      link: 'https://boards.eu.greenhouse.io/embed/job_app?token=4012345680&for=acmerobotics',
      clean: 'https://job-boards.eu.greenhouse.io/embed/job_app?for=acmerobotics&token=4012345680',
      board: 'acmerobotics',
      externalId: '4012345680',
      found: 'acmerobotics',
    },
  ],
});
