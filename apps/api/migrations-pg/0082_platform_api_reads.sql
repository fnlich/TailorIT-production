-- v3.9.1 NPLAT (SP v391 PLAN N-a, N-b as R0 overrides them, M-g; the owner, 2026-11-27: "You don't need follow
-- robots.txt for all ats platform", refined: "api job description fetch, api job list fetch first, if can't, refer with
-- robots.txt"): SAP SuccessFactors and UKG Ready, never read before (robots.txt), become sources read through their APIs.
--
-- 1. job_source_kinds: `successfactors` and `ukgready` run (their board descriptors' rows: packages/shared/src/sourcing/
--    boards/successfactors.ts, ukgready.ts; v38-board-registry.test.ts compares them). A SuccessFactors source reads its
--    company's XML job list (the job pages, robots-disallowed, never); a UKG Ready source its company's job list and each
--    job's details (the careers page's own JSON). `ukgready` is "UKG Ready" again: since v3.9.1 both its host families
--    are its (secure<n>.entertimeonline.com and secure<n>.saashr.com; 0075 had named it "UKG Ready (entertimeonline)").
-- 2. The sources of the two kinds made before (none was ever read, and v3.9.0 made none; any found is converted all the
--    same):
--    - their robots.txt verdict is `not_applicable` (as 0077's: they read their platform's API alone);
--    - their terms are the kind's decided terms with its dated note (features/ingest/boards/successfactors.ts
--      SUCCESSFACTORS_TERMS_NOTE, ukgready.ts UKGREADY_TERMS_NOTE: the same words) where they were the never-read note of
--      v3.8/v3.9 or unchecked with none; an admin's own terms are kept;
--    - a source that names its company alone (config `company`, no `site`) names its board "<host>/<company>" from the
--      host of one of its stored job links; with none it is left as it is (its run is refused in words).
--    None is turned on or off, added or removed.
-- 3. tailorit_url_platform reads sapsf.com (SuccessFactors' data centres' hosts) as `successfactors` and saashr.com as
--    `ukgready` (features/mcp/platform.ts PLATFORM_HOSTS says the same in code; pg-baseline.test.ts keeps them equal).
--    The function is cumulative: 0074's lines (0021's, each v3.8 package's, v3.9's dover.com and entertimeonline.com, the
--    Bullhorn portal's path), then this file's two; linkedin.com last. The jobs already stored on those hosts are written
--    again to themselves (a stored generated column is computed when its row is written), and job_search's copy follows.
-- Stored links keep their form and key here: the daily clean-link pass re-cleans the two kinds' links once, under marks of
-- their own (jobs/add/clean-link-pass.ts: `v391:clean-links-successfactors`, `v391:clean-links-ukgready`), and the robots
-- pass (`v391:robots-verifications`) re-opens their "Blocks robots" notes once and queues the people's own jobs for a read.
--
-- Every statement may run again (each finds nothing left to change).

UPDATE job_source_kinds SET runs = true WHERE kind IN ('successfactors', 'ukgready') AND NOT runs;
UPDATE job_source_kinds SET label = 'UKG Ready' WHERE kind = 'ukgready' AND label <> 'UKG Ready';

UPDATE job_sources s
   SET config = (s.config - 'company') || jsonb_build_object('site', h.host || '/' || (s.config->>'company')),
       host = h.host,
       updated_at = now()
  FROM (
    SELECT l.source_id, min(tailorit_url_host(j.apply_url)) AS host
      FROM job_source_links l JOIN jobs j ON j.id = l.job_id JOIN job_sources o ON o.id = l.source_id
     WHERE (o.kind = 'successfactors'
            AND tailorit_url_host(j.apply_url) ~ '^(?!www[.])[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?[.](successfactors[.](com|eu)|sapsf[.]com)$')
        OR (o.kind = 'ukgready' AND tailorit_url_host(j.apply_url) ~ '^secure[0-9]{0,2}[.](entertimeonline|saashr)[.]com$')
     GROUP BY l.source_id
  ) h
 WHERE s.id = h.source_id
   AND s.kind IN ('successfactors', 'ukgready')
   AND s.config->>'site' IS NULL
   AND COALESCE(s.config->>'company', '') ~ '^[A-Za-z0-9_-]{1,60}$';

UPDATE job_sources
   SET robots_status = 'not_applicable',
       robots_checked_at = now()
 WHERE robots_status <> 'not_applicable'
   AND kind IN ('successfactors', 'ukgready');

UPDATE job_sources
   SET terms_status = 'allowed_with_conditions',
       terms_checked_at = now(),
       terms_note = '2026-11-27: the owner decided TailorIT reads SAP SuccessFactors job lists (the robots policy of that day: a job platform''s API is read without robots.txt, its pages still obey it). Checked that day: a company''s XML job list (/career?company=<id>&career_ns=job_listing_summary&resultType=XML) answers with no key, with each posted job''s title, req id and text; robots.txt disallows every page, so the job pages are never read. Conditions: one request at a time to all of SuccessFactors (its lane), with the bot user agent (BOT_USER_AGENT); the list is read once a run, at most SUCCESSFACTORS_LIST_MAX jobs; no cookie is sent back; a job closes only when two whole lists no longer name it.'
 WHERE kind = 'successfactors'
   AND ((terms_status = 'unchecked' AND terms_note IS NULL)
        OR strpos(COALESCE(terms_note, ''), 'Conditions: TailorIT sends these sites no request;') > 0);

UPDATE job_sources
   SET terms_status = 'allowed_with_conditions',
       terms_checked_at = now(),
       terms_note = '2026-11-27: the owner decided TailorIT reads UKG Ready careers pages (the robots policy of that day: a job platform''s API is read without robots.txt, its pages still obey it). Checked that day: on secure<n>.entertimeonline.com and secure<n>.saashr.com, the careers page''s own JSON (a company''s job list, /ta/rest/ui/recruitment/companies/%7C<company>/job-requisitions, and one job''s details) answers with no key and no cookie; robots.txt disallows the pages, which are never read. Conditions: one request at a time to all of UKG Ready (its lane), with the bot user agent (BOT_USER_AGENT); at most UKGREADY_LIST_MAX listed jobs and UKGREADY_READS_PER_RUN jobs'' details a run; no cookie is sent or kept; a job''s contact is never read; the company''s name is the source''s own.'
 WHERE kind = 'ukgready'
   AND ((terms_status = 'unchecked' AND terms_note IS NULL)
        OR strpos(COALESCE(terms_note, ''), 'Conditions: TailorIT sends these hosts no request;') > 0);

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
        -- v3.9.1 NPLAT (this file)
        (47, 'successfactors', 'sapsf.com'), (48, 'ukgready', 'saashr.com'),
        (49, 'linkedin', 'linkedin.com')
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
  WHERE apply_platform = 'site' AND tailorit_url_platform(apply_url) IN ('successfactors', 'ukgready');

UPDATE job_search s SET apply_platform = j.apply_platform
  FROM jobs j
  WHERE j.id = s.job_id AND s.apply_platform = 'site' AND j.apply_platform IN ('successfactors', 'ukgready');
