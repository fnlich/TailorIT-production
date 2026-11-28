-- v3.9 WORK (SP v39 PLAN W1-W3): Workable's job search site (jobs.workable.com) becomes a board kind of its own,
-- `workable_jobs` (one board-kind descriptor: @tailorit/shared/sourcing boards/workable-jobs.ts and the API's
-- features/ingest/boards/workable-jobs.ts; v38-board-registry.test.ts compares the row with its descriptor's).
--
-- 1. job_source_kinds gains `workable_jobs` "Workable job search": a company's jobs on the job search, read from the
--    site's own pages (structured_data; precedence 3: an account's own posting on apply.workable.com, Workable's API,
--    comes first). Its board alias is Workable's platform (`workable:<company>`): no platforms row is added.
-- 2. Its lane's row (`workablejobs.lane`, the job search's one host) when a source on that host is on, in 0064's pattern
--    (none can be yet: the kind is new; enableSources adds it when an admin turns one on).
-- No source, job, link or key changes: a jobs.workable.com link stored before (Couldn't verify) is read again by Retry
-- read; a Workable source learns its account's uid on its next run (config.uid), never here.
--
-- Every statement may run again (each finds nothing left to change).

INSERT INTO job_source_kinds(kind, label, access, runs, precedence, attribution, raw_keep_days) VALUES
  ('workable_jobs', 'Workable job search', 'structured_data', true, 3, NULL, 30)
  ON CONFLICT (kind) DO NOTHING;

INSERT INTO crawl_hosts(host, min_interval_ms, next_slot_at, updated_at)
SELECT l.lane, 0, now(), now()
FROM (VALUES
  ('workablejobs.lane', '^jobs\.workable\.com$')
) AS l(lane, hosts)
WHERE EXISTS (SELECT 1 FROM job_sources s WHERE s.enabled AND COALESCE(s.host ~ l.hosts, false))
ON CONFLICT (host) DO NOTHING;
