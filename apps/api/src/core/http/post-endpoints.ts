// v392 WDLIST (SP v392 PLAN W-b; the owner, 2026-11-29: "List: POST https://{host}/wday/cxs/{tenant}/{site}/jobs, body
// {"appliedFacets":{},"limit":20,"offset":N,"searchText":""} (limit max 20)"): the one named list of the requests
// TailorIT's server sends as a POST. Every other outside request is a GET. The ingest client's postJson
// (features/ingest/http.ts) asks this list before anything is sent, and refuses whatever it does not allow
// (OutboundRefusedError): another host, another path, a query, a user name, a password or a port, another body.
//
// The list holds ONE entry: a Workday career site's job list (its own search, the call its page makes), read page by page
// by a Workday career site's run (adapters/workdaySite.ts), its admin's Test and discovery's check of a new site (page 1
// alone). Its body asks for the site's open jobs in Workday's order: no facet, no search words, at most 20 a page (the
// most Workday gives), from an offset under Workday's 2,000. A search is a read: it changes nothing at Workday, and the
// answer is a public list (no sign-in, no cookie: the client never sends one back).
//
// apps/api/test/structure-post-endpoints.test.ts holds the code to it: a POST is written only in the ingest client, and
// postJson is called only by the Workday career site adapter.

import { z } from 'zod';
import { isWorkdayHost } from '@tailorit/shared/sourcing';
import { OutboundRefusedError } from './outbound';

/** The most jobs a Workday list page gives (the owner: "limit max 20"). */
export const WORKDAY_LIST_PAGE_LIMIT = 20;
/** Where Workday's list stops (the owner: "The list tops out around 2,000 jobs"): no offset at or past it is asked for. */
export const WORKDAY_LIST_CEILING = 2000;
/** The last offset a list page may start at (the page of jobs 1,981 to 2,000). */
export const WORKDAY_LIST_OFFSET_MAX = WORKDAY_LIST_CEILING - WORKDAY_LIST_PAGE_LIMIT;

/** A tenant's or a career site's name in the list's path, as Workday's addresses write them. */
const NAME = '[A-Za-z0-9_-]{1,100}';
/** A tenant's own host (<tenant>[.wd<n>].myworkdayjobs.com: never www or a bare wd<n>), its first label the tenant. */
const TENANT_HOST = /^(?!(?:www|wd\d{1,3})\.)([a-z0-9-]+)\.(?:wd\d{1,3}\.)?myworkdayjobs\.com$/;

/** One request TailorIT may send as a POST: where (host, path), and the one body shape it may carry. */
export interface PostEndpoint {
  /** A short name. */
  name: string;
  /** Whether a host (lower case, no port) is one this request may go to. */
  host: (host: string) => boolean;
  /** The whole path (no query is ever allowed); its groups name what the host must agree with (see `agrees`). */
  path: RegExp;
  /** Whether the path's parts agree with the host (a tenant's own host names the tenant in the path too). */
  agrees: (host: string, match: RegExpExecArray) => boolean;
  /** The body, exactly: every key, no other. */
  body: z.ZodType<Record<string, unknown>>;
  /** The body as sent, its keys in one order (from the checked body). */
  serialize: (body: Record<string, unknown>) => string;
  /** Why this request is a POST, and what it reads. */
  why: string;
}

/** Workday's list body: the owner's, with the page's size and offset (whole numbers within Workday's limits). */
const WorkdayListBody = z.strictObject({
  appliedFacets: z.strictObject({}),
  limit: z.number().int().min(1).max(WORKDAY_LIST_PAGE_LIMIT),
  offset: z.number().int().min(0).max(WORKDAY_LIST_OFFSET_MAX),
  searchText: z.literal(''),
});

export const POST_ENDPOINTS: readonly PostEndpoint[] = [
  {
    name: 'workday_list',
    host: isWorkdayHost,
    path: new RegExp(`^/wday/cxs/(${NAME})/(${NAME})/jobs$`),
    agrees: (host, match) => {
      if (/^wd\d{1,3}\.myworkdaysite\.com$/.test(host)) return true; // the shared host: the tenant is in the path alone
      const tenant = TENANT_HOST.exec(host)?.[1];
      return tenant !== undefined && tenant === match[1]!.toLowerCase();
    },
    body: WorkdayListBody,
    serialize: (body) =>
      JSON.stringify({ appliedFacets: {}, limit: body.limit, offset: body.offset, searchText: '' }),
    why: "A Workday career site's own job list (the search its page makes): public, read page by page, 20 jobs a page.",
  },
];

/**
 * Whether a POST of `body` to `address` is allowed: `{problem}`, why it is refused (in words), else `{endpoint, sent}`,
 * its entry and the body as it is sent (the one allowed shape, its keys in one order).
 */
export function postProblem(address: string | URL, body: unknown): { problem: string } | { endpoint: PostEndpoint; sent: string } {
  let url: URL;
  try {
    url = typeof address === 'string' ? new URL(address) : address;
  } catch {
    return { problem: 'its address is not one' };
  }
  if (url.protocol !== 'https:') return { problem: 'it is not https' };
  if (url.username || url.password || url.port) return { problem: 'it names a user, a password or a port' };
  if (url.search || url.hash || /[?#]/.test(String(address))) return { problem: 'it has a query' };
  const host = url.hostname.toLowerCase();
  for (const endpoint of POST_ENDPOINTS) {
    if (!endpoint.host(host)) continue;
    const match = endpoint.path.exec(url.pathname);
    if (!match) return { problem: `${url.pathname} is not a path TailorIT may send a POST to` };
    if (!endpoint.agrees(host, match)) return { problem: "its path names another tenant than its host's" };
    const parsed = endpoint.body.safeParse(body);
    if (!parsed.success) return { problem: 'its body is not the one TailorIT may send' };
    return { endpoint, sent: endpoint.serialize(parsed.data) };
  }
  return { problem: `${host} is not a host TailorIT may send a POST to` };
}

/**
 * The body to send for a POST to `address`, its keys in the allowed order; throws OutboundRefusedError (nothing sent)
 * for anything POST_ENDPOINTS does not allow.
 */
export function assertPostAllowed(address: string | URL, body: unknown): string {
  const checked = postProblem(address, body);
  if ('problem' in checked) throw new OutboundRefusedError(`TailorIT sends no POST there: ${checked.problem}.`);
  return checked.sent;
}
