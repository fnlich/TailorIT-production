import { parseAtsUrl } from '@tailorit/shared/autofill';
import { BOARD_DESCRIPTORS, boardDescriptorOfHost, boardDescriptorOfPath, boardHostOf, boardUrlOf, type BoardDescriptor, type BoardSourceKind } from '@tailorit/shared/sourcing'; // v39 BULL: boardDescriptorOfPath
import type { BoardLinkRead } from './types';

// v38 FRAME (SP v38 PLAN A2): the API's link reader. A link names a posting of a board kind when
//   parseAtsUrl(url) (the extension's contract, hash-pinned: its board and posting id are the extension's, one identity)
//   reads it as a platform a board descriptor names as its `atsKind`, or else
//   the descriptor of the link's host reads it with its own `parseLink` (a platform parseAtsUrl does not know, or a link
//   form it does not read: Paylocity's /Details/<id>).
// parseAtsUrl stays as it is; a platform it reads that no board kind names yet (Taleo before v3.8's) reads as no board's.
// v39 BULL: on a host no kind claims, a kind whose links live on any host reads it by its path (BoardDescriptor.linkPath:
// Bullhorn's career portal on a company's own WordPress site).

/** The board kind that reads parseAtsUrl's kind as its own (the first in the registry's order: Workday's one-posting kind). */
function boardOfAtsKind(atsKind: string): BoardDescriptor | null {
  return (BOARD_DESCRIPTORS as readonly BoardDescriptor[]).find((board) => board.atsKind === atsKind) ?? null;
}

/** The posting a link names by the descriptor of its host, else of its path (v39 BULL), with its own `parseLink`, or null. */
function hostLinkRead(address: string): (BoardLinkRead & { descriptor: BoardDescriptor }) | null {
  const url = boardUrlOf(address);
  if (!url) return null;
  const board = boardDescriptorOfHost(boardHostOf(url)) ?? boardDescriptorOfPath(url); // v39 BULL: boardDescriptorOfPath
  const own = board?.parseLink?.(url);
  return board && own ? { kind: board.kind as BoardSourceKind, ...own, url: address, ats: null, descriptor: board } : null;
}

// v391 SR (SP v391 PLAN K-sr, K9): a kind whose own reader comes first on its hosts (BoardDescriptor.parseLinkFirst:
// SmartRecruiters, whose /<Company>/<uuid> the pinned parseAtsUrl reads as a number when the uuid's first group is all
// digits). A link it reads is its posting; parseAtsUrl's reading rides along only where it names the same posting.
function firstLinkRead(address: string): BoardLinkRead | null {
  const url = boardUrlOf(address);
  const board = url ? boardDescriptorOfHost(boardHostOf(url)) : null;
  const own = board?.parseLinkFirst ? board.parseLink?.(url!) : null;
  if (!board || !own) return null;
  const ats = parseAtsUrl(address);
  const same = ats !== null && ats.kind === board.atsKind && ats.board === own.board && ats.externalId === own.externalId;
  return { kind: board.kind as BoardSourceKind, ...own, url: address, ats: same ? ats : null };
}

/** The posting a link names on a board kind's platform (see the top), or null. */
export function readBoardLink(address: string): BoardLinkRead | null {
  const first = firstLinkRead(address); // v391 SR (K9)
  if (first) return first;
  const ats = parseAtsUrl(address);
  if (ats) {
    const board = boardOfAtsKind(ats.kind);
    // v39 WORK (SP v39 PLAN W1): a link parseAtsUrl reads with no board, on a host another board kind claims with a
    // reader of its own and no atsKind (Workable's job search: parseAtsUrl reads jobs.workable.com/view/<id> as Workable's
    // with no account), is that kind's posting.
    if (ats.board === null) {
      const own = hostLinkRead(address);
      if (own && own.kind !== board?.kind && !own.descriptor.atsKind) {
        const { descriptor: _descriptor, ...read } = own;
        return { ...read, ats };
      }
    }
    return board
      ? { kind: board.kind as BoardSourceKind, board: ats.board, externalId: ats.externalId, canonical: ats.canonical, url: address, ats }
      : null;
  }
  const own = hostLinkRead(address);
  if (!own) return null;
  const { descriptor: _descriptor, ...read } = own;
  return read;
}
