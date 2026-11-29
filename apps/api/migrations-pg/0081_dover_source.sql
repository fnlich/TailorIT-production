-- v3.9.1 DOVER (SP v391 PLAN K-dover, K-common; the owner, 2026-11-27: Dover's job API, "Allow these 3 APIs only", then
-- "api job description fetch, api job list fetch first"): Dover becomes a source read through its job API.
--
-- 1. job_source_kinds: `dover` runs (its shared descriptor, packages/shared/src/sourcing/boards/dover.ts, says
--    `runs: true`; v38-board-registry.test.ts holds the row to it). Its label, access (structured_data) and precedence stay.
-- 2. The Dover sources made before (none was read: v3.9 never read Dover):
--    - their robots.txt verdict is `not_applicable` (0077's rule: Dover's runs and its jobs' reads ask its API alone,
--      the descriptor's readsApiOnly; its job pages are never read);
--    - their host is app.dover.com (every read of a Dover source goes to Dover's API host: its pace, its holds);
--    - their terms: a source whose terms are not set (no note, no page, unchecked or allowed with conditions) or still
--      say v3.9's never-read note records Dover's dated note (features/ingest/boards/dover.ts DOVER_TERMS_NOTE, the words
--      below), allowed with conditions, checked now. An admin's own note or decision stays.
-- 3. A Dover source Add job made before (off, never turned on, found no other way, Add job's mark) is found by a link
--    (`application_link`) and Waiting for an admin, Add job's mark gone, still off: 0076's statement, which left Dover's
--    as a links-only kind's (jobs/add/board-link.ts markFoundByLink marks every new one so since v3.9).
-- Nothing else changes: no source is turned on, added or removed; no config is rewritten (a source learns its company's
-- Dover id, config.clientId, from a job's read). The career sites 0073 and 0075 turned off on Dover's hosts stay off:
-- turning one on, a sources file and a run of an off one are refused on any running board kind's host
-- (features/ingest/career/platforms.ts careerSiteRefusalOfHost, v3.9.1 ROBOTS' R-h); their notes are left as they are.
-- The links stored on Dover's other hosts are cleaned by the daily pass (jobs/add/clean-link-pass.ts,
-- `v391:clean-links-dover`), not here.
--
-- Every statement may run again (each finds nothing left to change).

UPDATE job_source_kinds SET runs = true WHERE kind = 'dover' AND NOT runs;

UPDATE job_sources s
   SET terms_status = CASE WHEN (s.terms_note IS NULL AND s.terms_url IS NULL AND s.terms_status IN ('unchecked', 'allowed_with_conditions'))
                             OR strpos(COALESCE(s.terms_note, ''), '2026-11-27: the owner asked TailorIT to verify Dover job links') = 1
                           THEN 'allowed_with_conditions' ELSE s.terms_status END,
       terms_checked_at = CASE WHEN (s.terms_note IS NULL AND s.terms_url IS NULL AND s.terms_status IN ('unchecked', 'allowed_with_conditions'))
                                 OR strpos(COALESCE(s.terms_note, ''), '2026-11-27: the owner asked TailorIT to verify Dover job links') = 1
                               THEN now() ELSE s.terms_checked_at END,
       terms_note = CASE WHEN (s.terms_note IS NULL AND s.terms_url IS NULL AND s.terms_status IN ('unchecked', 'allowed_with_conditions'))
                           OR strpos(COALESCE(s.terms_note, ''), '2026-11-27: the owner asked TailorIT to verify Dover job links') = 1
                         THEN '2026-11-27: the owner asked TailorIT to read Dover and allowed its job API by name ("Allow these 3 APIs only"; then "api job description fetch, api job list fetch first"). Checked that day: app.dover.com/api/v1/inbound/application-portal-job/<job> (one job with its text, places, pay and application questions) and app.dover.com/api/v1/careers-page/<company id>/jobs (a company''s list, no text) are the keyless JSON Dover''s own job pages load; robots.txt disallows /api/, which TailorIT''s policy for job platforms'' APIs does not ask (v3.9.1); Dover''s job pages are never read. Conditions: GET only, one request at a time to Dover (its lane), with the bot user agent (BOT_USER_AGENT); a job its company''s list leaves out is never closed for it; the referrer''s name and any application answers are never read or stored.'
                         ELSE s.terms_note END,
       robots_status = 'not_applicable',
       robots_checked_at = CASE WHEN s.robots_status <> 'not_applicable' THEN now() ELSE s.robots_checked_at END,
       host = 'app.dover.com',
       updated_at = now()
 WHERE s.kind = 'dover'
   AND (s.robots_status <> 'not_applicable'
        OR s.host IS DISTINCT FROM 'app.dover.com'
        OR (s.terms_note IS NULL AND s.terms_url IS NULL AND s.terms_status IN ('unchecked', 'allowed_with_conditions'))
        OR strpos(COALESCE(s.terms_note, ''), '2026-11-27: the owner asked TailorIT to verify Dover job links') = 1);

UPDATE job_sources
   SET discovered_via = 'application_link',
       config = config - 'addedBy',
       updated_at = now()
 WHERE kind = 'dover'
   AND NOT enabled
   AND enabled_at IS NULL
   AND discovered_via IS NULL
   AND config->>'addedBy' = 'autofill';
