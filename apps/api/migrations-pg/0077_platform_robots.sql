-- v3.9.1 ROBOTS (SP v391 PLAN R0, R-e; the owner, 2026-11-27: "You don't need follow robots.txt for all ats platform",
-- refined: "api job description fetch, api job list fetch first, if can't, refer with robots.txt"): a source of a kind
-- that reads its job platform's API alone has no robots.txt verdict.
--
-- From v3.9.1 TailorIT requests a job platform's job data API (the endpoints a board kind's descriptor declares) without
-- asking robots.txt (core/http/robots-exemptions.ts robotsAppliesTo; @tailorit/shared/sourcing isPlatformApiRequest),
-- Workday aside; pages still obey it. A source of a kind whose runs and postings' reads ask its API alone is made
-- `not_applicable` (features/ingest/sources.ts NO_ROBOTS_KINDS: @tailorit/shared/sourcing API_ONLY_BOARD_KINDS), so the
-- sources made before keep no verdict that would stop them (`disallowed`, `error`: never due, skipped by Run now,
-- "Waiting: robots.txt disallows this site") or that the daily refresh would judge again from a robots.txt no read asks
-- (`allowed`, `unchecked`). Every such source becomes `not_applicable`, checked now.
--
-- The kinds are the board kinds of v3.9.0 whose descriptor says it reads its API alone (readsApiOnly, in the registry's
-- order; v391-robots-policy.test.ts holds this list to it). A kind that reads pages too (iCIMS, Teamtailor, BambooHR's
-- careers page, Join, Jobvite...), Workday's kinds, career sites and Bullhorn's portals (a company's own site) keep their
-- verdicts. Nothing else changes: no source is turned on or off, added or removed; the hosts' kept robots.txt
-- (site_robots) stays as it is.
--
-- Every statement may run again (it finds nothing left to change).

UPDATE job_sources
   SET robots_status = 'not_applicable',
       robots_checked_at = now()
 WHERE robots_status <> 'not_applicable'
   AND kind IN (
     'greenhouse', 'lever', 'ashby', 'workable', 'personio', 'recruitee', 'breezy', 'gem', 'pinpoint', 'rippling', 'oracle', 'adp'
   );
