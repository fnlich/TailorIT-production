-- v3.9.1 MORE-B (SP v391 PLAN M-e, M-g "MORE-B"; SP v391 EVIDENCE-3.md §5, §6, §8): three more job platforms the owner
-- asked for on 2026-11-27 ("if needed, add more ats platforms") become board kinds (each one board-kind descriptor:
-- @tailorit/shared/sourcing boards/<kind>.ts and the API's features/ingest/boards/<kind>.ts; v38-board-registry.test.ts
-- compares each row with its descriptor's).
--
-- 1. job_source_kinds gains, each the platform's own posting data, read one request at a time on its lane:
--      jibe         Jibe                          a company's job list API (<company>.jibeapply.com/api/jobs: each job's
--                                                 full text): public_api, runs
--      isolvedhire  isolved Hire (ApplicantPro)   a site's job list API (/core/jobs/<n>, named by its board page) and each
--                                                 posting's page (JSON-LD): structured_data, runs
--      hireology    Hireology                     a company's careers page (careers.hireology.com/<company>: its job cards)
--                                                 and each posting's page (JSON-LD): structured_data, runs
-- 2. platforms gains `jibe`, `isolvedhire` and `hireology` (their board aliases '<platform>:<board>').
-- 3. A job whose apply link is on jibeapply.com, isolvedhire.com, applicantpro.com or hireology.com reads as `jibe`,
--    `isolvedhire` or `hireology` in jobs.apply_platform, no longer as 'site' (features/mcp/platform.ts PLATFORM_HOSTS
--    says the same in code; pg-baseline.test.ts and v391-moreb-runs.test.ts keep the two equal). v3.9.1 INT: this is the
--    final cumulative function, 0083's lines then this file's: v3.9.0's (0074's, cumulative: 0021's, then each v3.8 and
--    v3.9 file's, the Bullhorn portal's path after every host), 0082's (sapsf.com, saashr.com), 0083's (tbe.taleo.net
--    before taleo.net, eightfold.ai), this file's four; ranks contiguous; linkedin.com last. The jobs already stored on
--    any host a v3.9.1 file gave a platform (sapsf.com and saashr.com, eightfold.ai, this file's four) and still read as
--    'site' are written again to themselves (a stored generated column is computed when its row is written), and
--    job_search's copy of the platform follows.
-- No source changes kind or state and no job, link or key is added or removed. A career site an admin added before on one
-- of these hosts stays as it is (as 0065-0067 left theirs); a new one there is refused (career/platforms.ts
-- careerSiteRefusalOfHost: a host of a board kind whose sources run).
--
-- Every statement may run again (each finds nothing left to change).

INSERT INTO job_source_kinds(kind, label, access, runs, precedence, attribution, raw_keep_days) VALUES
  ('jibe', 'Jibe', 'public_api', true, 4, NULL, 30),
  ('isolvedhire', 'isolved Hire (ApplicantPro)', 'structured_data', true, 4, NULL, 30),
  ('hireology', 'Hireology', 'structured_data', true, 4, NULL, 30)
  ON CONFLICT (kind) DO NOTHING;

INSERT INTO platforms(key, label, auto_apply) VALUES
  ('jibe', 'Jibe', 'tab'),
  ('isolvedhire', 'isolved Hire', 'tab'),
  ('hireology', 'Hireology', 'tab')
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
        -- v3.9.1 MORE-B (0084): Jibe, isolved Hire (and ApplicantPro's older host), Hireology
        (51, 'jibe', 'jibeapply.com'), (52, 'isolvedhire', 'isolvedhire.com'), (53, 'isolvedhire', 'applicantpro.com'),
        (54, 'hireology', 'hireology.com'),
        (55, 'linkedin', 'linkedin.com')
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

-- v3.9.1 INT: the re-stamp after the last v3.9.1 function: every platform a v3.9.1 file gave hosts.
UPDATE jobs SET apply_url = apply_url
  WHERE apply_platform = 'site'
    AND tailorit_url_platform(apply_url) IN ('successfactors', 'ukgready', 'eightfold', 'jibe', 'isolvedhire', 'hireology');

UPDATE job_search s SET apply_platform = j.apply_platform
  FROM jobs j
  WHERE j.id = s.job_id AND s.apply_platform = 'site'
    AND j.apply_platform IN ('successfactors', 'ukgready', 'eightfold', 'jibe', 'isolvedhire', 'hireology');
