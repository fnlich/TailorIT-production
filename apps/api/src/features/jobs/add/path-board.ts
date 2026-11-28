import type { JobVerifyReason } from '@tailorit/shared';
import { boardDescriptorOfHost, boardDescriptorOfPath, boardHostOf, boardUrlOf } from '@tailorit/shared/sourcing';
import type { AppDeps } from '../../../core/context';
import { isOptedOut } from '../../../core/http/reader/index';

// v39 BULL (SP v39 PLAN P "Bullhorn OSCP", item 4): the link verifier's path hook. A board kind whose links live on a
// company's own site and are recognised by their path (BoardDescriptor.linkPath: Bullhorn's career portal,
// …/wp-content/plugins/bullhorn-oscp/#/jobs/<id>) is read by its board's descriptor (jobs/add/board-link.ts, through the
// API's link reader); jobs/add/page.ts readPageToSharedJob asks this first, on every path a link takes (Add job, the
// extension's add, MCP, imports, the link queue, Retry read, an admin's approval), so a site that asked TailorIT not to
// read it (crawl_opt_outs, the site reader's own list) is never read: nothing is sent, not even its robots.txt.

/** The reason a path board's link is not read (its site opted out), or null for any other link (read as before). */
export async function pathBoardRefusal(deps: Pick<AppDeps, 'db'>, link: string): Promise<JobVerifyReason | null> {
  const url = boardUrlOf(link);
  if (!url || boardDescriptorOfHost(boardHostOf(url)) || !boardDescriptorOfPath(url)) return null;
  return (await isOptedOut(deps.db, boardHostOf(url))) ? 'opted_out' : null;
}
