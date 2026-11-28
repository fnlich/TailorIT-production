-- v3.9 BULL (SP v39 PLAN P "Bullhorn OSCP"): Bullhorn's career portal (the open-source Career Portal a staffing company
-- serves from its own WordPress site, <site>/…/wp-content/plugins/bullhorn-oscp/#/jobs/<id>) as a board kind.
--
-- 1. job_source_kinds gains `bullhorn` "Bullhorn" (public_api, runs, precedence 4): one portal's open jobs, read from the
--    portal's app.json and Bullhorn's public REST host (its board descriptor: packages/shared/src/sourcing/boards/
--    bullhorn.ts; v38-board-registry.test.ts compares the row with it).
-- 2. platforms gains `bullhorn` (its board alias is 'bullhorn:<the portal's address>').
-- 3. tailorit_url_platform reads an address whose PATH is a Bullhorn portal's (…/wp-content/plugins/bullhorn-oscp, then
--    '/', '?', '#' or its end) as `bullhorn`, on any host, after every host suffix (no suffix is Bullhorn's: its portals
--    live on the companies' own sites) and before ?gh_jid= (features/mcp/platform.ts BULLHORN_PATH says the same in code;
--    v39-bullhorn.test.ts keeps the two equal). Its other lines are as 0073 left them (cumulative: 0021's, then each
--    v3.8 package's, then v3.9 ATS's dover.com and entertimeonline.com; linkedin.com last; v3.9 INT). The jobs already
--    stored with such an apply link are written again to themselves (a stored generated column is computed when its row
--    is written), and job_search's copy of the platform follows.
-- No source changes kind and no job, link or key is added or removed. A portal's link stored before (Couldn't verify, a
-- person's own job) keeps its old form and key: the clean link (the trailing slash and #/jobs/<id> kept) and the link
-- key (the job's id kept) apply to every new add, Retry read and import from now on.
--
-- Every statement may run again (each finds nothing left to change).

INSERT INTO job_source_kinds(kind, label, access, runs, precedence, attribution, raw_keep_days) VALUES
  ('bullhorn', 'Bullhorn', 'public_api', true, 4, NULL, 30)
  ON CONFLICT (kind) DO NOTHING;

INSERT INTO platforms(key, label, auto_apply) VALUES ('bullhorn', 'Bullhorn', 'tab')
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
        -- v3.9 ATS (0073)
        (45, 'dover', 'dover.com'), (46, 'ukgready', 'entertimeonline.com'),
        -- v3.9 BULL: no host line (a Bullhorn portal is read by its path, below)
        (47, 'linkedin', 'linkedin.com')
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
  WHERE apply_platform = 'site' AND tailorit_url_platform(apply_url) = 'bullhorn';

UPDATE job_search s SET apply_platform = j.apply_platform
  FROM jobs j
  WHERE j.id = s.job_id AND s.apply_platform = 'site' AND j.apply_platform = 'bullhorn';
