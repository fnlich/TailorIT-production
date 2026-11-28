-- v3.9 ATS (SP v39 PLAN "P"; SP v39 EVIDENCE.md C1, C2, C4, C5, C6): five platforms the owner asked for on 2026-11-27
-- become board kinds (each one board-kind descriptor: @tailorit/shared/sourcing boards/<kind>.ts and the API's
-- features/ingest/boards/<kind>.ts; v38-board-registry.test.ts compares each row with its descriptor's).
--
-- 1. job_source_kinds gains, each the ATS's own posting data read from its pages (structured_data, precedence 4):
--      careerplug    CareerPlug    a company's list (/jobs, one JSON-LD ItemList) and each posting's page (JSON-LD)
--      jazzhr        JazzHR        a company's list (/apply) and each posting's page (ApplyToJob; HTTP 410 = gone)
--      dover         Dover         links only (runs false), never read: its job data (/api/) is robots-disallowed
--      clearcompany  ClearCompany  links only (runs false), never read: robots.txt disallows every page
--      ukgready      UKG Ready     links only (runs false), never read: entertimeonline.com's robots.txt disallows
--                                  every page (UKG Ready's saashr.com links are not this kind's)
-- 2. platforms gains `dover` (a board alias 'dover:<company>'); careerplug, jazzhr, clearcompany and ukgready are rows
--    since the baseline.
-- 3. A job whose apply link is on dover.com or entertimeonline.com reads as `dover` / `ukgready` in jobs.apply_platform,
--    no longer as 'site' (features/mcp/platform.ts PLATFORM_HOSTS says the same in code; pg-baseline.test.ts and
--    v39-ats-migration.test.ts keep the two equal). The function's other lines are as 0068 left them (cumulative: 0021's,
--    then each v3.8 package's, then this file's; linkedin.com last). The jobs already stored on those hosts are written
--    again to themselves (a stored generated column is computed when its row is written), and job_search's copy follows.
-- 4. A career site an admin added on a host of the three platforms TailorIT never reads (jobs.dover.com,
--    <company>.clearcompany.com, secure<n>.entertimeonline.com) is turned off, with a dated note before the admin's own
--    note (features/ingest/career/platforms.ts NEVER_READ_CAREER_SITE_NOTE_V39), as 0070 did for v3.8's; it can't be
--    turned on again (router.ts patchSource, sources.ts bulkSources and career/run.ts refuse it). Its terms, robots
--    status, jobs and links are left as they are.
--
-- Every statement may run again (each finds nothing left to change).

INSERT INTO job_source_kinds(kind, label, access, runs, precedence, attribution, raw_keep_days) VALUES
  ('careerplug', 'CareerPlug', 'structured_data', true, 4, NULL, 30),
  ('jazzhr', 'JazzHR', 'structured_data', true, 4, NULL, 30),
  ('dover', 'Dover', 'structured_data', false, 4, NULL, 30),
  ('clearcompany', 'ClearCompany', 'structured_data', false, 4, NULL, 30),
  ('ukgready', 'UKG Ready', 'structured_data', false, 4, NULL, 30)
  ON CONFLICT (kind) DO NOTHING;

INSERT INTO platforms(key, label, auto_apply) VALUES ('dover', 'Dover', 'tab')
  ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION tailorit_url_platform(url text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN url IS NULL OR btrim(url) = '' THEN 'unknown'
    WHEN tailorit_url_host(url) IS NULL THEN 'site'
    ELSE coalesce((
      SELECT p.platform FROM (VALUES
        (1, 'greenhouse', 'greenhouse.io'), (2, 'lever', 'lever.co'), (3, 'ashby', 'ashbyhq.com'),
        (4, 'workday', 'myworkdayjobs.com'), (5, 'workday', 'myworkdaysite.com'), (6, 'workable', 'workable.com'),
        (7, 'icims', 'icims.com'), (8, 'taleo', 'taleo.net'), (9, 'successfactors', 'successfactors.com'),
        (10, 'successfactors', 'successfactors.eu'), (11, 'oracle', 'oraclecloud.com'),
        (12, 'oracle', 'oraclegovcloud.com'), (13, 'jobvite', 'jobvite.com'), (14, 'jazzhr', 'applytojob.com'),
        (15, 'bamboohr', 'bamboohr.com'), (16, 'rippling', 'rippling.com'), (17, 'breezy', 'breezy.hr'),
        (18, 'careerplug', 'careerplug.com'), (19, 'pinpoint', 'pinpointhq.com'),
        (20, 'paycor', 'recruitingbypaycor.com'), (21, 'hibob', 'hibob.com'), (22, 'ultipro', 'ultipro.com'),
        (23, 'dayforce', 'dayforcehcm.com'), (24, 'paylocity', 'paylocity.com'), (25, 'dice', 'dice.com'),
        (26, 'clearcompany', 'clearcompany.com'), (27, 'adp', 'adp.com'),
        (28, 'smartrecruiters', 'smartrecruiters.com'), (29, 'personio', 'personio.de'),
        (30, 'personio', 'personio.com'), (31, 'recruitee', 'recruitee.com'),
        -- v3.8 INT: cumulative: each earlier v3.8 migration's lines (0065 to 0068), then each v3.9 file's; linkedin.com last
        -- v3.8 ATS-A
        (32, 'gem', 'gem.com'), (33, 'teamtailor', 'teamtailor.com'),
        -- v3.8 ATS-B
        (34, 'zohorecruit', 'zohorecruit.com'), (35, 'zohorecruit', 'zohorecruit.eu'), (36, 'zohorecruit', 'zohorecruit.in'),
        (37, 'zohorecruit', 'zohorecruit.com.au'), (38, 'join', 'join.com'), (39, 'recruiterflow', 'recruiterflow.com'),
        -- v3.8 ATS-C
        (40, 'paycom', 'paycomonline.net'), (41, 'avature', 'avature.net'),
        -- v3.8 ATS-D
        (42, 'ultipro', 'rec.pro.ukg.net'), (43, 'jobdiva', 'jobdiva.com'), (44, 'phenom', 'phenompro.com'),
        -- v3.9 ATS
        (45, 'dover', 'dover.com'), (46, 'ukgready', 'entertimeonline.com'),
        (47, 'linkedin', 'linkedin.com')
      ) AS p(rank, platform, suffix)
      WHERE right('.' || tailorit_url_host(url), char_length(p.suffix) + 1) = '.' || p.suffix
      ORDER BY p.rank LIMIT 1),
      CASE WHEN strpos(lower(url), 'gh_jid=') > 0 THEN 'greenhouse' ELSE 'site' END)
  END
$$;

UPDATE jobs SET apply_url = apply_url
  WHERE apply_platform = 'site' AND tailorit_url_platform(apply_url) IN ('dover', 'ukgready');

UPDATE job_search s SET apply_platform = j.apply_platform
  FROM jobs j
  WHERE j.id = s.job_id AND s.apply_platform = 'site' AND j.apply_platform IN ('dover', 'ukgready');

UPDATE job_sources
   SET enabled = false,
       updated_at = now(),
       terms_note = left(
         '2026-11-27: TailorIT doesn''t read this platform (its robots.txt asks robots not to read its job pages or data), so this career site was turned off and can''t be turned on.'
           || CASE WHEN COALESCE(terms_note, '') = '' THEN '' ELSE ' ' || terms_note END,
         1000)
 WHERE kind = 'career_site'
   AND lower(rtrim(COALESCE(NULLIF(host, ''), config->>'host', ''), '.')) ~ '^(jobs[.]dover[.]com|(?!cc-)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?[.]clearcompany[.]com|secure[0-9]{0,2}[.]entertimeonline[.]com)$'
   AND strpos(COALESCE(terms_note, ''), '2026-11-27: TailorIT doesn''t read this platform') = 0;
