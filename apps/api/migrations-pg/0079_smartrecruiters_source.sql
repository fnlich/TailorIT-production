-- v3.9.1 SR (SP v391 PLAN K-sr, R0; the owner, 2026-11-27: SmartRecruiters' clean link
-- https://jobs.smartrecruiters.com/{company}/{postingId}, "store the platform and company into source", "fetch job
-- description: https://api.smartrecruiters.com/v1/companies/{company}/postings/{postingId}", "fetch the other jobs:
-- .../postings?limit=100&offset=N"; robots: "Allow these 3 APIs only"): SmartRecruiters becomes a source kind that runs,
-- read through its Posting API alone (@tailorit/shared/sourcing boards/smartrecruiters.ts: `row.runs`, `readsApiOnly`;
-- the API's features/ingest/boards/smartrecruiters.ts and adapters/smartrecruiters.ts).
--
-- 1. job_source_kinds: `smartrecruiters` runs (its access stays structured_data, its label SmartRecruiters).
-- 2. Its sources have no robots.txt verdict (`not_applicable`, as 0077 wrote for the kinds that read their API alone):
--    their runs ask robots.txt nothing.
-- 3. Their host is the Posting API's (api.smartrecruiters.com: the host a source's reads go to), where it was the job
--    pages' host (v3.8 read a posting's page there).
-- 4. Their terms note: v3.8's dated note (links only, "api.smartrecruiters.com ... is never read") becomes v3.9.1's
--    (features/ingest/boards/smartrecruiters.ts SMARTRECRUITERS_TERMS_NOTE, word for word: the owner's exception for
--    the Posting API, the conditions). Only a source that still holds v3.8's note word for word, with the terms "allowed
--    with conditions": an admin's own note or terms stand.
-- 5. Its sources Add job made before v3.9.1 (off, never turned on, found no other way, Add job's mark) are found by a
--    link and Waiting for an admin, Add job's mark gone, still off: 0076's statement for this kind, which no admin could
--    turn on before (jobs/add/board-link.ts markFoundByLink does the same for a new one).
-- Nothing else changes: no source is turned on or off, added or removed; jobs, links and keys stay as they are (the daily
-- pass `job-links.links-board-clean` re-keys the stored links to the clean form once, under its own mark
-- `v391:clean-links-smartrecruiters`: jobs/add/clean-link-pass.ts).
--
-- Every statement may run again (it finds nothing left to change).

UPDATE job_source_kinds SET runs = true WHERE kind = 'smartrecruiters' AND NOT runs;

UPDATE job_sources
   SET robots_status = 'not_applicable',
       robots_checked_at = now()
 WHERE kind = 'smartrecruiters'
   AND robots_status <> 'not_applicable';

UPDATE job_sources
   SET host = 'api.smartrecruiters.com'
 WHERE kind = 'smartrecruiters'
   AND host = 'jobs.smartrecruiters.com';

UPDATE job_sources
   SET terms_note = '2026-11-27: the owner asked TailorIT to read SmartRecruiters companies and job links through its Posting API. Checked that day: GET api.smartrecruiters.com/v1/companies/<company>/postings (a company''s list, 100 a page) and /postings/<id> (one job, its text and pay) answer keyless JSON. Its robots.txt disallows other bots; the owner made these two API paths a named exception ("Allow these 3 APIs only"; "api job description fetch, api job list fetch first"): they are read without robots.txt, and no job page on jobs.smartrecruiters.com is read. Conditions: GET only, one request at a time to SmartRecruiters (its lane), with the bot user agent (BOT_USER_AGENT), no cookies sent back; a run lists at most SMARTRECRUITERS_LIST_MAX jobs and reads at most SMARTRECRUITERS_READS_PER_RUN jobs; a 401, a 403 or a bot check stops the reads; a job''s creator is never read or stored.',
       terms_checked_at = now()
 WHERE kind = 'smartrecruiters'
   AND terms_status = 'allowed_with_conditions'
   AND terms_note = '2026-11-25: the owner asked TailorIT to verify SmartRecruiters job links. Checked that day: a posting''s own page (jobs.smartrecruiters.com/<Company>/<id>-<slug>) is public, server-rendered and carries schema.org JobPosting microdata; jobs.smartrecruiters.com has no robots.txt. api.smartrecruiters.com''s robots.txt disallows every path for other bots, so it is never read; one-click application pages answer a bot check (DataDome) and are never read. Conditions: one request at a time to SmartRecruiters, with the bot user agent (BOT_USER_AGENT); links only, no company list.';

UPDATE job_sources
   SET discovered_via = 'application_link',
       config = config - 'addedBy',
       updated_at = now()
 WHERE kind = 'smartrecruiters'
   AND NOT enabled
   AND enabled_at IS NULL
   AND discovered_via IS NULL
   AND config->>'addedBy' = 'autofill';
