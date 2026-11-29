import { canonicalJobUrl, linkKey } from '@tailorit/shared';
import { BOARD_DESCRIPTORS, boardDescriptorOf, GREENHOUSE_BOARD, type BoardDescriptor } from '@tailorit/shared/sourcing'; // v39 GH: GREENHOUSE_BOARD; v391 NPLAT: boardDescriptorOf
import type { AppDeps } from '../../../core/context';
import type { DailyStep } from '../../../core/feature';
import { aliasValueHash } from '../../autofill/alias-key';
import { storedPageAddress } from '../../autofill/lookup';
import { storedSourceJobId } from '../../ingest/normalize';
import { projectJobs } from '../search-projection/project';
import { queueJobLinks } from './queue'; // v391 SR

// v38 ATS-D (SP v38 FRAME's open item 3): when a platform gains a clean link (its board descriptor's cleanLink: REQUEST.md
// "Clean job link", applied by canonicalJobUrl and linkKey from then on), the links TailorIT stored of it before keep
// their old form and key, so a new add of the same posting would not find them. This one-off pass re-cleans them, once
// per platform, on a server updated in place: only the rows on the hosts of the platforms not yet done (the mark's list),
// each with the one shared function its writer uses (not an SQL copy), in batches of PASS_BATCH rows, a transaction each:
//   - jobs.apply_url (and the job's search row: projectJobs), applications.posting_url (canonicalJobUrl);
//   - job_keys' `link` keys, job_link_rejections, the page reviews' subjects ('page:<link key>') (linkKey);
//   - job_link_aliases (storedPageAddress), only where the new alias keeps every parameter as written (a hashed value is
//     never hashed again);
//   - job_verifications' link and key ("Couldn't verify": canonicalJobUrl, linkKey);
//   - the open rows of the link queue (its link and key);
//   - the career sites' and published page copies' links whose id is their link's key (careerPostingIdOf's form).
// Nothing is merged: a key, an alias, a rejection, a review, a queued link or a posting id whose clean form another row
// holds already is left as it was, counted and logged as a duplicate (two jobs that are one posting stay two jobs, for an
// admin to see). The pass is idempotent (a clean link stays as it is), so one cut short runs again whole at the next daily
// pass. Done, it writes app_settings `v38:board-links` with the platforms it cleaned, what changed and the duplicates by
// table; a later platform's clean link runs it again for that platform's hosts alone. A database with no job and no
// tracker entry (a new install) writes nothing.
//
// v39 GH (SP v39 PLAN G2, G6): Greenhouse's clean link (an embed link, /embed/job_app?for=<board>&token=<id>&..., is its
// posting's embed form, `for` and `token` alone, keyed as its job-board page: shared sourcing/boards/greenhouse.ts; the
// embed form, a company-site board's Apply link, is left as it is) re-cleans its hosts' rows under a mark of its own,
// `v39:greenhouse-embeds` (the same tables; the v38 mark's list never names Greenhouse). Where a stored link still names
// the posting (a tracker entry added by hand keeps its link as given: its canonical form, `token` included), it becomes
// the posting's link, so the posting's next add finds the entry. A link the add pipeline stored before v3.9 lost its
// posting (its shared form dropped `token`: `…/embed/job_app?for=<board>`) and nothing kept it elsewhere (SP v39 build
// GH.md, the G2 survey): those rows stay as they are, counted in the mark and logged once ("add those links again").

const MARK = 'v38:board-links';
/** v39 GH (G2): Greenhouse's own pass's mark, and the kinds whose pass is not the v38 mark's. */
const GREENHOUSE_MARK = 'v39:greenhouse-embeds';
/** v391 INT: and every kind of V391_LINK_PASSES (each under a mark of its own, below). */
const ownPassKinds = (): ReadonlySet<string> => new Set(['greenhouse', ...V391_LINK_PASSES.map((pass) => pass.kind)]);
const PASS_BATCH = 1000;

/** The tables the pass rewrites, by name (the mark's and the log's words). */
type Table = 'jobs' | 'applications' | 'keys' | 'aliases' | 'verifications' | 'rejections' | 'reviews' | 'queue' | 'links';

interface Tally {
  changed: number;
  duplicates: Partial<Record<Table, number>>;
}

const changedIn = (tally: Tally, count = 1) => {
  tally.changed += count;
};
const duplicateIn = (tally: Tally, table: Table) => {
  tally.duplicates[table] = (tally.duplicates[table] ?? 0) + 1;
};

/**
 * The board kinds that clean their links (a descriptor's cleanLink), with their hosts' pattern: those the v38 mark lists
 * (v39 GH: Greenhouse's pass has a mark of its own, greenhouseEmbedsPass).
 */
export function cleaningBoards(): Array<{ kind: string; hosts: string }> {
  return (BOARD_DESCRIPTORS as readonly BoardDescriptor[])
    .filter((board) => board.cleanLink && board.hosts && !ownPassKinds().has(board.kind))
    .map((board) => ({ kind: board.kind, hosts: board.hosts! }));
}

/** One pattern over the hosts of `boards` (each reads the same in PostgreSQL: the registry's rule). */
const hostsPattern = (boards: ReadonlyArray<{ hosts: string }>) => boards.map((board) => `(?:${board.hosts})`).join('|');

/** The query's parameters and fragment of an address, as written ("a=1", "#/jobs/1"). */
function writtenParts(address: string): string[] {
  const hash = address.indexOf('#');
  const fragment = hash < 0 ? [] : [address.slice(hash)];
  const before = hash < 0 ? address : address.slice(0, hash);
  const query = before.indexOf('?');
  return [...(query < 0 ? [] : before.slice(query + 1).split('&').filter(Boolean)), ...fragment];
}

async function rewriteJobs(deps: AppDeps, hosts: string, tally: Tally): Promise<void> {
  for (let after = 0; ; ) {
    const rows = await deps.db.all<{ id: number; apply_url: string }>(
      'SELECT id, apply_url FROM jobs WHERE id > ? AND apply_host ~ CAST(? AS text) ORDER BY id LIMIT ?',
      [after, hosts, PASS_BATCH],
    );
    if (rows.length === 0) return;
    after = Number(rows[rows.length - 1]!.id);
    const changes = rows
      .map((row) => ({ id: Number(row.id), before: row.apply_url, url: canonicalJobUrl(row.apply_url) }))
      .filter((row): row is { id: number; before: string; url: string } => row.url !== null && row.url !== row.before);
    if (changes.length === 0) continue;
    await deps.db.tx(
      async (t) => {
        for (const change of changes) await t.run('UPDATE jobs SET apply_url = ? WHERE id = ?', [change.url, change.id]);
        await projectJobs(t, changes.map((change) => change.id));
      },
      { label: 'board links: jobs' },
    );
    changedIn(tally, changes.length);
  }
}

async function rewriteEntries(deps: AppDeps, hosts: string, tally: Tally): Promise<void> {
  for (let after = 0; ; ) {
    const rows = await deps.db.all<{ seq: number; id: string; posting_url: string }>(
      `SELECT seq, id, posting_url FROM applications
       WHERE seq > ? AND posting_url <> '' AND tailorit_url_host(posting_url) ~ CAST(? AS text) ORDER BY seq LIMIT ?`,
      [after, hosts, PASS_BATCH],
    );
    if (rows.length === 0) return;
    after = Number(rows[rows.length - 1]!.seq);
    const changes = rows
      .map((row) => ({ id: row.id, before: row.posting_url, url: canonicalJobUrl(row.posting_url) }))
      .filter((row): row is { id: string; before: string; url: string } => row.url !== null && row.url !== row.before);
    if (changes.length === 0) continue;
    await deps.db.tx(
      async (t) => {
        for (const change of changes) await t.run('UPDATE applications SET posting_url = ? WHERE id = ?', [change.url, change.id]);
      },
      { label: 'board links: tracker' },
    );
    changedIn(tally, changes.length);
  }
}

async function rewriteKeys(deps: AppDeps, hosts: string, tally: Tally): Promise<void> {
  for (let after = ''; ; ) {
    // On the primary key's order (key_kind, key): each batch is a range of the index, never a sort of every key.
    const rows = await deps.db.all<{ key: string }>(
      `SELECT key FROM job_keys WHERE key_kind = 'link' AND key > ? AND tailorit_url_host(key) ~ CAST(? AS text) ORDER BY key LIMIT ?`,
      [after, hosts, PASS_BATCH],
    );
    if (rows.length === 0) return;
    after = rows[rows.length - 1]!.key;
    const changes = rows
      .map((row) => ({ before: row.key, key: linkKey(row.key) }))
      .filter((row): row is { before: string; key: string } => row.key !== null && row.key !== row.before);
    if (changes.length === 0) continue;
    await deps.db.tx(
      async (t) => {
        for (const change of changes) {
          const { changes: moved } = await t.run(
            `UPDATE job_keys SET key = ? WHERE key_kind = 'link' AND key = ?
               AND NOT EXISTS (SELECT 1 FROM job_keys o WHERE o.key_kind = 'link' AND o.key = ?)`,
            [change.key, change.before, change.key],
          );
          if (moved > 0) changedIn(tally);
          else duplicateIn(tally, 'keys');
        }
      },
      { label: 'board links: keys' },
    );
  }
}

async function rewriteAliases(deps: AppDeps, hosts: string, tally: Tally): Promise<void> {
  const hash = aliasValueHash(deps);
  for (let after = 0; ; ) {
    const rows = await deps.db.all<{ id: number; alias: string }>(
      'SELECT id, alias FROM job_link_aliases WHERE id > ? AND tailorit_url_host(alias) ~ CAST(? AS text) ORDER BY id LIMIT ?',
      [after, hosts, PASS_BATCH],
    );
    if (rows.length === 0) return;
    after = Number(rows[rows.length - 1]!.id);
    const changes = rows
      .map((row) => ({ id: Number(row.id), before: row.alias, alias: storedPageAddress(row.alias, hash) }))
      .filter((row): row is { id: number; before: string; alias: string } => {
        if (row.alias === null || row.alias === row.before || !row.alias.startsWith('https://')) return false;
        // Only an alias whose parameters (and fragment) were dropped, never one whose value was written anew.
        const kept = new Set(writtenParts(row.before));
        return writtenParts(row.alias).every((part) => kept.has(part));
      });
    if (changes.length === 0) continue;
    await deps.db.tx(
      async (t) => {
        for (const change of changes) {
          const { changes: moved } = await t.run(
            `UPDATE job_link_aliases SET alias = ? WHERE id = ?
               AND NOT EXISTS (SELECT 1 FROM job_link_aliases o WHERE o.user_id = job_link_aliases.user_id AND o.alias = ?)`,
            [change.alias, change.id, change.alias],
          );
          if (moved > 0) changedIn(tally);
          else duplicateIn(tally, 'aliases');
        }
      },
      { label: 'board links: aliases' },
    );
  }
}

async function rewriteVerifications(deps: AppDeps, hosts: string, tally: Tally): Promise<void> {
  for (let after = 0; ; ) {
    const rows = await deps.db.all<{ job_id: number; url: string; url_key: string }>(
      'SELECT job_id, url, url_key FROM job_verifications WHERE job_id > ? AND host ~ CAST(? AS text) ORDER BY job_id LIMIT ?',
      [after, hosts, PASS_BATCH],
    );
    if (rows.length === 0) return;
    after = Number(rows[rows.length - 1]!.job_id);
    const changes = rows
      .map((row) => {
        const url = canonicalJobUrl(row.url) ?? row.url;
        return { jobId: Number(row.job_id), url, key: linkKey(url) ?? row.url_key, before: row };
      })
      .filter((row) => row.url.startsWith('https://') && (row.url !== row.before.url || row.key !== row.before.url_key));
    if (changes.length === 0) continue;
    await deps.db.tx(
      async (t) => {
        for (const change of changes) await t.run('UPDATE job_verifications SET url = ?, url_key = ? WHERE job_id = ?', [change.url, change.key, change.jobId]);
      },
      { label: "board links: couldn't verify" },
    );
    changedIn(tally, changes.length);
  }
}

async function rewriteRejections(deps: AppDeps, hosts: string, tally: Tally): Promise<void> {
  const rows = await deps.db.all<{ url_key: string }>(
    'SELECT url_key FROM job_link_rejections WHERE tailorit_url_host(url_key) ~ CAST(? AS text) ORDER BY url_key',
    [hosts],
  );
  for (const row of rows) {
    const key = linkKey(row.url_key);
    if (!key || key === row.url_key) continue;
    const { changes } = await deps.db.run(
      `UPDATE job_link_rejections SET url_key = ? WHERE url_key = ?
         AND NOT EXISTS (SELECT 1 FROM job_link_rejections o WHERE o.url_key = ?)`,
      [key, row.url_key, key],
    );
    if (changes > 0) changedIn(tally);
    else duplicateIn(tally, 'rejections');
  }
}

async function rewriteReviews(deps: AppDeps, hosts: string, tally: Tally): Promise<void> {
  const rows = await deps.db.all<{ id: number; kind: string; subject_key: string }>(
    `SELECT id, kind, subject_key FROM job_reviews
     WHERE subject_key LIKE 'page:%' AND tailorit_url_host(substr(subject_key, 6)) ~ CAST(? AS text) ORDER BY id`,
    [hosts],
  );
  for (const row of rows) {
    const key = linkKey(row.subject_key.slice('page:'.length));
    const subject = key ? `page:${key}` : null;
    if (!subject || subject === row.subject_key) continue;
    const { changes } = await deps.db.run(
      `UPDATE job_reviews SET subject_key = ? WHERE id = ?
         AND (state <> 'pending' OR NOT EXISTS (SELECT 1 FROM job_reviews o WHERE o.kind = ? AND o.subject_key = ? AND o.state = 'pending'))`,
      [subject, row.id, row.kind, subject],
    );
    if (changes > 0) changedIn(tally);
    else duplicateIn(tally, 'reviews');
  }
}

/** The link queue's open rows (a done row keeps the link it was read as). */
async function rewriteQueue(deps: AppDeps, hosts: string, tally: Tally): Promise<void> {
  const rows = await deps.db.all<{ id: number; url: string; url_key: string }>(
    "SELECT id, url, url_key FROM job_link_queue WHERE state <> 'done' AND host ~ CAST(? AS text) ORDER BY id",
    [hosts],
  );
  for (const row of rows) {
    const url = canonicalJobUrl(row.url) ?? row.url;
    const key = linkKey(url) ?? row.url_key;
    if (!url.startsWith('https://') || (url === row.url && key === row.url_key)) continue;
    const { changes } = await deps.db.run(
      `UPDATE job_link_queue SET url = ?, url_key = ? WHERE id = ? AND state <> 'done'
         AND NOT EXISTS (SELECT 1 FROM job_link_queue o WHERE o.url_key = ? AND o.state <> 'done' AND o.id <> ?)`,
      [url, key, row.id, key, row.id],
    );
    if (changes > 0) changedIn(tally);
    else duplicateIn(tally, 'queue');
  }
}

/** The career sites' and published page copies' links whose id is their link's key (career/run.ts careerPostingIdOf). */
async function rewritePostingIds(deps: AppDeps, hosts: string, tally: Tally): Promise<void> {
  const rows = await deps.db.all<{ source_id: number; source_job_id: string }>(
    `SELECT l.source_id, l.source_job_id FROM job_source_links l JOIN job_sources s ON s.id = l.source_id
     WHERE s.kind IN ('career_site', 'ext_page') AND l.source_job_id LIKE 'https://%'
       AND tailorit_url_host(l.source_job_id) ~ CAST(? AS text)
     ORDER BY l.source_id, l.source_job_id`,
    [hosts],
  );
  for (const row of rows) {
    const key = linkKey(row.source_job_id);
    // A long id is kept as its start and its hash (storedSourceJobId): never written anew.
    if (!key || key === row.source_job_id || storedSourceJobId(key) !== key || storedSourceJobId(row.source_job_id) !== row.source_job_id) continue;
    const { changes } = await deps.db.run(
      `UPDATE job_source_links SET source_job_id = ? WHERE source_id = ? AND source_job_id = ?
         AND NOT EXISTS (SELECT 1 FROM job_source_links o WHERE o.source_id = ? AND o.source_job_id = ?)`,
      [key, row.source_id, row.source_job_id, row.source_id, key],
    );
    if (changes > 0) changedIn(tally);
    else duplicateIn(tally, 'links');
  }
}

/** The platforms a server cleaned its stored links for already (the mark's list). */
async function cleanedKinds(deps: AppDeps): Promise<Set<string>> {
  const row = await deps.db.one<{ value: unknown }>('SELECT value FROM app_settings WHERE key = ?', [MARK]);
  const value = typeof row?.value === 'string' ? (JSON.parse(row.value) as unknown) : row?.value;
  const kinds = value && typeof value === 'object' && Array.isArray((value as { kinds?: unknown }).kinds) ? (value as { kinds: unknown[] }).kinds : [];
  return new Set(kinds.filter((kind): kind is string => typeof kind === 'string'));
}

/** Every table's rows on `hosts` re-cleaned (see the top), into `tally`; the duplicates logged with `what`. */
async function rewriteStoredLinks(deps: AppDeps, hosts: string, tally: Tally, what: string): Promise<void> {
  await rewriteJobs(deps, hosts, tally);
  await rewriteEntries(deps, hosts, tally);
  await rewriteKeys(deps, hosts, tally);
  await rewriteAliases(deps, hosts, tally);
  await rewriteVerifications(deps, hosts, tally);
  await rewriteRejections(deps, hosts, tally);
  await rewriteReviews(deps, hosts, tally);
  await rewriteQueue(deps, hosts, tally);
  await rewritePostingIds(deps, hosts, tally);
  const duplicates = Object.values(tally.duplicates).reduce((sum, count) => sum + (count ?? 0), 0);
  if (duplicates > 0) {
    const where = Object.entries(tally.duplicates)
      .map(([table, count]) => `${table} ${count}`)
      .join(', ');
    deps.log.warn(`[jobs] ${what}: ${duplicates} link(s) left as they were (their clean form is another row's already: ${where})`);
  }
}

/** Writes a pass's mark (app_settings, json). */
async function writeMark(deps: AppDeps, key: string, value: Record<string, unknown>, at: string): Promise<void> {
  await deps.db.run(
    `INSERT INTO app_settings(key, value, updated_at) VALUES (?, CAST(? AS json), ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, JSON.stringify(value), at],
  );
}

/** Whether a database has anything to re-clean: a job or a tracker entry (a new install has none). */
async function hasStoredLinks(deps: AppDeps): Promise<boolean> {
  return (await deps.db.one('SELECT 1 FROM jobs UNION ALL SELECT 1 FROM applications LIMIT 1')) !== undefined;
}

/** The v38 mark's platforms not done yet (see the top): rows changed. */
async function boardLinksPass(deps: AppDeps): Promise<number> {
  const boards = cleaningBoards();
  const done = await cleanedKinds(deps);
  const todo = boards.filter((board) => !done.has(board.kind));
  if (todo.length === 0 || !(await hasStoredLinks(deps))) return 0;
  const tally: Tally = { changed: 0, duplicates: {} };
  await rewriteStoredLinks(deps, hostsPattern(todo), tally, 'board links');
  const at = deps.now().toISOString();
  const kinds = [...new Set([...done, ...todo.map((board) => board.kind)])];
  await writeMark(deps, MARK, { done: at, kinds, changed: tally.changed, duplicates: tally.duplicates }, at);
  return tally.changed;
}

/**
 * v39 GH (G2): the rows on Greenhouse's hosts whose stored link is an embed link with no posting (the add pipeline's
 * shared form before v3.9, `…/embed/job_app?for=<board>`), by table, after the pass: the jobs (Apply links), the Couldn't
 * verify rows, the link queue's open rows and the import rows.
 */
async function embedsWithoutPosting(deps: AppDeps, hosts: string): Promise<Record<string, number>> {
  // v39 GH (G6): an embed link that names its posting (`token=`: a company-site board's Apply link) is none of them.
  const count = async (sql: string) => Number((await deps.db.one<{ n: number }>(sql, [hosts, '%/embed/job_app%', '%token=%']))?.n ?? 0);
  return {
    jobs: await count('SELECT count(*) AS n FROM jobs WHERE apply_host ~ CAST(? AS text) AND apply_url LIKE ? AND apply_url NOT LIKE ?'),
    verifications: await count('SELECT count(*) AS n FROM job_verifications WHERE host ~ CAST(? AS text) AND url LIKE ? AND url NOT LIKE ?'),
    queue: await count("SELECT count(*) AS n FROM job_link_queue WHERE state <> 'done' AND host ~ CAST(? AS text) AND url LIKE ? AND url NOT LIKE ?"),
    imports: await count('SELECT count(*) AS n FROM job_import_rows WHERE tailorit_url_host(url) ~ CAST(? AS text) AND url LIKE ? AND url NOT LIKE ?'),
  };
}

/**
 * v39 GH (SP v39 PLAN G2): Greenhouse's stored links re-cleaned once under its own mark (see the top): rows changed;
 * nothing once marked, or on a new install. The mark keeps what changed, the duplicates and the rows whose embed link
 * names no posting (logged once: those links are added again by hand).
 */
export async function greenhouseEmbedsPass(deps: AppDeps): Promise<number> {
  if (await deps.db.one('SELECT 1 FROM app_settings WHERE key = ?', [GREENHOUSE_MARK])) return 0;
  if (!(await hasStoredLinks(deps))) return 0;
  const hosts = GREENHOUSE_BOARD.hosts!;
  const tally: Tally = { changed: 0, duplicates: {} };
  await rewriteStoredLinks(deps, hosts, tally, 'Greenhouse embed links');
  const withoutPosting = await embedsWithoutPosting(deps, hosts);
  const left = Object.values(withoutPosting).reduce((sum, count) => sum + count, 0);
  if (left > 0) {
    const where = Object.entries(withoutPosting)
      .filter(([, count]) => count > 0)
      .map(([table, count]) => `${table} ${count}`)
      .join(', ');
    deps.log.warn(`[jobs] Greenhouse embed links: ${left} stored link(s) name no posting (kept so before v3.9: ${where}); add those links again`);
  }
  const at = deps.now().toISOString();
  await writeMark(deps, GREENHOUSE_MARK, { done: at, kinds: ['greenhouse'], changed: tally.changed, duplicates: tally.duplicates, withoutPosting }, at);
  return tally.changed;
}

// v391 INT (SP v391 PLAN "Wave-2 settlements" 4; INT-BRIEF §3.4) ------------------------------------------------------
// The kinds whose clean link changed in v3.9.1 re-clean their stored links once each, under a mark of their own, in ONE
// list (V391_LINK_PASSES, in package order), run by one pass (kindLinksPass): the same tables and rules as above, on the
// kind's hosts alone (a pass never rewrites another kind's rows), then what else its kind's pass does (`more`). A kind
// on the list is never the v38 mark's (ownPassKinds).
// v391 SR (SP v391 PLAN K-sr, K14; Wave-2 settlement 4) -------------------------------------------------------------
// SmartRecruiters' clean link became the owner's https://jobs.smartrecruiters.com/<Company>/<postingId> (a posting's
// page loses its slug; a one-click application and a referral page become /<Company>/<uuid>): its stored links are
// re-cleaned once under a mark of its own, `v391:clean-links-smartrecruiters` (the same tables; the v38 mark listed it
// for v3.8's form). Its one-click links were never read before (a bot check guards their page): their Couldn't verify
// notes (reason `bot_check`, "Checks for robots", no Retry read) are re-opened (`unavailable`: Retry read shown) and a
// person's own job of each is queued for one read (origin `recheck`, as robots-pass.ts queues its own), now that the
// Posting API reads them by their uuid.

// v391 DAYFORCE (SP v391 PLAN K-dayforce, K14): Dayforce's clean link keeps a link's locale and names en-US where the
// link named none (https://jobs.dayforcehcm.com/{locale}/{company}/{site}/jobs/{id}, the owner's rule). The links stored
// before v3.9.1 without a locale (Add job's, a tracker entry's, a verification's...) are re-cleaned once on Dayforce's
// host under a mark of its own (the v38 mark lists Dayforce as done already): the same tables, the same rules (nothing
// merged; a duplicate left as it was, counted and logged).
// v391 DOVER (SP v391 PLAN K-dover, K12; the wave-2 settlement 4) ----------------------------------------------------
// Every Dover link form now cleans to the job's page on jobs.dover.com (shared sourcing/boards/dover.ts: the owner's
// app.dover.com/apply/<company>/<job>, the same page on app.dover.com or a company's <sub>.dover.com, jobs.dover.com's
// ?src=): v3.9 kept such a link on its own host. This one-off pass re-cleans the rows stored on Dover's hosts once, under a
// mark of its own (`v391:clean-links-dover`; the v38 mark's list never names Dover again), in the same tables; the host
// a Couldn't verify note and an open queued read keep beside their link follows the link (Dover's is the only clean link
// that moves its host). Nothing is merged (as above); a new install writes nothing.

// v391 NPLAT (SP v391 PLAN N-a, N-b): SAP SuccessFactors (every SAP career host, sapsf.com's too) and UKG Ready (its
// saashr.com hosts; `lang` dropped) under theirs.

/** What a kind's pass does besides cleaning its links (see above): rows it changed, and its counts for the mark's record. */
interface OwnPassMore {
  changed: number;
  record: Record<string, number>;
}

/** v391 INT: a kind re-cleaned once under its own mark (see above), and what else its pass does after the links. */
export interface OwnLinkPass {
  readonly kind: string;
  readonly mark: string;
  readonly more?: (deps: AppDeps, hosts: string, cleaned: number) => Promise<OwnPassMore>;
}

/** v391 SR: SmartRecruiters' own pass's mark (app_settings). */
export const SMARTRECRUITERS_CLEAN_MARK = 'v391:clean-links-smartrecruiters';

/** v391 INT: every v3.9.1 own-mark pass, in package order (SR, DAYFORCE, DOVER, NPLAT). */
export const V391_LINK_PASSES: readonly OwnLinkPass[] = [
  { kind: 'smartrecruiters', mark: SMARTRECRUITERS_CLEAN_MARK, more: (deps, hosts) => reopenBotCheckNotes(deps, hosts) }, // v391 SR
  { kind: 'dayforce', mark: 'v391:clean-links-dayforce' }, // v391 DAYFORCE
  { kind: 'dover', mark: 'v391:clean-links-dover', more: (deps, hosts, cleaned) => followLinkHosts(deps, hosts, cleaned) }, // v391 DOVER
  { kind: 'successfactors', mark: 'v391:clean-links-successfactors' }, // v391 NPLAT
  { kind: 'ukgready', mark: 'v391:clean-links-ukgready' }, // v391 NPLAT
];

/** v391 SR: the `bot_check` notes on `hosts` re-opened, and a person's own job of each queued for one read. */
async function reopenBotCheckNotes(deps: AppDeps, hosts: string): Promise<OwnPassMore> {
  let reopened = 0;
  let queued = 0;
  for (let after = 0; ; ) {
    const rows = await deps.db.all<{ job_id: number; url: string; owner: string | null }>(
      `SELECT v.job_id, v.url, j.owner_user_id AS owner FROM job_verifications v JOIN jobs j ON j.id = v.job_id
       WHERE v.reason = 'bot_check' AND v.job_id > ? AND v.host ~ CAST(? AS text) ORDER BY v.job_id LIMIT ?`,
      [after, hosts, PASS_BATCH],
    );
    if (rows.length === 0) break;
    after = Number(rows[rows.length - 1]!.job_id);
    // The reads first (a pass cut short before its update queues them again: one open row per link and job), then the notes.
    queued += await queueJobLinks(
      deps,
      rows.filter((row) => row.owner !== null).map((row) => ({ jobId: Number(row.job_id), url: row.url })),
      'recheck',
    );
    reopened += (
      await deps.db.run(
        `UPDATE job_verifications SET reason = 'unavailable', checked_at = CAST(? AS timestamptz)
         WHERE reason = 'bot_check' AND job_id = ANY(CAST(string_to_array(?, ',') AS bigint[]))`,
        [deps.now().toISOString(), rows.map((row) => row.job_id).join(',')],
      )
    ).changes;
  }
  if (reopened > 0) deps.log.info(`[jobs] SmartRecruiters links: ${reopened} one-click notes re-opened, ${queued} queued to read again`);
  return { changed: reopened, record: { reopened, queued } };
}

/** v391 DOVER: the rows on `hosts` whose kept host is not their link's (a Couldn't verify note's, an open queued read's): set to it. */
async function followLinkHosts(deps: AppDeps, hosts: string, cleaned: number): Promise<OwnPassMore> {
  const notes = await deps.db.run(
    'UPDATE job_verifications SET host = tailorit_url_host(url) WHERE host ~ CAST(? AS text) AND tailorit_url_host(url) IS NOT NULL AND host <> tailorit_url_host(url)',
    [hosts],
  );
  const queued = await deps.db.run(
    `UPDATE job_link_queue SET host = tailorit_url_host(url)
     WHERE state <> 'done' AND host ~ CAST(? AS text) AND tailorit_url_host(url) IS NOT NULL AND host <> tailorit_url_host(url)`,
    [hosts],
  );
  if (cleaned > 0) deps.log.info(`[jobs] Dover links: ${cleaned} stored link(s) cleaned to their job's page on jobs.dover.com`);
  return { changed: 0, record: { hostsMoved: notes.changes + queued.changes } };
}

/**
 * v391 INT: one kind's stored links re-cleaned once under its own mark (V391_LINK_PASSES), then its pass's `more`: rows
 * changed; nothing once marked, or on a new install. `mark` defaults to the kind's own on the list.
 */
export async function kindLinksPass(deps: AppDeps, kind: string, mark?: string): Promise<number> {
  const pass = V391_LINK_PASSES.find((each) => each.kind === kind);
  const key = mark ?? pass?.mark;
  if (!key) throw new Error(`The ${kind} board has no clean-link pass of its own.`);
  if (await deps.db.one('SELECT 1 FROM app_settings WHERE key = ?', [key])) return 0;
  const board = boardDescriptorOf(kind);
  if (!board?.hosts || !board.cleanLink || !(await hasStoredLinks(deps))) return 0;
  const tally: Tally = { changed: 0, duplicates: {} };
  await rewriteStoredLinks(deps, board.hosts, tally, `${board.label} links`);
  const more = pass?.more ? await pass.more(deps, board.hosts, tally.changed) : { changed: 0, record: {} };
  const at = deps.now().toISOString();
  await writeMark(deps, key, { done: at, kinds: [kind], changed: tally.changed, duplicates: tally.duplicates, ...more.record }, at);
  return tally.changed + more.changed;
}

/** v391 SR: SmartRecruiters' pass (its one-click notes re-opened too): kindLinksPass of its kind. */
export const smartRecruitersLinksPass = (deps: AppDeps): Promise<number> => kindLinksPass(deps, 'smartrecruiters');
/** v391 DOVER: Dover's pass (the hosts its notes and queued reads keep follow their links): kindLinksPass of its kind. */
export const doverCleanLinksPass = (deps: AppDeps): Promise<number> => kindLinksPass(deps, 'dover');
// end v391 INT

/**
 * The daily step (see the top): rows changed; nothing once every cleaning platform is done (the v38 mark's platforms,
 * then v39 GH: Greenhouse's under its own mark; v391 INT: each V391_LINK_PASSES kind under its own).
 */
export const boardLinksStep: DailyStep = {
  name: 'links-board-clean',
  async run(deps) {
    let changed = await boardLinksPass(deps);
    changed += await greenhouseEmbedsPass(deps); // v39 GH (G2)
    for (const pass of V391_LINK_PASSES) changed += await kindLinksPass(deps, pass.kind); // v391 INT: SR, DAYFORCE, DOVER, NPLAT
    return changed;
  },
};
