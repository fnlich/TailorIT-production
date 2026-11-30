// v392 EMBED (SP v392 PLAN E5-a; the owner: "greenhouse, or ashby embedded job should be applied by auto-fill extension
// as well. but server will recognize this job real embedded greenhouse or embedded ashby link(not career page link)"):
// the address an auto-apply task hands for a job whose Apply link is a Greenhouse board's embed form.
//
// A Greenhouse board that lives on the company's own site (its postings' absolute_url is the company's page) is applied
// to on its embed form, https://job-boards.greenhouse.io/embed/job_app?for=<board>&token=<id>: Greenhouse's own page of
// the posting with its application form (it answers without a validityToken, top-level). TailorIT stores it as the job's
// Apply link (v3.9 G6). The board's job page, /<board>/jobs/<id>, which the pinned agentApplicationUrl makes of it,
// redirects such a board to the company's page, where the form is a frame of another site that a run never acts in.
// So TailorIT's task (GET /api/autofill/agent/next, POST /api/autofill/agent/:id/opened) and the extension's runs open
// the embed form AS GIVEN, wherever the pinned rule says a run opens the posting (agentApplicationUrl,
// queueApplicationUrl: unchanged, the "can a run open it" test). Ashby needs nothing here: the pinned rule's address,
// …/<board>/<id>/application, is the application itself.
//
// Each side composes this with its own copy of the pinned rule: embedFormAddress(url) when the pinned rule gives an
// address, else the pinned rule's address. The task schema (pinned) takes any http(s) address, so Autofill API 9 is
// unchanged: an older extension re-derives the job page from the task's address (today's behaviour), and a newer one
// given an older server's job page opens it as before.
//
// This file and its folder sit outside packages/shared/src/autofill (whose files are hash-pinned): the extension copies
// them byte for byte with their record (packages/shared/contract/extension/v1/contract.json). Like its folder, it imports
// only zod and its own files (here: nothing), and parses the address itself (WHATWG URL, read off globalThis as
// ./postings.ts does).

/** The parts of a parsed address read here. */
interface EmbedAddressParts {
  readonly protocol: string;
  readonly username: string;
  readonly password: string;
  readonly hostname: string;
  readonly port: string;
  readonly pathname: string;
  readonly searchParams: { getAll(name: string): string[] };
}
const runtime = globalThis as unknown as { URL?: new (input: string) => EmbedAddressParts };

/** The longest address read (the task's own limit, AUTOFILL_AGENT_URL_MAX). */
const EMBED_ADDRESS_MAX = 2048;

/** Greenhouse's board hosts that serve an embed form, and the region each keeps ('' global, 'eu.' its EU boards). */
const EMBED_HOSTS: Readonly<Record<string, '' | 'eu.'>> = {
  'job-boards.greenhouse.io': '',
  'boards.greenhouse.io': '',
  'job-boards.eu.greenhouse.io': 'eu.',
  'boards.eu.greenhouse.io': 'eu.',
};

/** A Greenhouse board token (as TailorIT's sources keep it) and a posting id. */
const BOARD = /^[A-Za-z0-9_-]{1,200}$/;
const POSTING = /^[0-9]{1,20}$/;

/**
 * The Greenhouse embed form an address names, as TailorIT writes it: https://job-boards[.eu].greenhouse.io/embed/job_app
 * ?for=<board>&token=<id> (on job-boards, the region kept; every other parameter, a validityToken or a jr_id, gone).
 * Null for any other address: not https, a user name, password or port, another host or path, a `for` or a `token`
 * missing, given twice or not of Greenhouse's shape (a board token; a posting id of digits).
 */
export function embedFormAddress(url: string): string | null {
  if (typeof url !== 'string' || url.length === 0 || url.length > EMBED_ADDRESS_MAX || !runtime.URL) return null;
  let parsed: EmbedAddressParts;
  try {
    parsed = new runtime.URL(url.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.username !== '' || parsed.password !== '' || parsed.port !== '') return null;
  const region = EMBED_HOSTS[parsed.hostname.toLowerCase().replace(/\.+$/, '')];
  if (region === undefined || !/^\/embed\/job_app\/?$/i.test(parsed.pathname)) return null;
  const boards = parsed.searchParams.getAll('for');
  const postings = parsed.searchParams.getAll('token');
  if (boards.length !== 1 || postings.length !== 1) return null;
  const board = boards[0]!.trim();
  const posting = postings[0]!.trim();
  if (!BOARD.test(board) || !POSTING.test(posting)) return null;
  return `https://job-boards.${region}greenhouse.io/embed/job_app?for=${board}&token=${posting}`;
}

/**
 * The address a run opens for a job whose Apply link is `url`, given what the pinned rule says a run opens (`opens`:
 * agentApplicationUrl's or queueApplicationUrl's answer for `url`): null when the pinned rule opens nothing; the job's
 * Greenhouse embed form as given when its Apply link is one (embedFormAddress); else the pinned rule's address.
 */
export function taskApplyAddress(url: string, opens: string | null): string | null {
  if (opens === null) return null;
  return embedFormAddress(url) ?? opens;
}
