-- v3.9 INT-2 (SP v39 FIXES-39 D1; FIX-W's open item, the coordinator's decision): the boards people's links found
-- before v3.9 wait for an admin, as v3.9 marks every new one (jobs/add/board-link.ts markFoundByLink).
--
-- Before v3.9 a board a person's link found (Add job, the extension, MCP, a person's import, the link queue) was kept as
-- a source made off with Add job's mark (config `addedBy` 'autofill'): Admin › Sources said "Disabled" until discovery
-- adopted it or an admin turned it on. v3.9 makes such a source "Waiting for an admin" at once (discovered_via set, Add
-- job's mark gone, still off). This marks the older ones the same way: found by a link in applications
-- (`application_link`: the way is not recorded for them; "Found by" says "A link in applications").
--
-- Only a source Add job made and nothing else touched: off, never turned on (enabled_at NULL), found no other way
-- (discovered_via NULL), with Add job's mark. Only of a kind that runs (job_source_kinds.runs): a Workday tenant's single
-- postings and the links-only platforms (SmartRecruiters, Taleo, Paycom, Dayforce, UKG, UKG Ready, Dover, ClearCompany,
-- Phenom, SuccessFactors, JobDiva) keep Add job's mark, as markFoundByLink leaves them (no admin can turn them on, so
-- they never wait for one). Never a career site: Add job's off career sites hold the pages people saved (jobs/add/page.ts,
-- recheck.ts and job analysis find them by the mark). A source an admin added, turned on or that was found another way
-- keeps what it has. Never turned on here.
--
-- Every statement may run again (it finds nothing left to change).

UPDATE job_sources
   SET discovered_via = 'application_link',
       config = config - 'addedBy',
       updated_at = now()
 WHERE NOT enabled
   AND enabled_at IS NULL
   AND discovered_via IS NULL
   AND config->>'addedBy' = 'autofill'
   AND kind <> 'career_site'
   AND kind IN (SELECT kind FROM job_source_kinds WHERE runs);
