import type { BoardSourceKind } from '@tailorit/shared/sourcing';

// v391 AUTO (SP v391 PLAN X-e): the path of each board kind's posting pages, the half of the extension's posting
// patterns that the board registry does not hold (its other half, each kind's host pattern, is its descriptor's
// `hosts`; a kind of any host is read by its descriptor's `linkPath`). apps/api/test/v391-extension-contract.test.ts
// writes @tailorit/shared/extension's posting-patterns.ts from the registry and this table:
//
//   WRITE_EXTENSION_CONTRACT=1 npx vitest run apps/api/test/v391-extension-contract.test.ts
//
// (it rewrites the list and the extension contract's record; without the flag it fails while either is stale). A kind
// is in the list when TailorIT reads its posting links (an addable ATS, or a descriptor whose `posting.refOfLink` names
// the posting) and does not refuse to read it (its descriptor's `neverRead`). The test fails for such a
// kind with no line here, for a line of no kind, for a descriptor example TailorIT reads that its kind's patterns miss,
// and for a catch-all (any host, or a path a site's other pages have). A kind TailorIT does not read yet keeps its line,
// so the regeneration picks it up the day its descriptor reads its links.
//
// Each form: `path` from the path's start, read without regard to case (prefer the posting's own shape: its id); `need`,
// the query parameters it names the posting by; `keep`, those kept in the address the extension sends when its own
// naming of the page would drop them; `fragment`, the route that names the posting where it lives in the fragment;
// `hosts`, a narrower host pattern than the kind's own where TailorIT reads only some of its hosts (Greenhouse's global
// boards, never its EU ones). The test fails for a descriptor example a pattern names that TailorIT does not read.

/** A posting page's form (see the top). */
export interface PostingPath {
  /** Narrower than the kind's own hosts (each host it takes is one of the kind's); default: the descriptor's `hosts`. */
  readonly hosts?: string;
  readonly path: string;
  readonly need?: readonly string[];
  readonly keep?: readonly string[];
  readonly fragment?: string;
}

/** Greenhouse's global boards' hosts (its EU ones are job-boards.eu. and boards.eu.). */
const GREENHOUSE_GLOBAL = String.raw`^(?:job-)?boards\.greenhouse\.io$`;

/** A UUID, as the platforms write one in a path. */
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

// v391 FIX-S (SP v391 FIXES-391 D2; REVIEW391-ext H1 b, owner 1): SAP SuccessFactors' career sites alone,
// career<n>.successfactors.com / .eu (the pinned lookup's and the extension's own career host): never SAP's employee hosts
// (performancemanager<n>, api and the rest) nor the unconfirmed *.sapsf.com hosts. The extension reports nothing from
// them, and TailorIT refuses a report from them (auto-add.ts reportableLinkOf: reportedFromHost); a person's own Add job
// of any SuccessFactors link the reader takes, and the kind's runs and sources, are unchanged.
const SUCCESSFACTORS_CAREER = String.raw`^career\d{0,3}\.successfactors\.(?:com|eu)$`;

// v391 FIX-S (SP v391 FIXES-391 D4; REVIEW391-beh L3): on app.dover.com (Dover's employer app) only the application page
// /apply/<company>/<job> is a posting; jobs.dover.com and a company's <sub>.dover.com keep /[apply/]<company>/<job>.
const DOVER_APP = String.raw`^app\.dover\.com$`;
const DOVER_JOB_HOSTS = String.raw`^(?!(?:app|staging|www)\.)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.dover\.com$`;

/** Every board kind's posting forms (see the top), in the registry's order. */
export const POSTING_PATHS: Readonly<Partial<Record<BoardSourceKind, readonly PostingPath[]>>> = {
  // /<board>/jobs/<id>; the embedded form /embed/job_app?for=<board>&token=<id>; the global boards alone (TailorIT reads
  // no EU board: autofill addablePosting, ingest/boards/greenhouse.ts greenhouseRefOfLink).
  greenhouse: [
    { hosts: GREENHOUSE_GLOBAL, path: String.raw`^/[^/]+/jobs/\d+/?$` },
    { hosts: GREENHOUSE_GLOBAL, path: '^/embed/job_app/?$', need: ['for', 'token'], keep: ['for', 'token'] },
  ],
  // /<site>/<posting id>[/apply][/thanks].
  lever: [{ path: `^/[^/]+/${UUID}(?:/apply)?(?:/thanks)?/?$` }],
  // /<board>/<posting id>[/application].
  ashby: [{ path: `^/[^/]+/${UUID}(?:/application)?/?$` }],
  // apply.workable.com/<account>/j/<shortcode>[/apply], <account>.workable.com/j/<shortcode>.
  workable: [{ path: '^/(?:[^/]+/)?j/[0-9a-z]{6,20}(?:/apply)?/?$' }],
  // [<locale>/][recruiting/<tenant>/]<site>/job/<location>/<slug>_<id>, or …/details/<slug>_<id>, and their Apply pages.
  workday: [{ path: '^/(?:[^/]+/){1,4}(?:job|details)/[^/]+' }],
  // /o/<offer>[/c/new].
  recruitee: [{ path: '^/o/[^/]+(?:/c/new)?/?$' }],
  // /p/<position id>[-<slug>][/apply].
  breezy: [{ path: '^/p/[0-9a-f]{12}(?:-[^/]*)?(?:/apply)?/?$' }],
  // /careers/<id>[/detail].
  bamboohr: [{ path: String.raw`^/careers/\d+(?:/detail)?/?$` }],
  // /jobs/<id>/[<slug>/]job, and the posting's steps.
  icims: [{ path: String.raw`^/jobs/\d+/(?:[^/]+/)?(?:job|login|candidate|questions|eeo|form|assessment)/?$` }],
  // jobs.gem.com/<board>/<post id>.
  gem: [{ path: '^/[^/]+/[a-z0-9_-]{6,200}/?$' }],
  // [/<locale>]/postings/<id>[/applications/new].
  pinpoint: [{ path: `^/(?:[a-z]{2}(?:-[a-z]{2})?/)?postings/${UUID}(?:/applications/new)?/?$` }],
  // [/<locale>]/<board>/jobs/<id>[/apply].
  rippling: [{ path: `^/(?:[a-z]{2,3}(?:-[a-z0-9]{2,4})?/)?[^/]+/jobs/${UUID}(?:/apply)?/?$` }],
  // [/<locale>]/jobs/<id>[-<slug>].
  teamtailor: [{ path: String.raw`^/(?:[a-z]{2}(?:-[a-z]{2})?/)?jobs/\d+(?:-[^/]*)?/?$` }],
  // /hcmUI/CandidateExperience/<lang>/sites/<site>/job/<id> (or /requisitions/preview/<id>), and its apply pages.
  oracle: [{ path: String.raw`^/hcmUI/CandidateExperience/[^/]+/sites/[^/]+/(?:job|requisitions/preview)/\d+(?:/|$)` }],
  // The guest page and the steps after sign-in, ?cid=<client>&jobId=<id>[&ccId=…].
  adp: [
    {
      path: String.raw`^/mascsr/(?:default|applicant)/mdf/recruitment/(?:recruitment|postLogin)\.html$`,
      need: ['cid', 'jobId'],
      keep: ['cid', 'jobId', 'ccId'],
    },
  ],
  // /jobs/<portal>/<id>[/<slug>].
  zoho_recruit: [{ path: String.raw`^/jobs/[^/]+/\d{6,25}(?:/[^/]+)?/?$` }],
  // /companies/<company>/<id>[-<slug>], /jobs/<id>[-<slug>].
  join: [{ path: String.raw`^/(?:companies/[^/]+|jobs)/\d+(?:-[^/]*)?/?$` }],
  // /<company>/jobs/<id>.
  recruiterflow: [{ path: String.raw`^/[^/]+/jobs/\d+/?$` }],
  // [/<locale>]/<company>/<site>/jobs/<id>, and its apply pages.
  dayforce: [{ path: String.raw`^/(?:[a-z]{2,3}-[a-z]{2}/)?[^/]+/[^/]+/jobs/\d+(?:/|$)` }],
  // /<Company>/<id>[-<slug>] or /<Company>/<uuid>; the one-click and referral applications' publications.
  smartrecruiters: [
    { path: `^/(?:oneclick-ui|external-referrals)/company/[^/]+/publication/${UUID}(?:/screening)?/?$` },
    { path: String.raw`^/[^/]+/(?:\d{6,20}(?:-[^/]*)?|` + UUID + ')/?$' },
  ],
  // /<company>/job/<id>[/apply].
  jobvite: [{ path: '^/[^/]+/job/[a-z0-9]{4,}(?:/apply)?/?$' }],
  // /careersection/<section>/jobdetail.ftl?job=<id> (and its apply pages).
  // v391 FIX-S (SP v391 FIXES-391 D3; REVIEW391-ext L1): only the parameter that names the posting (TailorIT's reads set
  // their own language).
  taleo: [{ path: String.raw`^/careersection/[^/]+/(?:jobdetail\.ftl|jobapply\.ftl|flow\.jsf|application\.jss)$`, need: ['job'], keep: ['job'] }],
  // [/<locale>]/<portal>/JobDetail/[<slug>/]<id>.
  avature: [{ path: String.raw`^/(?:[^/]+/){1,2}JobDetail/(?:[^/]+/)?\d+/?$` }],
  // /Recruiting/Jobs/Details/<id>, /Recruiting/Jobs/Apply/<id>.
  paylocity: [{ path: String.raw`^/Recruiting/Jobs/(?:Details|Apply)/\d+/?$` }],
  // /v4/ats/web.php/portal/<client key>/jobs/<id>.
  paycom: [{ path: String.raw`^/v4/ats/web\.php/portal/[0-9a-f]{32}/jobs/\d+/?$` }],
  // /<tenant>/JobBoard/<board>/OpportunityDetail?opportunityId=<id> (or OpportunityApply).
  ukg: [{ path: `^/[^/]+/JobBoard/${UUID}/Opportunity(?:Detail|Apply)/?$`, need: ['opportunityId'], keep: ['opportunityId'] }],
  // /career?career_ns=job_listing&company=<company>&career_job_req_id=<id>. v391 FIX-S (D2): on SAP's career hosts alone.
  successfactors: [
    {
      hosts: SUCCESSFACTORS_CAREER,
      path: '^/career/?$',
      need: ['career_job_req_id'],
      keep: ['career_ns', 'company', 'career_company', 'career_job_req_id'],
    },
  ],
  // [/<country>/<language>]/job/<id>[/<slug>].
  phenom: [{ path: '^/(?:[a-z]{2}/[a-z]{2}/)?job/[^/]+' }],
  // /portal/?a=<portal>#/jobs/<id>.
  jobdiva: [{ path: '^/portal/?$', need: ['a'], keep: ['a'], fragment: String.raw`^#/jobs/\d{1,12}` }],
  // jobs.workable.com/view/<id>[/<slug>].
  workable_jobs: [{ path: '^/view/[^/]+(?:/[^/]+)?/?$' }],
  // /jobs/<id>[/apps/new].
  careerplug: [{ path: String.raw`^/jobs/\d+(?:/apps/new)?/?$` }],
  // /apply/<code>/<slug>.
  jazzhr: [{ path: '^/apply/[a-z0-9]{10}/[^/]+/?$' }],
  // [/apply]/<company>/<job id>. v391 FIX-S (D4): app.dover.com's /apply/<company>/<job id> alone.
  dover: [
    { hosts: DOVER_APP, path: `^/apply/[^/]+/${UUID}/?$` },
    { hosts: DOVER_JOB_HOSTS, path: `^/(?:apply/)?[^/]+/${UUID}/?$` },
  ],
  // /careers/jobs/<id>[/apply[/<application>]].
  clearcompany: [{ path: `^/careers/jobs/${UUID}(?:/apply(?:/[^/]+)?)?/?$` }],
  // /ta/<company>.careers?ShowJob=<id>[&lang=…]. v391 FIX-S (D3; REVIEW391-ext L1): ShowJob alone is sent (the page's
  // lang is no part of the posting; TailorIT's reads set their own).
  ukgready: [{ path: String.raw`^/ta/[^/]+\.careers/?$`, need: ['ShowJob'], keep: ['ShowJob'] }],
  // <site>/[<folders>/]wp-content/plugins/bullhorn-oscp/[index.html]#/jobs/<id> on any host.
  bullhorn: [
    {
      path: String.raw`^/(?:[^/]+/){0,8}wp-content/plugins/bullhorn-oscp/?(?:index\.html?)?$`,
      fragment: String.raw`^#/jobs/[1-9]\d{0,11}`,
    },
  ],
  // v391 MORE-A (INT): /jobs/<uuid>[/apply].
  hibob: [{ path: `^/jobs/${UUID}(?:/apply)?/?$` }],
  // v391 MORE-A (INT): /careers/job/<pid>; /careers, /careers/apply, /careers/apply/success with one pid=.
  eightfold: [
    { path: String.raw`^/careers/job/\d{1,20}/?$` },
    { path: '^/careers(?:/apply(?:/success)?)?/?$', need: ['pid'], keep: ['pid'] },
  ],
  // v391 MORE-A (INT): /<cluster><NN>/ats/careers/v2/viewRequisition (or applyRequisition) ?org=&cws=&rid=.
  taleobe: [
    {
      path: String.raw`^/[a-z]{2,8}\d{1,3}/ats/careers/v2/(?:view|apply)Requisition$`,
      need: ['org', 'cws', 'rid'],
      keep: ['org', 'cws', 'rid'],
    },
  ],
  // v391 MORE-B (INT): /jobs/<id> (Jibe's posting page: its iCIMS job number).
  jibe: [{ path: String.raw`^/jobs/\d+/?$` }],
  // v391 MORE-B (INT): /jobs/<id>[.html] on a company's isolved Hire or ApplicantPro site.
  isolvedhire: [{ path: String.raw`^/jobs/\d+(?:\.html)?/?$` }],
  // v391 MORE-B (INT): careers.hireology.com/<company>/<id>/description.
  hireology: [{ path: String.raw`^/[^/]+/\d+/description/?$` }],
};

// v391 FIX-S (SP v391 FIXES-391 D2) ----------------------------------------------------------------------------------
/**
 * Whether TailorIT takes the extension's automatic report of a link of `kind` from `host` (lower case, no trailing dot):
 * the host is one of its posting forms' hosts (a form's own narrower `hosts`, else the kind's), so the server refuses
 * exactly what the extension's generated patterns never send (SuccessFactors' career<n> hosts alone). A kind of any host
 * (a path board: Bullhorn's portal) takes any. Only the automatic report asks it (auto-add.ts reportableLinkOf).
 */
export function reportedFromHost(kind: string, host: string, kindHosts: string | null): boolean {
  const forms = POSTING_PATHS[kind as BoardSourceKind] ?? [];
  const patterns = forms.length > 0 ? forms.map((form) => form.hosts ?? kindHosts) : [kindHosts];
  if (patterns.some((pattern) => pattern === null)) return true;
  return patterns.some((pattern) => new RegExp(pattern!).test(host));
}
// end v391 FIX-S
