-- v3.9.1 DAYFORCE (SP v391 PLAN K-dayforce, K3, K5, K14; the owner's rules of 2026-11-27): a Dayforce job site is a
-- source that runs.
--
-- 1. K5: the kind's row says "Dayforce" (it was "Dayforce (one posting)") and runs (its descriptor's row:
--    packages/shared/src/sourcing/boards/dayforce.ts; pg-closed-lists and the conformance test compare them).
-- 2. K3: a source names its job site in one value, config `site` = "{company}/{site}" (the client's namespace and the
--    site's code, as written). A source a link made before v3.9.1 named its client alone ({ tenant: "<namespace>" }):
--    when its jobs' own links (jobs.apply_url, each its link's posting) name one site of that client, it becomes that
--    site's source (`tenant` gone, `site` as the links write it). One whose links name several sites, or none, stays as
--    it is: its run is refused in words ("add the site", adapters/dayforce.ts) and it keeps its links (re-checks read each
--    job's own link).
-- 3. A source Add job made and nothing else touched (off, never turned on, found no other way, Add job's mark) is found by
--    a link and waits for an admin, as 0076 did for the kinds that ran before (Dayforce did not: 0076 left its keepers).
-- 4. Its dated terms note: the sources whose note is v3.8's (the one Add job wrote) get v3.9.1's (features/ingest/boards/
--    dayforce.ts DAYFORCE_TERMS_NOTE, the same words); an admin's own note stays.
--
-- No source is turned on or off, added or removed; no job or link changes; robots.txt verdicts stay (a Dayforce source
-- keeps `not_applicable`: its feed is the platform's API and each job page's read asks robots.txt itself).
-- Every statement may run again (it finds nothing left to change).

UPDATE job_source_kinds SET label = 'Dayforce', runs = true WHERE kind = 'dayforce' AND (label <> 'Dayforce' OR NOT runs);

WITH linked AS (
  SELECT s.id, m[1] AS company, m[2] AS site, l.last_seen_at AS seen, l.source_job_id
    FROM job_sources s
    JOIN job_source_links l ON l.source_id = s.id
    JOIN jobs j ON j.id = l.job_id
    CROSS JOIN LATERAL regexp_match(
      j.apply_url,
      '^https?://jobs[.]dayforcehcm[.]com/(?:[A-Za-z]{2,3}-[A-Za-z]{2}/)?([A-Za-z0-9_-]{1,64})/([A-Za-z0-9_-]{1,64})/jobs/([0-9]{1,15})(?:[/?#]|$)'
    ) AS m
   WHERE s.kind = 'dayforce'
     AND s.config->>'site' IS NULL
     AND s.config->>'tenant' IS NOT NULL
     AND lower(m[1]) = lower(s.config->>'tenant')
     AND m[3] = l.source_job_id
),
one AS (
  -- The site as its most recently seen link writes it (one link's company and site together).
  SELECT id, (array_agg(company || '/' || site ORDER BY seen DESC, source_job_id))[1] AS site
    FROM linked
   GROUP BY id
  HAVING count(DISTINCT lower(company) || '/' || lower(site)) = 1
)
UPDATE job_sources s
   SET config = (s.config - 'tenant') || jsonb_build_object('site', one.site),
       updated_at = now()
  FROM one
 WHERE s.id = one.id;

UPDATE job_sources
   SET discovered_via = 'application_link',
       config = config - 'addedBy',
       updated_at = now()
 WHERE kind = 'dayforce'
   AND NOT enabled
   AND enabled_at IS NULL
   AND discovered_via IS NULL
   AND config->>'addedBy' = 'autofill';

UPDATE job_sources
   SET terms_note = '2026-11-27: the owner asked TailorIT to read Dayforce job sites, API first. Checked that day: a site''s job feed (www.dayforcehcm.com/api/<company>/V1/JobFeeds?internalJobBoardCode=<site>&includeActivePostingOnly=true) answers a redirect to the client''s regional server (<region>-services.dayforcehcm.com, same path and query), whose JSON lists the site''s open jobs with their text, pay and company; both hosts'' robots.txt disallow every robot, and the owner named this path, and that one redirect, as an exception. A job''s page on jobs.dayforcehcm.com (no robots.txt rules) gives its places. Conditions: one request at a time to all of Dayforce, with the bot user agent (BOT_USER_AGENT); one redirect at most, to a regional server only; a job page only for a new job (at most DAYFORCE_READS_PER_RUN a run), a job the feed does not list, or a re-check; a job closes only when its page is gone; no cookie is sent back; the client''s mailbox is never read or stored.',
       terms_checked_at = now()
 WHERE kind = 'dayforce'
   AND terms_note = '2026-11-25: the owner asked TailorIT to verify Dayforce job links. Checked that day: robots.txt has no rules (only content-signal notes); a posting''s page carries its data as Next.js page data (jobData); a portal''s job list needs a browser and is not read. Conditions: one request at a time to jobs.dayforcehcm.com, with the bot user agent (BOT_USER_AGENT); only the links people and imports add (and their re-checks) are read; the client''s mailbox is never read or stored.';
