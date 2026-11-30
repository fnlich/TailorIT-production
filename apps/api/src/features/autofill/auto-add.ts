import { AUTOFILL_ADDABLE_ATS } from '@tailorit/shared/autofill';
import { canonicalJobUrl } from '@tailorit/shared';
import {
  BOARD_DESCRIPTORS,
  boardDescriptorOfHost,
  boardDescriptorOfPath,
  boardUrlOf,
  neverReadReasonOf, // v391 INT: ROBOTS' derived never-read rule (the descriptors' `neverRead`)
  type BoardDescriptor,
  type BoardSourceKind,
} from '@tailorit/shared/sourcing';
import { constantsOf } from '../../core/constants/service';
import { dayKeyAt } from '../../core/constants/day';
import type { AppDeps } from '../../core/context';
import { newReadsAllowed } from '../../core/http/identity';
import { apiBoardOf } from '../ingest/boards/index';
import { readBoardLink } from '../ingest/boards/links';
import { isRefusedPageHost } from '../job-reviews/hosts';
import { sharedAddress } from '../jobs/add/address';
import { postingOfLink } from '../jobs/add/closed-link';
import { isAddableLink } from '../jobs/add/pipeline';
import { queueLinks } from '../jobs/add/queue';
import { aliasValueHash } from './alias-key';
import { heldJobOf } from './jobs';
import { findPageJob, readPage } from './lookup';
import { reportedFromHost } from './posting-paths'; // v391 FIX-S (D2)

// v391 AUTO (SP v391 PLAN X-a, X-c, X-d, X-h; the owner: "In extension, the link is supported by TailorIT, it will
// report the link to server automatically. so the job will be added"): the extension's automatic job adds, POST
// /api/autofill/jobs/report (report-router.ts). The extension sends the address of a page the person opened when it is
// a job posting TailorIT can read from its platform (@tailorit/shared/extension's posting patterns); TailorIT decides
// again here and only QUEUES its own read:
//
//   1. EXT_AUTO_ADD_JOBS off (the admin's switch): nothing (`off`).
//   2. reportableLinkOf (sync, no request): the link's shared canonical form, on a job platform's own host (or a path
//      board's page: Bullhorn's portal; v391 FIX-S, D2: a host of its kind's posting forms, posting-paths.ts
//      reportedFromHost: SuccessFactors' career<n> hosts alone), a posting TailorIT reads from its platform: an
//      addable ATS's (Greenhouse, Lever, Ashby, Workable, Workday links: postingOfLink) or a board kind's whose
//      descriptor reads its links and that
//      TailorIT does not refuse to read (its descriptor's `neverRead`: neverReadReasonOf). Never a company's own page (its
//      ?gh_jid= or ?ashby_jid= included: their robots.txt still holds), a career site, LinkedIn or a refused board.
//      Anything else: `unsupported`.
//   3. A new kind of read (a board kind's `readKind`) while BOT_USER_AGENT is not set: nothing (`not_set_up`), as the
//      read would come to nothing.
//   4. A job TailorIT has of it, open and shared: nothing (`known`).
//   5. The account's day (EXT_AUTO_ADD_PER_ACCOUNT_PER_DAY, the daily reset's day): over it, nothing (`over_cap`). The
//      count is a number per account in this process's memory: no address, no job, nothing written (a restart starts
//      the day's count again).
//   6. The link queue (jobs/add/queue.ts, origin `extension`, added by nobody): `queued`, or `waiting` when the link
//      waits already; a link the queue read lately (RUN_ORIGINS) is `known`. The queue's normal reader reads it in the
//      worker, paced per platform lane, through addJobByLink with no person (the job lake only: no tracker entry, no
//      adder row, no "Couldn't verify" note; an unreadable or closed link keeps nothing).
//
// Every outcome answers 200 { queued: false } but `queued` and `waiting` (202 { queued: true }): the route never says why
// a link was not taken. Nothing here records which account sent which address.

/** A link the extension may report: its kind, its shared canonical form, and whether its read is a new kind of read. */
export interface ReportableLink {
  kind: BoardSourceKind;
  url: string;
  /** The read needs BOT_USER_AGENT (the board kind's `readKind`). */
  botRead: boolean;
}

/** The longest link kept (the queue's own limit). */
const LINK_MAX = 2100;

/** The board kinds an addable ATS's links are (parseAtsUrl's kind is the descriptor's `atsKind`). */
const ADDABLE_KINDS: ReadonlyMap<string, BoardSourceKind> = new Map(
  (BOARD_DESCRIPTORS as readonly BoardDescriptor[])
    .filter((board) => board.atsKind !== undefined && (AUTOFILL_ADDABLE_ATS as readonly string[]).includes(board.atsKind))
    .map((board) => [board.atsKind as string, board.kind as BoardSourceKind]),
);

/**
 * Whether TailorIT refuses to read a board kind. v391 INT: ROBOTS' one rule, the shared descriptor's `neverRead`
 * (neverReadReasonOf; NEVER_READ_BOARD_KINDS and the API part's `posting.unreadable` derive from it): no list of its own,
 * so a kind leaving never-read (its descriptor's line) is reported the day it is read.
 */
export function neverReadKind(kind: string): boolean {
  return neverReadReasonOf(kind) !== null;
}

/**
 * Whether TailorIT reads a board kind's posting links (see the top, step 2): an addable ATS, or a descriptor whose
 * `posting.refOfLink` names the posting; never one it refuses to read.
 */
export function readsPostingLinks(kind: string): boolean {
  if (neverReadKind(kind)) return false;
  const board = apiBoardOf(kind);
  if (!board) return false;
  return [...ADDABLE_KINDS.values()].includes(kind as BoardSourceKind) || Boolean(board.posting?.refOfLink && board.posting.read);
}

/** The link the extension may report (see the top, step 2), or null. Sync: no request, no database. */
export function reportableLinkOf(address: string): ReportableLink | null {
  const given = canonicalJobUrl(address);
  const url = given ? sharedAddress(given) : null;
  if (!given || !url || url.length > LINK_MAX || !isAddableLink(given) || !isAddableLink(url)) return null;
  const parsed = boardUrlOf(url);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (isRefusedPageHost(host)) return null;
  // A platform's own host, or a path board's page (Bullhorn's portal): never a company's page or a career site.
  if (!boardDescriptorOfHost(host) && !boardDescriptorOfPath(parsed)) return null;
  // v391 FIX-S (SP v391 FIXES-391 D2): the host the report came from (the page's own) is one of its kind's posting forms'
  // hosts (posting-paths.ts): SuccessFactors' career<n> hosts alone, never SAP's employee hosts or *.sapsf.com.
  const from = (boardUrlOf(address)?.hostname ?? '').toLowerCase().replace(/\.+$/, '');
  const reported = (kind: BoardSourceKind) =>
    reportedFromHost(kind, from, (BOARD_DESCRIPTORS as readonly BoardDescriptor[]).find((board) => board.kind === kind)?.hosts ?? null);
  const addable = postingOfLink(readPage(url), url);
  if (addable) {
    const kind = ADDABLE_KINDS.get(addable.kind);
    return kind && !neverReadKind(kind) && reported(kind) ? { kind, url: boardLinkOfReport(kind, url), botRead: false } : null; // v392 EMBED (E5-c)
  }
  const read = readBoardLink(url);
  if (!read || !readsPostingLinks(read.kind) || !reported(read.kind)) return null;
  const board = apiBoardOf(read.kind);
  if (!board?.posting?.refOfLink?.(read)) return null;
  return { kind: read.kind, url, botRead: Boolean(board.readKind) };
}

// v392 EMBED (SP v392 PLAN E5-c; the owner: the server "will recognize this job real embedded greenhouse or embedded
// ashby link (not career page link)"): the extension reports an embedded board's posting by the board's own address of
// it (the frame's: Greenhouse's embed form, for + token; its job page; Ashby's posting or its application, ?embed=js
// dropped), never the company's page that shows it (a company's page is no platform's host: refused above). Each is
// queued as the board's link of the posting: Greenhouse's job page or embed form as its clean link (canonicalJobUrl:
// for + token alone), Ashby's posting (…/<board>/<id>, its application's /application dropped), so the read stores the
// job with the board's link as its Apply link (a Greenhouse board on the company's site: its embed form, G6) and the
// company's page, when the board names one, as a key only.
const ASHBY_APPLICATION = /^(https:\/\/jobs\.ashbyhq\.com\/[^/?#]+\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/application\/?$/i;
/** The board's link of a reported posting (see above): Ashby's application as its posting; any other as it is. */
export function boardLinkOfReport(kind: BoardSourceKind, url: string): string {
  return kind === 'ashby' ? url.replace(ASHBY_APPLICATION, '$1') : url;
}
// end v392 EMBED

/** Whether the extension may report a link (reportableLinkOf). */
export function reportableLink(address: string): boolean {
  return reportableLinkOf(address) !== null;
}

/** What a report came to (see the top). */
export type JobReportOutcome = 'queued' | 'waiting' | 'known' | 'unsupported' | 'not_set_up' | 'over_cap' | 'off';

/** The day's reports each account queued, per app (its deps), in memory: a number per account, nothing else. */
const DAYS = new WeakMap<object, Map<string, { day: string; count: number }>>();

/** Takes one of the account's day (EXT_AUTO_ADD_PER_ACCOUNT_PER_DAY); false when it is spent. */
function takeDay(deps: Pick<AppDeps, 'db' | 'config' | 'log' | 'now' | 'services'>, userId: string): boolean {
  let days = DAYS.get(deps);
  if (!days) DAYS.set(deps, (days = new Map()));
  const day = dayKeyAt(deps);
  const max = constantsOf(deps).get('EXT_AUTO_ADD_PER_ACCOUNT_PER_DAY');
  const held = days.get(userId);
  const count = held && held.day === day ? held.count : 0;
  if (count >= max) return false;
  days.set(userId, { day, count: count + 1 });
  // A past day's counts go once a new day begins (the map holds today's accounts only).
  if (!held || held.day !== day) for (const [key, value] of days) if (value.day !== day) days.delete(key);
  return true;
}

/** Gives back one of the account's day (a report that queued nothing new). */
function giveDay(deps: Pick<AppDeps, 'now'>, userId: string): void {
  const held = DAYS.get(deps)?.get(userId);
  if (held && held.count > 0) held.count -= 1;
}

/** POST /api/autofill/jobs/report (see the top): whether TailorIT will read the posting, and what the report came to. */
export async function reportJob(deps: AppDeps, userId: string, address: string): Promise<{ queued: boolean; outcome: JobReportOutcome }> {
  const answer = (outcome: JobReportOutcome) => ({ queued: outcome === 'queued' || outcome === 'waiting', outcome });
  if (!constantsOf(deps).get('EXT_AUTO_ADD_JOBS')) return answer('off');
  const link = reportableLinkOf(address);
  if (!link) return answer('unsupported');
  if (link.botRead && !newReadsAllowed(deps)) return answer('not_set_up');
  // 4. A job TailorIT has of it, open and shared (nobody's view: as an import's link is looked for, addJobByLink).
  const page = readPage(link.url, undefined, aliasValueHash(deps));
  const found = (await findPageJob(deps, '', page)) ?? (await heldJobOf(deps, page));
  if (found) {
    const job = await deps.db.one<{ owner_user_id: string | null; active: boolean }>('SELECT owner_user_id, active FROM jobs WHERE id = ?', [found.id]);
    if (job && job.owner_user_id === null && deps.db.dialect.isTrue(job.active)) return answer('known');
  }
  if (!takeDay(deps, userId)) return answer('over_cap');
  const queued = await queueLinks(deps, { urls: [link.url], origin: 'extension', addedBy: null });
  const outcome: JobReportOutcome =
    queued.queued > 0 ? 'queued' : queued.alreadyQueued > 0 ? 'waiting' : (queued.readRecently ?? 0) > 0 ? 'known' : 'unsupported';
  if (outcome !== 'queued') giveDay(deps, userId);
  return answer(outcome);
}
