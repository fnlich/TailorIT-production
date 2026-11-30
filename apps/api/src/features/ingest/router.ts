import { rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { type Request, type RequestHandler, type Router } from 'express';
import { z } from 'zod';
import {
  AdminRunSourcesBodySchema,
  AdminRunsQuerySchema,
  AdminSourcesAllBodySchema,
  AdminSourcesBulkBodySchema,
  AdminSourcesFilterSchema,
  AdminSourcesQuerySchema,
  AdminSourcesImportJsonBodySchema, // v37 TRANSFER
  hasUnstorableText, // v37 FIX-37B (F5)
  IsoDate,
  ImportMappingInputSchema,
  JOB_SOURCE_TERMS_STATUSES,
} from '@tailorit/shared';
import { adminRouter, type AdminActor } from '../../core/admin/index';
import { nowIso, type AppDeps } from '../../core/context';
import { getFileStore } from '../../core/files/index';
import { contentDisposition } from '../../core/files/names'; // v37 TRANSFER
import { refuse } from '../../core/http/refuse';
import { conflict, notFound, validationFailed } from '../../core/http/errors';
import { parseInput } from '../../core/http/validate';
import { ashbyBoard } from './adapters/ashby';
import { greenhouseToken } from './adapters/greenhouse';
import { ADAPTERS } from './adapters/index';
import { leverSite } from './adapters/lever';
import { importFilePath, tablePostings } from './adapters/tabular';
import { workableAccount } from './adapters/workable';
import { workdaySiteOfPage } from './adapters/workdaySite'; // v35 ADMIN
import { boardDescriptorOfHost, sourceNameOf } from '@tailorit/shared/sourcing'; // v38 FRAME; v38 FIX-APP: sourceNameOf
import { API_BOARDS, boardOfInput, boardSourceConfig, type ApiBoardDescriptor } from './boards/index'; // v38 FRAME: the board registry
import { boardNameOf } from './discovery/boards'; // v35 ADMIN
import { isLinkKeeper, sourcesOfBoard } from './discovery/offer'; // v35 ADMIN
import { waitingOfSources } from './waiting'; // v35 ADMIN
import { HimalayasConfigSchema, himalayasCountry } from './adapters/himalayas'; // v30 S4
import { JobicyConfigSchema } from './adapters/jobicy'; // v30 S4
import { UsajobsConfigSchema } from './adapters/usajobs'; // v30 S4
import { CAREER_CONFIG_LIST_MAX, careerSiteConfigOf } from './career/config'; // v30 FIX-A (REQ-5)
import { careerSiteRefusalOfHost, neverReadPlatformOfHost } from './career/platforms'; // v38 FIX-C (D3); v391 ROBOTS (R-h): neverReadPlatformOfHost
import { storeAndRunImport } from './imports';
import { lakeFileInfo, noLakeAt, readLake } from './lake';
import { closedNoteOf, closeOrphanJobs } from './close'; // v37 FIX-REV (D1): closedNoteOf
import { requireIngest } from './service';
import { readBoardLink } from './boards/links'; // v38 FIX-APP (ux L18)
import { fetchPosting } from './postings'; // v38 FIX-APP (ux L18)
import { newReadsAllowed } from '../../core/http/identity'; // v38 FIX-APP (ux L18)
import { ADD_JOB_FETCH_TIMEOUT_MS } from '../autofill/jobs'; // v38 FIX-APP (ux L18)
import { termsRefusalOfLink } from './terms'; // v38 FIX-APP (ux L18)
import { createSheetImportRouter } from './sheets/router';
import { runnableKinds } from './scheduler'; // v30 INT-4
import { sourceOptedOut } from './opt-out-gate'; // v30 FIX-A
import { constantsOf } from '../../core/constants/index'; // v30 FIX-A
import { sourcingDailyReport } from './scheduler-report';
import { continueAllRuns, continueRun, continueSource, pauseAllRuns, pauseRun, pauseSource } from './pause'; // v31 RUNS
import { runsPausedState } from './pause-state'; // v31 RUNS
import { dismissTurnedOff, turnedOffNotice } from './turned-off'; // v36 SOURCES
import { exportSources, importSources, planImport, readSourcesFile } from './source-transfer'; // v37 TRANSFER
import { embeddedSitesOfSource, forgetEmbeddedSiteOfSource, rememberEmbeddedSiteOfSource } from './embedded-boards'; // v381 EMBED; v381 FIX: remember
import { AdminEmbeddedSiteForgetBodySchema, AdminEmbeddedSiteRememberBodySchema } from '@tailorit/shared/sourcing'; // v381 EMBED; v381 FIX: remember
import {
  adminRun,
  adminRuns,
  adminSource,
  bulkSources,
  countSourcesAll,
  enableSources, // v36 SOURCES
  findSourceRecord,
  getSourceRecord,
  hostOf,
  insertSource,
  kindLabelOf,
  listAdminSources,
  runSources,
  runSourcesAll,
  runsOptionsOf,
  sourcesAll,
  termsParams, // v37 FIX-37B
  type BulkWords,
  type SourcesWaiting,
} from './sources';
import { termsRefusalOfBoards } from './terms'; // v37 FIX-37B (E2)
import {
  IMPORT_FIELD_LABEL,
  REQUIRED_IMPORT_FIELDS,
  cleanMapping,
  guessMapping,
  importFieldInfo,
  readTable,
  type ImportMapping,
} from './tabular';
import { IngestError, SOURCE_KIND_LABEL, UNRUN_KINDS, type SourceKind } from './types';
import { importLinksNote } from '../jobs/add/imports'; // v31 LINK2

// Admin > Sources, Runs and Import jobs (docs/ARCHITECTURE.md §8). Every route is administrator-only. v30 ST4: each
// router is an adminRouter (core/admin): its guard, input checks, 404s and the audit of each change; Admin > Reports
// is reports-router.ts. v3.0 D2-C: through the async client.
//
// v30 S1-API (12-job-sourcing.md §9.8): Sources at 80,000 rows (CT's AdminSourcesQuery: filters, a keyset page, every
// match counted; sources.ts listAdminSources), bulk actions on up to 100 (POST /bulk: enable, disable, run_now = due
// now), a source's recorded terms (PATCH termsStatus, termsUrl, termsNote: terms_checked_at moves), the run history by
// source, kind and status, and the sourcing daily report (GET /api/admin/sourcing/report). Admin › Hosts is hosts.ts,
// Admin › Purges purge.ts.
//
// v31 RUNS (docs/design/v3.1/22-runs-pause.md): Pause and Continue, of every run (POST /api/admin/runs/pause,
// /continue), one run (/api/admin/runs/:id/pause, /continue) and one source (/api/admin/sources/:id/pause, /continue),
// each audited; the run history says whether every run is paused (GET /api/admin/runs: `paused`). pause.ts holds them.
//
// v35 ADMIN (PLAN H6, H7): an import is no source: Sources never lists, counts or acts on an import's csv or json record
// (sources.ts sourcesWhere, bulkSources); "Found by import" is a filter (`discoveredVia` import). Enable all / Disable all
// act on every source the filter matches (GET /api/admin/sources/all/count?<filter>, then POST /api/admin/sources/all
// {action, filter}: one result). An import's run lists the board sources it found (GET /api/admin/runs/:id/sources) and
// switches the ones it made on or off (POST /api/admin/runs/:id/sources {action}). Add source takes a Workday career
// site from any page of it (`workday_site`, config {url}); a switched-on source that cannot run says why (`waiting`,
// ingest/waiting.ts).
//
// v36 SOURCES (SP v36 PLAN S1, S4, S5, S7): a source is on only through an admin's action, recorded on its row. Every
// route that turns sources on (PATCH {enabled: true}, bulk enable, Enable all, an import run's Enable all, Add source
// with "Turn on now": `enabled` true, or absent, as the form's box is ticked by default) goes through sources.ts
// enableSources with the signed-in admin (enabled_by, enabled_at); Add source with the box unticked makes the source
// off. Run now and a run's Continue refuse a source that is off (service.ts, 409 MSG_INGEST_SOURCE_OFF). v3.6's one-time
// notice of the sources 0060 turned off: GET /api/admin/sources/turned-off, POST /api/admin/sources/turned-off/dismiss
// (turned-off.ts); the filter `turnedOff` lists them, and `enabled=waiting` the sources waiting for an admin.

const Id = z.coerce.number().int().positive();

export { BACKGROUND_IMPORT_ROWS } from './imports';

const name = z.string().trim().max(100, 'Keep the name under 100 characters.').optional();
const companyName = z.string().trim().max(200).optional();
/** v36 SOURCES (PLAN S4): Add source's "Turn on now" (true, or absent, as the form's box is ticked by default). */
const enabled = z.boolean().optional();

const GreenhouseConfig = z.object({ token: z.string().trim().min(1, 'Enter the Greenhouse board token.').max(300), companyName });
const LeverConfig = z.object({
  site: z.string().trim().min(1, 'Enter the Lever site name.').max(300),
  region: z.enum(['global', 'eu']).optional(),
  companyName,
});
const AshbyConfig = z.object({ board: z.string().trim().min(1, 'Enter the Ashby job board name.').max(300), companyName });
const WorkableConfig = z.object({
  account: z.string().trim().min(1, 'Enter the Workable account name.').max(300),
  companyName,
});
/**
 * v39 FIX-W (SP v39 FIXES-39 D2; REVIEW39-beh L3): the settings TailorIT learns itself and never takes from an admin
 * (Add source's and Test's bodies drop them as unknown keys; PATCH ignores them): a Workable account's or a job search
 * company's uid (adapters/workable.ts keepWorkableUid, adapters/workableJobs.ts keepSourceUid).
 */
// v391 DOVER (SP v391 PLAN K11): and a Dover company's id (`clientId`: a job's read, adapters/dover.ts).
// v391 FIX-S (SP v391 FIXES-391 D4): with the company name its record gave (`clientName`) and how it was learnt
// (`clientIdFrom`): learnt with it, dropped with it.
const LEARNT_CONFIG_KEYS: ReadonlySet<string> = new Set(['uid', 'clientId', 'clientName', 'clientIdFrom']);
/** A Workable account the admin typed that names none (a /j/<shortcode> link): the field's own message. */
const noWorkableAccount = () =>
  validationFailed('Enter the Workable account name.', { 'config.account': 'Enter the account name.' });
const LakeConfig = z.object({ path: z.string().trim().max(1000).optional() });
/** v35 ADMIN (PLAN H7): a Workday career site from any page of it (its host, tenant and site are read from the address). */
const WorkdaySiteConfig = z.object({
  url: z.string().trim().min(1, 'Paste a page of the Workday career site.').max(2048, 'Paste a shorter address of the career site.'),
  companyName,
});
// v37 BOARDS (SP v37 PLAN B4, I1): a BambooHR company by its name or any address on its host (https://acme.bamboohr.com/
// careers, .../careers/41), an iCIMS site by its board (careers-acme), its host or any address on it. v38 FRAME (SP v38
// PLAN A10): every board kind whose descriptor has Add source's one field (`addSource`: BambooHR, iCIMS, each v3.8
// platform) is added the same way: its field, read by its normaliser (v37 FIX-37B, the ux review's L1: never the
// platform's own hosts, www.bamboohr.com), its refusals' words its descriptor's, one source per board.

/** v38 FRAME: the board kinds Add source adds by one field, by kind. */
const FIELD_BOARDS: ReadonlyMap<string, ApiBoardDescriptor> = new Map(
  API_BOARDS.filter((board) => board.board.addSource).map((board) => [board.board.kind, board as ApiBoardDescriptor]),
);

/** v38 FRAME: a field-added board kind's settings: its field (a name or an address), and the employer's name. */
function fieldConfigSchema(board: ApiBoardDescriptor) {
  const add = board.board.addSource!;
  return z.object({
    [add.field]: z.string().trim().min(1, add.required).max(2048, 'Paste a shorter address.'),
    companyName,
  }) as z.ZodType<Record<string, string | undefined>>;
}

/** v38 FRAME: a field-added board kind's config as stored (its board's own config, its employer's name), or the field's refusal. */
function fieldConfig(board: ApiBoardDescriptor, input: Record<string, string | undefined>): Record<string, unknown> {
  const add = board.board.addSource!;
  const named = boardOfInput(board, input[add.field] ?? '');
  if (!named) throw validationFailed(add.refusal, { [`config.${add.field}`]: add.refusalField });
  // v38 FIX-APP (SP v38 FIXES-38 D1): a platform that names no employer anywhere (ADP) needs its Company name: TailorIT
  // never makes one up from the board's id.
  if (add.companyRequired && !input.companyName) throw validationFailed(add.companyRequired, { 'config.companyName': add.companyRequired });
  return { ...boardSourceConfig(board, named), ...(input.companyName ? { companyName: input.companyName } : {}) };
}

/** The words of a Workday address TailorIT cannot read a career site from. */
const NO_WORKDAY_SITE =
  'Paste a page of a Workday career site: an address on <company>.myworkdayjobs.com that names the site, or on wd<n>.myworkdaysite.com/recruiting/<company>/<site>.';
/**
 * v30 FIX-A (REV-REQ REQ-5, S5 open item 5): an admin's career site by hand (career/config.ts): its host, and optionally
 * its sitemaps (paths, or https addresses on its domain), its posting pages' path prefixes and the employer's name.
 */
const CareerSiteConfig = z.object({
  host: z.string().trim().min(1, "Enter the career site's host (careers.example.org).").max(253),
  sitemaps: z.array(z.string().trim().min(1).max(2048)).max(CAREER_CONFIG_LIST_MAX).optional(),
  postingPaths: z
    .array(z.string().trim().min(1).max(500).startsWith('/', 'A posting path starts with "/".'))
    .max(CAREER_CONFIG_LIST_MAX)
    .optional(),
  companyName,
});

/**
 * A career site's config as stored (career/config.ts's reading of it), or the host field's refusal. v37 BOARDS: `kept`, a
 * career site's own host (its settings change; one an admin turned on before v3.7 may be on an iCIMS host).
 */
function careerSiteConfig(input: z.infer<typeof CareerSiteConfig>, kept: string | null = null): Record<string, unknown> {
  let checked: ReturnType<typeof careerSiteConfigOf>;
  try {
    checked = careerSiteConfigOf(input);
  } catch (error) {
    throw validationFailed((error as Error).message, { 'config.host': 'Give a host name TailorIT may read (careers.example.org).' });
  }
  // v37 BOARDS (SP v37 PLAN I1, I5): an iCIMS host is an iCIMS source's, never a career site's (one source per host). v38
  // FRAME: any board kind's whose descriptor adopts career sites on its hosts.
  const owner = boardDescriptorOfHost(checked.host);
  if (owner?.adoptsCareerSites && checked.host !== kept) {
    const label = owner.runLabel ?? owner.label;
    const article = /^[aeiou]/i.test(label) ? 'an' : 'a';
    throw validationFailed(`${checked.host} is ${article} ${label} site: add it as ${label}.`, { 'config.host': `Add this site as ${label}.` });
  }
  // v38 FIX-C (SP v38 FIXES-38 D3): a host TailorIT never reads (SAP SuccessFactors, Phenom, JobDiva) is no career site;
  // a kept one's settings may still change (it stays off: patchSource, bulkSources). v391 ROBOTS (SP v391 PLAN R-h): nor
  // is any other board kind's host (its kind reads it).
  const never = checked.host !== kept ? careerSiteRefusalOfHost(checked.host) : null;
  if (never) {
    const platform = neverReadPlatformOfHost(checked.host) ? null : boardDescriptorOfHost(checked.host); // v391 ROBOTS (R-h)
    throw validationFailed(never, { 'config.host': platform ? `Add this site as ${platform.runLabel ?? platform.label}.` : "TailorIT doesn't read this platform." });
  }
  return {
    host: checked.host,
    ...(checked.sitemaps.length > 0 ? { sitemaps: checked.sitemaps } : {}),
    ...(checked.postingPaths.length > 0 ? { postingPaths: checked.postingPaths } : {}),
    ...(checked.companyName ? { companyName: checked.companyName } : {}),
  };
}

const CreateSourceBody = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('greenhouse'), name, enabled, config: GreenhouseConfig }),
  z.object({ kind: z.literal('lever'), name, enabled, config: LeverConfig }),
  z.object({ kind: z.literal('ashby'), name, enabled, config: AshbyConfig }),
  z.object({ kind: z.literal('workable'), name, enabled, config: WorkableConfig }),
  z.object({ kind: z.literal('ft_lake'), name, enabled, config: LakeConfig.default({}) }),
  z.object({ kind: z.literal('seed'), name, enabled, config: z.object({}).default({}) }),
  // v30 S4: the US federal feed and the remote-job APIs (12 §3.6-3.7), each source one search of its API.
  z.object({ kind: z.literal('usajobs'), name, enabled, config: UsajobsConfigSchema.default({}) }),
  z.object({ kind: z.literal('himalayas'), name, enabled, config: HimalayasConfigSchema.default({}) }),
  z.object({ kind: z.literal('jobicy'), name, enabled, config: JobicyConfigSchema.default({}) }),
  // v30 FIX-A (REQ-5): a career site by hand; it runs only while "Read career pages" is on.
  z.object({ kind: z.literal('career_site'), name, enabled, config: CareerSiteConfig }),
  // v35 ADMIN (PLAN H7): a Workday career site; it runs by itself once BOT_USER_AGENT is set and robots.txt allows it.
  z.object({ kind: z.literal('workday_site'), name, enabled, config: WorkdaySiteConfig }),
  // v37 BOARDS (SP v37 PLAN B4, I1): a BambooHR company and an iCIMS site (v38 FRAME: every field-added board kind) are
  // read by their own body (fieldSourceBody); each runs once BOT_USER_AGENT is set.
]);

/** v38 FRAME: a field-added board kind's Add source body. */
const fieldSourceBody = (board: ApiBoardDescriptor) =>
  z.object({ kind: z.literal(board.board.kind), name, enabled, config: fieldConfigSchema(board) });

/** v30 S4: a feed source's settings as stored (only the keys given), and the name it gets when none is typed. */
function feedSource(kind: 'usajobs' | 'himalayas' | 'jobicy', config: Record<string, unknown>, typed: string | undefined) {
  const kept = Object.fromEntries(Object.entries(config).filter(([, value]) => value !== undefined && value !== ''));
  if (kind === 'himalayas') {
    try {
      himalayasCountry(kept);
    } catch (error) {
      throw validationFailed((error as Error).message, { 'config.country': 'Give a country name or code, or "any".' });
    }
  }
  return { config: kept, label: typed || SOURCE_KIND_LABEL[kind] };
}

const TestSourceBody = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('greenhouse'), config: GreenhouseConfig }),
  z.object({ kind: z.literal('lever'), config: LeverConfig }),
  z.object({ kind: z.literal('ashby'), config: AshbyConfig }),
  z.object({ kind: z.literal('workable'), config: WorkableConfig }),
  z.object({ kind: z.literal('ft_lake'), config: LakeConfig.default({}) }),
  z.object({ kind: z.literal('workday_site'), config: WorkdaySiteConfig }), // v392 WDLIST (SP v392 PLAN W-e): page 1 of its list
]);

const PatchSourceBody = z.object({
  name: z.string().trim().min(1, 'A source needs a name.').max(100).optional(),
  enabled: z.boolean().optional(),
  deactivateMissing: z.boolean().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  // v30 S1-API: the source's recorded terms (the owner's rule: only allowed sources run) and its place in the queue.
  termsStatus: z.enum(JOB_SOURCE_TERMS_STATUSES).optional(),
  termsUrl: z.string().trim().max(2000).regex(/^https:\/\/\S+$/, 'Give the terms page as an https address.').nullable().optional(),
  // v37 FIX-37B (the beh review's F5): a note TailorIT can't store (a NUL, a control character) is refused with why.
  termsNote: z
    .string()
    .trim()
    .max(1000, 'Keep the note under 1,000 characters.')
    .refine((text) => !hasUnstorableText(text, true), "The note has characters that can't be stored: remove them.")
    .nullable()
    .optional(),
  priority: z.number().int().min(-100).max(100).optional(),
});

const ReportQuery = z.object({ day: IsoDate.optional() });

const MappingSchema = ImportMappingInputSchema;

const ImportJsonBody = z.object({
  fileName: z.string().trim().min(1).max(200).default('import.csv'),
  content: z.string().min(1, 'The file is empty.'),
  mapping: MappingSchema.optional(),
  name: z.string().trim().max(100).optional(),
});

/** The text of an uploaded import: the multipart `file`, or a JSON body { fileName, content } (scripts, tests). */
function importText(req: Request): { fileName: string; text: string; mapping?: Partial<ImportMapping>; name?: string } {
  const file = req.file;
  if (file) {
    const buffer = file.buffer;
    const text =
      buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe
        ? buffer.subarray(2).toString('utf16le')
        : buffer.toString('utf8').replace(/^\ufeff/, '');
    let mapping: Partial<ImportMapping> | undefined;
    if (typeof req.body?.mapping === 'string' && req.body.mapping.trim()) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(req.body.mapping);
      } catch {
        throw validationFailed('The column mapping is not valid JSON.');
      }
      mapping = parseInput(MappingSchema, parsed, 'column mapping');
    }
    const label = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 100) : undefined;
    return { fileName: file.originalname || 'import.csv', text, mapping, name: label || undefined };
  }
  const body = parseInput(ImportJsonBody, req.body ?? {}, 'import');
  return { fileName: body.fileName, text: body.content, mapping: body.mapping, name: body.name || undefined };
}

function readImport(fileName: string, text: string) {
  try {
    return readTable(fileName, text);
  } catch (error) {
    if (error instanceof IngestError) throw validationFailed(error.message);
    throw error;
  }
}

/** A new source of a kind Add source has a form of its own for (a v2.0 board, the lake, the demo jobs, the feeds...). */
async function formSource(deps: AppDeps, input: unknown): Promise<NewSourceInput & { body: z.infer<typeof CreateSourceBody> }> {
  const db = deps.db;
  const body = parseInput(CreateSourceBody, input ?? {}, 'job source');
  let config: Record<string, unknown>;
  let label: string;
  switch (body.kind) {
    case 'greenhouse': {
      const token = greenhouseToken(body.config.token);
      if (!token) throw validationFailed('Enter the Greenhouse board token.', { 'config.token': 'Enter the board token.' });
      config = { token, ...(body.config.companyName ? { companyName: body.config.companyName } : {}) };
      label = body.name || token;
      break;
    }
    case 'lever': {
      const site = leverSite(body.config.site);
      if (!site) throw validationFailed('Enter the Lever site name.', { 'config.site': 'Enter the site name.' });
      config = { site, region: body.config.region ?? 'global', ...(body.config.companyName ? { companyName: body.config.companyName } : {}) };
      label = body.name || site;
      break;
    }
    case 'ashby': {
      const board = ashbyBoard(body.config.board);
      if (!board) throw validationFailed('Enter the Ashby job board name.', { 'config.board': 'Enter the board name.' });
      config = { board, ...(body.config.companyName ? { companyName: body.config.companyName } : {}) };
      label = body.name || board;
      break;
    }
    case 'workable': {
      const account = workableAccount(body.config.account);
      if (!account) throw noWorkableAccount();
      config = { account, ...(body.config.companyName ? { companyName: body.config.companyName } : {}) };
      label = body.name || account;
      break;
    }
    case 'ft_lake': {
      const path = body.config.path?.trim() || null;
      const target = path ?? deps.config.ingest.ftLakeDbPath;
      if (!lakeFileInfo(target).exists) {
        throw validationFailed(`${noLakeAt(target)} Check the path.`, { 'config.path': 'No file at this path.' });
      }
      config = path ? { path } : {};
      label = body.name || 'free_tailor lake';
      break;
    }
    case 'seed':
      // v30 ST4: the demo jobs' adapter is the dev-only seam's; an install without it (the production export) has none.
      if (!ADAPTERS.seed) throw validationFailed('This server has no demo jobs.', { kind: 'This server has no demo jobs.' });
      config = { anchor: nowIso(deps) };
      label = body.name || 'Demo jobs';
      break;
    // v30 S4
    case 'usajobs':
    case 'himalayas':
    case 'jobicy':
      ({ config, label } = feedSource(body.kind, body.config, body.name));
      break;
    // v30 FIX-A (REQ-5): named by its host unless the admin names it; created even while "Read career pages" is off
    // (it is then never run).
    case 'career_site':
      config = careerSiteConfig(body.config);
      label = body.name || String(config.host);
      break;
    // v35 ADMIN (PLAN H7): named by its site (<host>/<site>, or <host>/recruiting/<tenant>/<site>) unless the admin names
    // it; one source per career site (a Found-by-import one is switched on in Sources instead).
    case 'workday_site': {
      const site = workdaySiteOfPage(body.config.url);
      if (!site) throw validationFailed(NO_WORKDAY_SITE, { 'config.url': 'Paste a page of the career site.' });
      config = { ...site, ...(body.config.companyName ? { companyName: body.config.companyName } : {}) };
      const board = boardNameOf('workday_site', config)!;
      const existing = (await sourcesOfBoard(db, 'workday_site', board)).find((source) => !isLinkKeeper(source));
      if (existing) {
        throw conflict(
          `TailorIT has a source of this career site already ("${existing.name}")${existing.enabled ? '' : ': switch it on in Sources'}.`,
        );
      }
      label = body.name || board;
      break;
    }
  }
  return { body, config, label };
}

/**
 * v37 BOARDS (SP v37 PLAN B4, I1, I5): a field-added board kind's new source (v38 FRAME: its descriptor's field, read by
 * its normaliser), named by the board unless the admin names it; one source per board (an iCIMS site's career-site source
 * an admin turned on counts: discovery/offer.ts sourcesOfBoards).
 */
async function fieldSource(deps: AppDeps, board: ApiBoardDescriptor, input: unknown): Promise<NewSourceInput> {
  const body = parseInput(fieldSourceBody(board), input ?? {}, 'job source');
  const kind = board.board.kind as SourceKind;
  // v38 FIX-APP (REVIEW38-ux L18): a job's own link of a kind whose links name no board (Paylocity's): its board read
  // from the job's page, once, as Add job reads it.
  const field = board.board.addSource!.field;
  const typed = body.config[field] ?? '';
  const fromPage = boardOfInput(board, typed) ? null : await boardOfPostingLink(deps, board, typed);
  const config = fieldConfig(board, fromPage ? { ...body.config, [field]: fromPage } : body.config);
  const named = boardNameOf(kind, config)!;
  const existing = (await sourcesOfBoard(deps.db, kind, named)).find((source) => !isLinkKeeper(source));
  if (existing) {
    // v37 FIX-37B (the ux review's L7): where it is and what state it is in (the admin is in Sources already).
    const what = board.board.addSource!.what ?? `${SOURCE_KIND_LABEL[kind]} site`;
    // v391 FIX-S (SP v391 FIXES-391 D9 ux-M1): a job's link of a company whose source TailorIT has teaches that source
    // what it lacks (Dover's company id), read once; a link whose record names another company is refused in words (D4).
    const learnt = fromPage ? null : await learntForKnownSource(deps, board, existing.config, typed, 'add_source');
    if (learnt && learnt !== 'same' && (await keepLearnt(deps, existing.id, learnt))) {
      throw conflict(
        `TailorIT has this ${what}: it now knows its ${board.board.label} id ("${existing.name}", ${existing.enabled ? 'on' : 'off'}). ` +
          `Search the list for it${existing.enabled ? '' : ' to turn it on'}.`,
      );
    }
    throw conflict(
      `TailorIT has this ${what} already: "${existing.name}", ${existing.enabled ? 'on' : 'off'}. ` +
        `Search the list for it${existing.enabled ? '' : ' to turn it on'}.`,
    );
  }
  // v391 DOVER (K11): the settings a job's link typed in the field teaches its source (Dover's company id), read once.
  if (!fromPage) Object.assign(config, await learntOfPostingLink(deps, board, typed));
  // v38 FIX-APP (REVIEW38-ux L12): an id-named board (ADP's client id) is named by its company (sourceNameOf).
  const companyName = typeof config.companyName === 'string' ? config.companyName : null;
  return { body: { ...body, kind }, config, label: body.name || sourceNameOf(kind, named, companyName) };
}

/**
 * v38 FIX-APP (REVIEW38-ux L18): the board a job's own link names through its page (Paylocity's Details page names its
 * board's All Jobs page: PostingAnswer.board), for a field kind whose descriptor takes such a link (addSource.postingLink):
 * one read, with the bot user agent, through the platform's lane and robots.txt, within Add job's budget; null for any
 * other input or a read that names none (Add source then says what to paste). Never read while page reads wait for
 * BOT_USER_AGENT, or when the link's board's terms say no.
 */
async function boardOfPostingLink(deps: AppDeps, board: ApiBoardDescriptor, typed: string): Promise<string | null> {
  const add = board.board.addSource!;
  const text = typed.trim();
  if (!add.postingLink || !/^https:\/\//i.test(text)) return null;
  const read = readBoardLink(text);
  const ref = read && read.kind === board.board.kind && !read.board ? (board.posting?.refOfLink?.(read) ?? null) : null;
  if (!ref) return null;
  if (!newReadsAllowed(deps)) {
    throw validationFailed(`TailorIT can't read the job's page yet (BOT_USER_AGENT is not set): ${add.required}`, { [`config.${add.field}`]: add.refusalField });
  }
  if (await termsRefusalOfLink(deps.db, text)) return null;
  try {
    const answer = await fetchPosting(requireIngest(deps).botHttp, ref, { signal: AbortSignal.timeout(ADD_JOB_FETCH_TIMEOUT_MS), now: deps.now });
    return answer.found && answer.board ? answer.board : null;
  } catch {
    return null;
  }
}

/**
 * v391 FIX-S (SP v391 FIXES-391 D9 ux-M1; D4): what a job link typed in the field of a source TailorIT has (Add source's
 * conflict; an edit that keeps the source's board) teaches it, read once (learntOfPostingLink): the settings to keep when
 * the source has none of the learnt one, 'same' when it has the same, null for a typed name or a kind that learns
 * nothing. A link whose read names another (a Dover job of another company's id) is refused in words.
 */
async function learntForKnownSource(
  deps: AppDeps,
  board: ApiBoardDescriptor,
  known: Record<string, unknown>,
  typed: string,
  from: 'add_source' | 'edit',
): Promise<Record<string, unknown> | 'same' | null> {
  if (!board.learnSourceConfig || !board.learntFromKey) return null;
  const learnt = await learntOfPostingLink(deps, board, typed, from);
  const first = Object.keys(learnt).find((key) => key !== board.learntFromKey);
  if (!first) return null;
  const had = typeof known[first] === 'string' ? (known[first] as string).trim().toLowerCase() : '';
  if (!had) return learnt;
  if (had === String(learnt[first]).trim().toLowerCase()) return 'same';
  const field = board.board.addSource!.field;
  throw validationFailed(board.otherBoardWords ?? "This job's link belongs to another company's board. Check the link.", {
    [`config.${field}`]: "Check the job's link.",
  });
}

/** v391 FIX-S (D9 ux-M1): keeps what a source learnt (learntForKnownSource) where it has none of it yet; whether it did. */
async function keepLearnt(deps: AppDeps, sourceId: number, learnt: Record<string, unknown>): Promise<boolean> {
  const first = Object.keys(learnt)[0];
  if (!first) return false;
  const { changes } = await deps.db.run(
    `UPDATE job_sources SET config = config || CAST(? AS jsonb), updated_at = CAST(? AS timestamptz)
     WHERE id = ? AND COALESCE(config->>CAST(? AS text), '') = ''`,
    [JSON.stringify(learnt), nowIso(deps), sourceId, first],
  );
  return changes > 0;
}

/**
 * v391 DOVER (SP v391 PLAN K-dover, K11): the settings a field kind's source learns from one of its postings (its API
 * descriptor's learnSourceConfig: Dover's company id), read once from a posting's link typed in the field, with the bot
 * user agent, through the platform's lane, within Add job's budget; only LEARNT_CONFIG_KEYS are kept. Nothing for any other
 * input (a name, an address that names no posting) or kind. A link TailorIT may not read now, or whose read names none, is
 * refused in words (the admin can type the company's name alone: a run then learns it from one of its jobs).
 * v391 FIX-S (D4, D9 ux-M1): with how it was learnt (`from`: Add source's field, or an edit's) where the kind records it.
 */
async function learntOfPostingLink(
  deps: AppDeps,
  board: ApiBoardDescriptor,
  typed: string,
  from: 'add_source' | 'edit' = 'add_source',
): Promise<Record<string, unknown>> {
  const add = board.board.addSource!;
  const text = typed.trim();
  if (!board.learnSourceConfig || !/^https?:\/\//i.test(text)) return {};
  const read = readBoardLink(text);
  const ref = read && read.kind === board.board.kind && read.board ? (board.posting?.refOfLink?.(read) ?? null) : null;
  if (!ref) return {};
  const refuse = (why: string) => validationFailed(why, { [`config.${add.field}`]: "Check the job's link, or enter the company's name alone." });
  if (!newReadsAllowed(deps)) throw refuse("TailorIT can't read the job yet (BOT_USER_AGENT is not set). Enter the company's name alone for now.");
  if (await termsRefusalOfLink(deps.db, text)) throw refuse("This company's terms don't allow TailorIT to read its jobs.");
  let learnt: Record<string, unknown> | null = null;
  try {
    learnt = await board.learnSourceConfig(requireIngest(deps).botHttp, ref, AbortSignal.timeout(ADD_JOB_FETCH_TIMEOUT_MS));
  } catch {
    learnt = null;
  }
  const kept = Object.fromEntries(Object.entries(learnt ?? {}).filter(([key, value]) => LEARNT_CONFIG_KEYS.has(key) && typeof value === 'string' && value));
  if (Object.keys(kept).length === 0) {
    throw refuse(`TailorIT couldn't read this job on ${board.board.label} now, so it can't learn the company's id. Check the link and try again, or enter the company's name alone.`);
  }
  // v391 FIX-S (SP v391 FIXES-391 D4): how it was learnt, where the kind records it (Dover's clientIdFrom: Add source's
  // field, or an edit's: D9 ux-M1).
  return board.learntFromKey ? { ...kept, [board.learntFromKey]: from } : kept;
}

/** A new source to make: what was asked (its kind and "Turn on now"), its config and its name. */
interface NewSourceInput {
  body: { kind: SourceKind; enabled?: boolean };
  config: Record<string, unknown>;
  label: string;
}

/**
 * POST /api/admin/sources: a new source of a kind an admin adds (a board, the lake, the demo jobs). v36 SOURCES (PLAN
 * S4): made off, then turned on by the admin (enableSources: `enabled_by`, `enabled_at`) unless "Turn on now" is unticked
 * (`enabled: false`); a source of a company that opted out stays off. v38 FRAME: a field-added board kind's by its
 * descriptor (fieldSource), any other by its form (formSource).
 */
async function createSource(deps: AppDeps, input: unknown, actor: AdminActor) {
  const db = deps.db;
  const asked = input && typeof input === 'object' ? (input as { kind?: unknown }).kind : undefined;
  const fieldBoard = typeof asked === 'string' ? FIELD_BOARDS.get(asked) : undefined;
  const { body, config, label } = fieldBoard ? await fieldSource(deps, fieldBoard, input) : await formSource(deps, input);
  const taken = () => conflict(`A ${SOURCE_KIND_LABEL[body.kind]} source named "${label}" already exists.`);
  if (await findSourceRecord(db, body.kind, label)) throw taken();
  // Null: the name was taken after the look (UNIQUE(kind, name)).
  const created = await insertSource(db, { kind: body.kind, name: label, config }, nowIso(deps));
  if (!created) throw taken();
  if (body.enabled !== false && !(await sourceOptedOut(db, created.id))) await enableSources(db, [created.id], actor, nowIso(deps), hostPace(deps)); // v36 SOURCES; v37 TRANSFER: its host's row
  return { body, source: (await adminSource(db, created.id, false, nowIso(deps), waitingIn(deps)))! }; // v35 ADMIN: why it waits
}

/** v35 ADMIN (PLAN H7): why each listed switched-on source waits (ingest/waiting.ts). */
const waitingIn = (deps: AppDeps): SourcesWaiting => (sources) => waitingOfSources(deps, sources);

/** v35 ADMIN: the words a bulk change gives a skipped row, from the constants. */
const bulkWords = (deps: AppDeps): BulkWords => ({
  optedOut: constantsOf(deps).message('MSG_INGEST_SOURCE_OPTED_OUT'),
  paused: constantsOf(deps).message('MSG_INGEST_SOURCE_PAUSED'),
  off: constantsOf(deps).message('MSG_INGEST_SOURCE_OFF'), // v36 SOURCES
  hostPaceMs: hostPace(deps), // v37 TRANSFER
  terms: (status) => constantsOf(deps).message('MSG_INGEST_SOURCE_TERMS', termsParams(status)), // v37 FIX-37B (E8)
});

/** v37 TRANSFER (PLAN T3): the pace of a host row an enable adds (enableSources): INGEST_HOST_MIN_INTERVAL_MS. */
const hostPace = (deps: AppDeps) => constantsOf(deps).get('INGEST_HOST_MIN_INTERVAL_MS');

/**
 * v37 TRANSFER (PLAN T2): the text of a sources file: the multipart `file` (the web; UPLOAD_MAX_MB), or a JSON body
 * {fileName?, content} (scripts, tests).
 */
function sourcesFileText(req: Request): { fileName: string; text: string } {
  const file = req.file;
  if (file) {
    const buffer = file.buffer;
    const text =
      buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe ? buffer.subarray(2).toString('utf16le') : buffer.toString('utf8');
    return { fileName: (file.originalname || 'sources.json').slice(0, 200), text };
  }
  const body = parseInput(AdminSourcesImportJsonBodySchema, req.body ?? {}, 'sources file');
  return { fileName: body.fileName, text: body.content };
}

/**
 * PATCH /api/admin/sources/:id: its name, whether it runs daily, whether it closes missing postings, its settings. v36
 * SOURCES (PLAN S1): turned on through enableSources, recording the admin (in the change's transaction).
 */
async function patchSource(
  deps: AppDeps,
  id: number,
  patch: z.infer<typeof PatchSourceBody>,
  running: (id: number) => boolean,
  actor: AdminActor, // v36 SOURCES
) {
  const db = deps.db;
  const source = await getSourceRecord(db, id);
  if (!source) return null;
  // The job pages' source is found by its kind and keeps its name (from-page.ts pageSource): one source, never two.
  if (source.kind === 'page' && patch.name !== undefined && patch.name !== source.name) {
    throw validationFailed('The job pages source keeps its name.');
  }
  // A Workday or job-page source is never run: turned on, the daily check would stop asking about its postings.
  if (patch.enabled === true && !source.enabled && UNRUN_KINDS.includes(source.kind)) {
    throw validationFailed(`A ${kindLabelOf(source.kind, source.config)} source is never run, so it cannot be turned on.`);
  }
  // v38 FIX-C (SP v38 FIXES-38 D3): a career site on a host TailorIT never reads stays off (migration 0070 turned those off).
  // v391 ROBOTS (SP v391 PLAN R-h): so does one off on any other board kind's host (careerSiteRefusalOfHost).
  const neverRead = source.kind === 'career_site' && patch.enabled === true && !source.enabled ? careerSiteRefusalOfHost(source.host ?? hostOf(source.kind, source.config) ?? '') : null;
  if (neverRead) throw validationFailed(neverRead);
  // v30 FIX-A (SEC-2, BEH-3): a source of a company that opted out stays off (409).
  if (patch.enabled === true && (await sourceOptedOut(db, id))) throw refuse(deps, 'conflict', 'MSG_INGEST_SOURCE_OPTED_OUT');
  let config = source.config;
  if (patch.config) {
    // v39 FIX-W (SP v39 FIXES-39 D2; REVIEW39-beh L3): a learnt setting (a Workable account's or a job search company's
    // `uid`) is never an admin's input: the source's own is kept (dropped below when its board changes), a typed one ignored.
    const typed = Object.fromEntries(Object.entries(patch.config).filter(([key]) => !LEARNT_CONFIG_KEYS.has(key)));
    const merged = { ...source.config, ...typed };
    if (source.kind === 'greenhouse') {
      const parsed = parseInput(GreenhouseConfig, merged, 'source settings');
      config = { ...merged, token: greenhouseToken(parsed.token) };
    } else if (source.kind === 'lever') {
      const parsed = parseInput(LeverConfig, merged, 'source settings');
      config = { ...merged, site: leverSite(parsed.site) };
    } else if (source.kind === 'ashby') {
      const parsed = parseInput(AshbyConfig, merged, 'source settings');
      config = { ...merged, board: ashbyBoard(parsed.board) };
    } else if (source.kind === 'workable') {
      const parsed = parseInput(WorkableConfig, merged, 'source settings');
      const account = workableAccount(parsed.account);
      if (!account) throw noWorkableAccount();
      config = { ...merged, account };
      // v39 WORK (SP v39 PLAN W2): another account's uid is not this one's: learnt again on the next run.
      if (account !== workableAccount(String(source.config.account ?? ''))) delete config.uid;
    } else if (source.kind === 'ft_lake') {
      parseInput(LakeConfig, merged, 'source settings');
      config = merged;
    } else if (source.kind === 'career_site') {
      // v30 FIX-A (REQ-5): its host, sitemaps, posting paths and employer name.
      config = careerSiteConfig(parseInput(CareerSiteConfig, merged, 'source settings'), source.host ?? null); // v37 BOARDS: its own host kept
    } else if (FIELD_BOARDS.has(source.kind)) {
      // v37 BOARDS: a BambooHR company (a name or an address), an iCIMS site (a board, a host or an address), and the
      // employer's name (v38 FRAME: every field-added board kind's, by its descriptor).
      const board = FIELD_BOARDS.get(source.kind)!;
      config = { ...merged, ...fieldConfig(board, parseInput(fieldConfigSchema(board), merged, 'source settings')) };
      // v39 FIX-W (D2): another board's uid is not this one's (a job search company changed): learnt again. v391 DOVER: every
      // learnt setting (a Dover company's id too).
      const key = board.board.configKey;
      if (String(config[key] ?? '') !== String(source.config[key] ?? '')) {
        for (const learnt of LEARNT_CONFIG_KEYS) delete config[learnt];
      } else {
        // v391 FIX-S (SP v391 FIXES-391 D9 ux-M1): a job's link of the same company typed in the field teaches the source
        // what it lacks (Dover's company id), read once; a link whose record names another company is refused in words.
        const field = board.board.addSource!.field;
        const typedLink = typeof patch.config[field] === 'string' ? (patch.config[field] as string) : '';
        const learnt = await learntForKnownSource(deps, board, source.config, typedLink, 'edit');
        if (learnt && learnt !== 'same') Object.assign(config, learnt);
      }
      // v391 DAYFORCE (SP v391 PLAN K3): a Dayforce source made before v3.9.1 named its client alone (`tenant`): the site
      // now given names both.
      if (source.kind === 'dayforce') delete config.tenant;
    } else if (source.kind === 'usajobs'|| source.kind === 'himalayas' || source.kind === 'jobicy') {
      // v30 S4: the feeds' search settings.
      const schema = { usajobs: UsajobsConfigSchema, himalayas: HimalayasConfigSchema, jobicy: JobicyConfigSchema }[source.kind];
      config = feedSource(source.kind, parseInput(schema, merged, 'source settings'), source.name).config;
    } else {
      throw validationFailed(`The settings of a ${kindLabelOf(source.kind, source.config)} source cannot be changed here.`);
    }
  }
  const nextName = patch.name ?? source.name;
  if (nextName !== source.name && (await findSourceRecord(db, source.kind, nextName))) {
    throw conflict(`A ${kindLabelOf(source.kind, source.config)} source named "${nextName}" already exists.`);
  }
  const now = nowIso(deps);
  const terms = patch.termsStatus !== undefined || patch.termsUrl !== undefined || patch.termsNote !== undefined;
  // v30 S1-API: its host follows its settings (a Lever site moved to the EU); a recorded terms check moves
  // terms_checked_at. v36 SOURCES: this statement only turns a source off; enableSources turns it on (due at once).
  const turnOn = patch.enabled === true && !source.enabled;
  await db.tx(
    async (t) => {
      await t.run(
        `UPDATE job_sources SET name = @name, enabled = CASE WHEN CAST(@turnOff AS boolean) THEN false ELSE enabled END,
           deactivate_missing = @deactivate, config = CAST(@config AS jsonb), host = @host, updated_at = CAST(@now AS timestamptz),
           terms_status = COALESCE(CAST(@termsStatus AS text), terms_status),
           terms_url = CASE WHEN CAST(@setUrl AS boolean) THEN CAST(@termsUrl AS text) ELSE terms_url END,
           terms_note = CASE WHEN CAST(@setNote AS boolean) THEN CAST(@termsNote AS text) ELSE terms_note END,
           terms_checked_at = CASE WHEN CAST(@terms AS boolean) THEN CAST(@now AS timestamptz) ELSE terms_checked_at END,
           priority = COALESCE(CAST(@priority AS smallint), priority)
         WHERE id = @id`,
        {
          id,
          name: nextName,
          turnOff: patch.enabled === false,
          deactivate: patch.deactivateMissing ?? source.deactivateMissing,
          config: JSON.stringify(config),
          host: hostOf(source.kind, config) ?? source.host ?? null,
          now,
          termsStatus: patch.termsStatus ?? null,
          setUrl: patch.termsUrl !== undefined,
          termsUrl: patch.termsUrl ?? null,
          setNote: patch.termsNote !== undefined,
          termsNote: patch.termsNote ?? null,
          terms,
          priority: patch.priority ?? null,
        },
      );
      if (turnOn) await enableSources(t, [id], actor, now, hostPace(deps)); // v36 SOURCES (PLAN S1); v37 TRANSFER: its host's row
    },
    { label: 'patch source' },
  );
  return adminSource(db, id, running(id), now, waitingIn(deps)); // v35 ADMIN: with why it waits
}

/** Deletes the source and its run history; jobs only it listed are closed (they stay for applications that link them). */
async function deleteSource(deps: AppDeps, id: number, running: (id: number) => boolean): Promise<void> {
  const db = deps.db;
  const source = await getSourceRecord(db, id);
  if (!source) throw notFound('That job source');
  // The job pages' source holds the jobs people added from pages they had open (their own): it stays.
  if (source.kind === 'page') {
    throw validationFailed('The job pages source keeps the jobs people added from job pages, so it cannot be deleted.');
  }
  if (running(id)) throw refuse(deps, 'conflict', 'MSG_INGEST_SOURCE_RUNNING_DELETE');
  const now = nowIso(deps);
  await db.tx(
    async (t) => {
      // v30 INT-3 (DB-INGEST's edit E): the source's live links go missing, then the one close function's batch form
      // closes each job no live link is left of (close.ts closeOrphanJobs), projecting it out of search in this
      // transaction.
      const listed = await t.all<{ job_id: number }>(
        'UPDATE job_source_links SET missing_since = ? WHERE source_id = ? AND missing_since IS NULL RETURNING job_id',
        [now, id],
      );
      await closeOrphanJobs(
        t,
        listed.map((row) => row.job_id),
        now,
        closedNoteOf(deps, 'admin'), // v37 FIX-REV (D1): what waits on them in Review settles with them
      );
      // Never a source another process holds the lease of (service.ts): nothing is closed then either.
      const deleted = await t.run('DELETE FROM job_sources WHERE id = ? AND (lease_until IS NULL OR lease_until < CAST(? AS timestamptz))', [
        id,
        now,
      ]);
      if (deleted.changes === 0) throw refuse(deps, 'conflict', 'MSG_INGEST_SOURCE_RUNNING_DELETE');
    },
    { label: 'delete source' },
  );
  if (source.kind === 'csv' || source.kind === 'json') {
    try {
      rmSync(dirname(importFilePath(deps, source)), { recursive: true, force: true });
    } catch {
      /* no stored file */
    }
  }
}

/** POST /api/admin/sources/ft-lake/test {path?}: is free_tailor's database there, and what does it hold. */
function testLake(deps: AppDeps, input: unknown) {
  const body = parseInput(LakeConfig, input ?? {}, 'test');
  const path = body.path?.trim() || deps.config.ingest.ftLakeDbPath;
  const file = lakeFileInfo(path);
  if (!file.exists) {
    return { ...file, ok: false, message: noLakeAt(path), counts: null, newestUpdatedAt: null };
  }
  try {
    const snapshot = readLake(path);
    const now = deps.now().getTime();
    const maxAge = deps.config.ingest.ftLakeMaxAgeDays * 86_400_000;
    const fresh = snapshot.rows.filter((row) => now - Math.max(Date.parse(row.updated_at) || 0, Date.parse(row.last_seen_at ?? '') || 0) <= maxAge);
    const newest = snapshot.rows.map((row) => row.updated_at).sort().at(-1) ?? null;
    return {
      ...file,
      ok: true,
      message: `${snapshot.total} jobs, ${snapshot.withAnalysis} with an analysis, ${fresh.length} updated in the last ${deps.config.ingest.ftLakeMaxAgeDays} days.`,
      counts: { jobs: snapshot.total, withAnalysis: snapshot.withAnalysis, recent: fresh.length },
      newestUpdatedAt: newest,
    };
  } catch (error) {
    return { ...file, ok: false, message: (error as Error).message, counts: null, newestUpdatedAt: null };
  }
}

/** Mounted at /api/admin/sources. */
export function createSourcesRouter(deps: AppDeps): Router {
  const db = deps.db;
  const running = (id: number) => deps.services.ingest?.isRunning(id) ?? false;
  const upload: RequestHandler = (req, res, next) => getFileStore(deps).uploadSingle('file', { required: false })(req, res, next); // v37 TRANSFER
  return adminRouter(deps, {
    resource: 'job source',
    id: Id,
    // v35 ADMIN: each row with why it waits (a switched-on source that cannot run now).
    list: { query: AdminSourcesQuerySchema, run: (_deps, query) => listAdminSources(db, query, nowIso(deps), running, waitingIn(deps)) },
    bulk: {
      body: AdminSourcesBulkBodySchema,
      // v30 FIX-A: a source of a company that opted out is skipped with MSG_INGEST_SOURCE_OPTED_OUT's words. v31 RUNS: run
      // now skips a paused source with MSG_INGEST_SOURCE_PAUSED's. v36 SOURCES: an enable records the admin.
      run: (_deps, body, actor) => bulkSources(db, body, nowIso(deps), bulkWords(deps), actor),
    },
    get: (_deps, id) => adminSource(db, id, running(id), nowIso(deps), waitingIn(deps)),
    patch: { body: PatchSourceBody, run: (_deps, id, patch, actor) => patchSource(deps, id, patch, running, actor) },
    routes(router, { handle, audit }) {
      // v35 ADMIN (PLAN H6): Enable all / Disable all for the filter shown: its count for the confirm, then the change
      // (every match, in pages of ADMIN_BULK_MAX), audited once with its filter and counts.
      router.get(
        '/all/count',
        handle((req) => countSourcesAll(db, parseInput(AdminSourcesFilterSchema, req.query, 'query'))),
      );
      router.post(
        '/all',
        handle(async (req, actor) => {
          const body = parseInput(AdminSourcesAllBodySchema, req.body ?? {}, 'change');
          const filter = body.filter ?? AdminSourcesFilterSchema.parse({});
          const { result, changed } = await sourcesAll(db, body.action, filter, nowIso(deps), bulkWords(deps), actor); // v36 SOURCES: the admin
          await audit({ action: `${body.action}_all`, ids: ['all'], actor, change: { filter, matched: result.matched, changed } });
          return result;
        }),
      );

      // v36 SOURCES (PLAN S7): v3.6's one-time notice of the sources 0060 turned off, and its dismissal (every admin's).
      router.get(
        '/turned-off',
        handle(() => turnedOffNotice(db)),
      );
      router.post(
        '/turned-off/dismiss',
        handle(async (_req, actor) => {
          const answer = await dismissTurnedOff(db, actor.id, nowIso(deps));
          await audit({ action: 'dismiss_turned_off', ids: ['notice'], actor, change: null });
          return answer;
        }),
      );
      // end v36 SOURCES

      // v37 TRANSFER (PLAN T1, T2): the sources file. Export: the sources the filter shows, as a file to save (never
      // cached). Import: a preview of what the file would do, then the import (every source it makes is off and waits
      // for an admin; never enableSources), audited with its counts. source-transfer.ts holds the rules.
      router.get(
        '/export',
        handle(async (req) => {
          const filter = parseInput(AdminSourcesFilterSchema, req.query, 'query');
          const made = await exportSources(deps, filter, nowIso(deps));
          const res = req.res!;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Content-Disposition', contentDisposition(made.fileName));
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('X-Sources-Left-Out', String(made.leftOut));
          res.status(200).send(`${JSON.stringify(made.file, null, 2)}
`);
          return undefined;
        }),
      );
      router.post(
        '/import/preview',
        upload,
        handle(async (req) => {
          const { fileName, text } = sourcesFileText(req);
          const file = readSourcesFile(deps, fileName, text);
          return (await planImport(db, file.fileName, file.entries)).result;
        }),
      );
      router.post(
        '/import',
        upload,
        handle(async (req, actor) => {
          const { fileName, text } = sourcesFileText(req);
          const file = readSourcesFile(deps, fileName, text);
          const { result, ids } = await importSources(deps, file.fileName, file.entries, nowIso(deps));
          await audit({ action: 'import_file', ids: ids.length > 0 ? ids : ['none'], actor, change: { fileName: result.fileName, counts: result.counts } });
          return result;
        }),
      );
      // end v37 TRANSFER

      // A route answering with its own status sets it on req.res; handle sends the JSON (or nothing once ended).
      router.post(
        '/',
        handle(async (req, actor) => {
          const { body, source } = await createSource(deps, req.body, actor);
          await audit({ action: 'create', ids: [source.id], actor, change: body });
          req.res!.status(201);
          return source;
        }),
      );

      router.post(
        '/test',
        handle(async (req) => {
          const body = parseInput(TestSourceBody, req.body ?? {}, 'test');
          // v392 WDLIST (W-e): a Workday career site from any page of it, read as Add source reads it.
          const workdaySite = body.kind === 'workday_site' ? workdaySiteOfPage(body.config.url) : null;
          if (body.kind === 'workday_site' && !workdaySite) throw validationFailed(NO_WORKDAY_SITE, { 'config.url': 'Paste a page of the career site.' });
          const config: Record<string, unknown> =
            body.kind === 'greenhouse'
              ? { ...body.config, token: greenhouseToken(body.config.token) }
              : body.kind === 'lever'
                ? { ...body.config, site: leverSite(body.config.site) }
                : body.kind === 'ashby'
                  ? { ...body.config, board: ashbyBoard(body.config.board) }
                  : body.kind === 'workable'
                    ? { ...body.config, account: workableAccount(body.config.account) }
                    : body.kind === 'workday_site' // v392 WDLIST (W-e)
                      ? { ...workdaySite!, ...(body.config.companyName ? { companyName: body.config.companyName } : {}) }
                      : body.config;
          // v37 FIX-37B (SP v37 FIXES-37 E2, E8): a board a source of which has terms that don't allow automated access is
          // not read by a Test either (nothing sent): the words Run now gives.
          const board = body.kind === 'ft_lake' ? null : boardNameOf(body.kind, config);
          const refusal = board ? await termsRefusalOfBoards(db, [{ kind: body.kind, name: board }]) : null;
          if (refusal) {
            return { ok: false, message: constantsOf(deps).message('MSG_INGEST_SOURCE_TERMS', termsParams(refusal.status)), count: 0, samples: [], companyName: null };
          }
          return requireIngest(deps).test(body.kind, config);
        }),
      );

      router.post('/ft-lake/test', handle((req) => testLake(deps, req.body)));

      // v381 EMBED (SP v381 PLAN E5): the company sites whose job pages show a Greenhouse or Ashby source's board, and an
      // admin's Forget of one (audited): its next job link reads the page again (ingest/embedded-boards.ts).
      router.get(
        '/:id/embedded-sites',
        handle(async (req) => {
          const id = parseInput(Id, req.params.id, 'source id');
          const source = await getSourceRecord(db, id);
          if (!source) throw notFound('That job source');
          return embeddedSitesOfSource(db, source);
        }),
      );
      router.post(
        '/:id/embedded-sites/forget',
        handle(async (req, actor) => {
          const id = parseInput(Id, req.params.id, 'source id');
          const body = parseInput(AdminEmbeddedSiteForgetBodySchema, req.body ?? {}, 'site');
          const source = await getSourceRecord(db, id);
          if (!source) throw notFound('That job source');
          const result = await forgetEmbeddedSiteOfSource(deps, source, body.site, actor.id); // v381 FIX (G6): a mark, kept
          await audit({ action: 'forget_embedded_site', ids: [id], actor, change: { site: body.site, forgotten: result.forgotten } });
          return result;
        }),
      );
      // v381 FIX (SP v381 FIXES-381 G6): an admin's Remember again of a site forgotten for the source's board (audited).
      router.post(
        '/:id/embedded-sites/remember',
        handle(async (req, actor) => {
          const id = parseInput(Id, req.params.id, 'source id');
          const body = parseInput(AdminEmbeddedSiteRememberBodySchema, req.body ?? {}, 'site');
          const source = await getSourceRecord(db, id);
          if (!source) throw notFound('That job source');
          const result = await rememberEmbeddedSiteOfSource(db, source, body.site);
          await audit({ action: 'remember_embedded_site', ids: [id], actor, change: { site: body.site, remembered: result.remembered } });
          return result;
        }),
      );
      // end v381 EMBED

      router.delete(
        '/:id',
        handle(async (req, actor) => {
          const id = parseInput(Id, req.params.id, 'source id');
          await deleteSource(deps, id, running);
          await audit({ action: 'delete', ids: [id], actor, change: null });
          req.res!.status(204).end();
        }),
      );

      router.post(
        '/:id/run',
        handle(async (req, actor) => {
          const id = parseInput(Id, req.params.id, 'source id');
          const source = await getSourceRecord(db, id);
          if (!source) throw notFound('That job source');
          const quick = source.kind === 'seed' || source.kind === 'csv' || source.kind === 'json';
          const { runId } = await requireIngest(deps).run(id, 'manual', { bypassSlots: quick });
          await audit({ action: 'run', ids: [id], actor, change: { runId } });
          req.res!.status(202);
          return { runId, sourceId: id };
        }),
      );

      // v31 RUNS: an admin pauses one source (its running run stops at its next safe point), and continues it.
      router.post(
        '/:id/pause',
        handle(async (req, actor) => {
          const id = parseInput(Id, req.params.id, 'source id');
          const source = await pauseSource(deps, id, actor);
          await audit({ action: 'pause', ids: [id], actor, change: null });
          return source;
        }),
      );
      router.post(
        '/:id/continue',
        handle(async (req, actor) => {
          const id = parseInput(Id, req.params.id, 'source id');
          const source = await continueSource(deps, id, actor);
          await audit({ action: 'continue', ids: [id], actor, change: null });
          return source;
        }),
      );
    },
  });
}

/** Mounted at /api/admin/runs. */
export function createRunsRouter(deps: AppDeps): Router {
  return adminRouter(deps, {
    resource: 'run',
    id: Id,
    // v31 RUNS: with whether every run is paused (since when, by whom), for the Runs tab's header.
    list: {
      query: AdminRunsQuerySchema,
      run: async (_deps, query) => ({ ...(await adminRuns(deps.db, runsOptionsOf(query))), paused: await runsPausedState(deps.db) }),
    },
    get: (_deps, id) => adminRun(deps.db, id),
    // v31 RUNS: Pause and Continue, of every run and of one run (pause.ts), each audited.
    routes(router, { handle, audit }) {
      // v35 ADMIN (PLAN H6): an import run's Sources found, and Enable all / Disable all of the ones it made.
      router.get(
        '/:id/sources',
        handle(async (req) => {
          const id = parseInput(Id, req.params.id, 'run id');
          const found = await runSources(deps.db, id, waitingIn(deps));
          if (!found) throw notFound('That run');
          return found;
        }),
      );
      router.post(
        '/:id/sources',
        handle(async (req, actor) => {
          const id = parseInput(Id, req.params.id, 'run id');
          const body = parseInput(AdminRunSourcesBodySchema, req.body ?? {}, 'change');
          const done = await runSourcesAll(deps.db, id, body.action, nowIso(deps), bulkWords(deps), actor); // v36 SOURCES: the admin
          if (!done) throw notFound('That run');
          await audit({ action: `${body.action}_found_sources`, ids: [id], actor, change: { matched: done.result.matched, changed: done.changed } });
          return done.result;
        }),
      );
      router.post(
        '/pause',
        handle(async (_req, actor) => {
          const result = await pauseAllRuns(deps, actor);
          await audit({ action: 'pause', ids: ['all'], actor, change: { stopping: result.stopping } });
          return result;
        }),
      );
      router.post(
        '/continue',
        handle(async (_req, actor) => {
          const result = await continueAllRuns(deps, actor);
          await audit({ action: 'continue', ids: ['all'], actor, change: { resumed: result.resumed } });
          return result;
        }),
      );
      router.post(
        '/:id/pause',
        handle(async (req, actor) => {
          const id = parseInput(Id, req.params.id, 'run id');
          const run = await pauseRun(deps, id, actor);
          await audit({ action: 'pause', ids: [id], actor, change: null });
          return run;
        }),
      );
      router.post(
        '/:id/continue',
        handle(async (req, actor) => {
          const id = parseInput(Id, req.params.id, 'run id');
          const started = await continueRun(deps, id, actor);
          await audit({ action: 'continue', ids: [id], actor, change: started });
          req.res!.status(202);
          return started;
        }),
      );
    },
  });
}

/** Mounted at /api/admin/sourcing: GET /report?day=YYYY-MM-DD, the day's sourcing (12 §9.8; today, UTC, by default). */
export function createSourcingReportRouter(deps: AppDeps): Router {
  return adminRouter(deps, {
    resource: 'sourcing report',
    routes(router, { handle }) {
      router.get(
        '/report',
        handle((req) => {
          const query = parseInput(ReportQuery, req.query, 'query');
          return sourcingDailyReport(deps.db, query.day ?? nowIso(deps).slice(0, 10), runnableKinds(deps)); // v30 INT-4
        }),
      );
    },
  });
}

/** Mounted at /api/admin/import. */
export function createImportRouter(deps: AppDeps): Router {
  // multipart/form-data with a `file` field (the console), or JSON { fileName, content } (scripts and tests).
  const upload: RequestHandler = (req, res, next) => getFileStore(deps).uploadSingle('file', { required: false })(req, res, next);
  return adminRouter(deps, {
    resource: 'import',
    routes(router, { handle, audit }) {
      // Google Sheet imports: /api/admin/import/sheets/{account,preview,jobs}.
      router.use('/sheets', createSheetImportRouter(deps));

      /** POST /api/admin/import/jobs/preview: the columns, a guessed mapping and the first rows. Saves nothing. */
      router.post('/jobs/preview', upload, (req, res) => {
        const { fileName, text, mapping } = importText(req);
        const table = readImport(fileName, text);
        const guessed = guessMapping(table.columns);
        const chosen = mapping ? cleanMapping({ ...guessed, ...mapping }, table.columns) : guessed;
        const check = tablePostings(fileName, text, chosen);
        res.json({
          fileName,
          format: table.format,
          columns: table.columns,
          mapping: chosen,
          fields: importFieldInfo(),
          rowCount: table.rows.length,
          jobCount: check.postings.length,
          sample: table.rows.slice(0, 5).map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value.slice(0, 300)]))),
          missingRequired: REQUIRED_IMPORT_FIELDS.filter((field) => !chosen[field]),
          problems: check.failures.slice(0, 20).map((failure) => failure.message),
        });
      });

      /**
       * POST /api/admin/import/jobs: stores the file as a csv/json source and imports it. 201 { source, run, runId } once
       * the import finished; a file of more than BACKGROUND_IMPORT_ROWS rows answers 202 { source, run: null, runId } at
       * once and imports in the background (the console follows it under Runs). A name that a Google Sheet import holds
       * answers 409.
       */
      router.post(
        '/jobs',
        upload,
        handle(async (req, actor) => {
          const { fileName, text, mapping, name: label } = importText(req);
          const table = readImport(fileName, text);
          const chosen = cleanMapping(mapping ?? guessMapping(table.columns), table.columns);
          const missing = REQUIRED_IMPORT_FIELDS.filter((field) => !chosen[field]);
          if (missing.length) {
            throw validationFailed(`Choose the column for ${missing.map((field) => IMPORT_FIELD_LABEL[field].toLowerCase()).join(', ')}.`);
          }
          const result = await storeAndRunImport(deps, {
            kind: table.format,
            sourceName: label || fileName,
            fileName,
            text,
            mapping: chosen,
            rowCount: table.rows.length,
          });
          await audit({ action: 'import', ids: [result.body.source.id], actor, change: { fileName, rows: table.rows.length } });
          req.res!.status(result.status);
          return { ...result.body, links: importLinksNote(deps, table.columns, chosen.url) }; // v31 LINK2
        }),
      );
    },
  });
}
