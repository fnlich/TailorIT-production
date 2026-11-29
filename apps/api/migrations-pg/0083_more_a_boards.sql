-- v3.9.1 MORE-A (SP v391 PLAN M-e, M-g; SP v391 EVIDENCE-3 §1, §3, §9; the owner, 2026-11-27: "if needed, add more ats
-- platforms"): three platforms become board kinds (each one board-kind descriptor: @tailorit/shared/sourcing
-- boards/<kind>.ts and the API's features/ingest/boards/<kind>.ts; v38-board-registry.test.ts compares each row with its
-- descriptor's).
--
-- 1. job_source_kinds gains, each run on its schedule (precedence 4, raw kept 30 days):
--      hibob      HiBob                   a company's careers site's job list (/api/job-ad: HiBob's job data API, each
--                                         job's text with it)
--      eightfold  Eightfold               a company's careers site's job search (/api/pcsx/search: Eightfold's job data
--                                         API), then each new job's page (schema.org JobPosting)
--      taleobe    Taleo Business Edition  a company's careers site's list page, then each new job's page (JobPosting);
--                                         platform `taleo` (its board alias 'taleo:<host>/<cluster><NN>/<ORG>/<cws>')
--    Their platforms rows (hibob, eightfold, taleo) are the baseline's.
-- 2. tailorit_url_platform reads an Eightfold careers site (eightfold.ai) as `eightfold`, no longer as 'site', and names
--    Taleo Business Edition's hosts (tbe.taleo.net) on a line of their own before Taleo's (the same platform, `taleo`:
--    nothing reads otherwise); features/mcp/platform.ts PLATFORM_HOSTS says the same in code (pg-baseline.test.ts and
--    v391-more-a-runs.test.ts keep the two equal). Its other lines are as 0082 left them (cumulative: 0021's, each v3.8
--    file's, v3.9's, then v3.9.1 NPLAT's sapsf.com and saashr.com: v3.9.1 INT; linkedin.com last; ranks contiguous, so
--    every line after Taleo Business Edition's moves down one).
--    The jobs already stored on eightfold.ai are written again to themselves (a stored generated column is computed when
--    its row is written), and job_search's copy of the platform follows.
-- 3. HiBob's runs and links read its API alone (readsApiOnly): a source of it has no robots.txt verdict
--    (`not_applicable`, as 0077 wrote for v3.9.0's API-only kinds; its new sources are made so). No source of the kind
--    exists before this file; the statement finds nothing to change unless a later file ran first.
-- No source changes kind or is turned on or off; no job, link or key is added or removed.
--
-- Every statement may run again (each finds nothing left to change).

INSERT INTO job_source_kinds(kind, label, access, runs, precedence, attribution, raw_keep_days) VALUES
  ('hibob', 'HiBob', 'public_api', true, 4, NULL, 30),
  ('eightfold', 'Eightfold', 'public_api', true, 4, NULL, 30),
  ('taleobe', 'Taleo Business Edition', 'structured_data', true, 4, NULL, 30)
  ON CONFLICT (kind) DO NOTHING;

CREATE OR REPLACE FUNCTION tailorit_url_platform(url text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN url IS NULL OR btrim(url) = '' THEN 'unknown'
    WHEN tailorit_url_host(url) IS NULL THEN 'site'
    ELSE coalesce((
      SELECT p.platform FROM (VALUES
        (1, 'greenhouse', 'greenhouse.io'), (2, 'lever', 'lever.co'), (3, 'ashby', 'ashbyhq.com'),
        (4, 'workday', 'myworkdayjobs.com'), (5, 'workday', 'myworkdaysite.com'), (6, 'workable', 'workable.com'),
        (7, 'icims', 'icims.com'), (8, 'taleo', 'tbe.taleo.net'), (9, 'taleo', 'taleo.net'),
        (10, 'successfactors', 'successfactors.com'), (11, 'successfactors', 'successfactors.eu'),
        (12, 'oracle', 'oraclecloud.com'), (13, 'oracle', 'oraclegovcloud.com'), (14, 'jobvite', 'jobvite.com'),
        (15, 'jazzhr', 'applytojob.com'), (16, 'bamboohr', 'bamboohr.com'), (17, 'rippling', 'rippling.com'),
        (18, 'breezy', 'breezy.hr'), (19, 'careerplug', 'careerplug.com'), (20, 'pinpoint', 'pinpointhq.com'),
        (21, 'paycor', 'recruitingbypaycor.com'), (22, 'hibob', 'hibob.com'), (23, 'ultipro', 'ultipro.com'),
        (24, 'dayforce', 'dayforcehcm.com'), (25, 'paylocity', 'paylocity.com'), (26, 'dice', 'dice.com'),
        (27, 'clearcompany', 'clearcompany.com'), (28, 'adp', 'adp.com'),
        (29, 'smartrecruiters', 'smartrecruiters.com'), (30, 'personio', 'personio.de'),
        (31, 'personio', 'personio.com'), (32, 'recruitee', 'recruitee.com'),
        -- v3.8 INT: cumulative: each v3.8 file's lines (0065 to 0068), then each later file's; linkedin.com last
        -- v3.8 ATS-A
        (33, 'gem', 'gem.com'), (34, 'teamtailor', 'teamtailor.com'),
        -- v3.8 ATS-B
        (35, 'zohorecruit', 'zohorecruit.com'), (36, 'zohorecruit', 'zohorecruit.eu'),
        (37, 'zohorecruit', 'zohorecruit.in'), (38, 'zohorecruit', 'zohorecruit.com.au'), (39, 'join', 'join.com'),
        (40, 'recruiterflow', 'recruiterflow.com'),
        -- v3.8 ATS-C
        (41, 'paycom', 'paycomonline.net'), (42, 'avature', 'avature.net'),
        -- v3.8 ATS-D
        (43, 'ultipro', 'rec.pro.ukg.net'), (44, 'jobdiva', 'jobdiva.com'), (45, 'phenom', 'phenompro.com'),
        -- v3.9 ATS (0073)
        (46, 'dover', 'dover.com'), (47, 'ukgready', 'entertimeonline.com'),
        -- v3.9 BULL: no host line (a Bullhorn portal is read by its path, below)
        -- v3.9.1 NPLAT (0082)
        (48, 'successfactors', 'sapsf.com'), (49, 'ukgready', 'saashr.com'),
        -- v3.9.1 MORE-A (0083; Taleo Business Edition's line is above, before Taleo's: the same platform)
        (50, 'eightfold', 'eightfold.ai'),
        (51, 'linkedin', 'linkedin.com')
      ) AS p(rank, platform, suffix)
      WHERE right('.' || tailorit_url_host(url), char_length(p.suffix) + 1) = '.' || p.suffix
      ORDER BY p.rank LIMIT 1),
      CASE
        -- v3.9 BULL: a Bullhorn portal's address on any host (its path), before a company page's ?gh_jid=.
        WHEN lower(url) ~ '^https?://[^/?#]+(/[^?#]*)?/wp-content/plugins/bullhorn-oscp([/?#]|$)' THEN 'bullhorn'
        WHEN strpos(lower(url), 'gh_jid=') > 0 THEN 'greenhouse'
        ELSE 'site'
      END)
  END
$$;

UPDATE jobs SET apply_url = apply_url
  WHERE apply_platform = 'site' AND tailorit_url_platform(apply_url) = 'eightfold';

UPDATE job_search s SET apply_platform = j.apply_platform
  FROM jobs j
  WHERE j.id = s.job_id AND s.apply_platform = 'site' AND j.apply_platform = 'eightfold';

UPDATE job_sources
   SET robots_status = 'not_applicable',
       robots_checked_at = now()
 WHERE robots_status <> 'not_applicable'
   AND kind IN ('hibob');
