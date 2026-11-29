-- v3.9.1 AUTO (SP v391 PLAN X-d): the extension's automatic job adds (POST /api/autofill/jobs/report,
-- apps/api/src/features/autofill/auto-add.ts) queue TailorIT's own read of a posting's link for nobody, in the link
-- queue, with their own origin: job_link_queue.origin gains `extension` (jobs/add/queue.ts LinkQueueOrigin). Its rows are
-- read as the free_tailor lake's are (addJobByLink with no person: the job lake only). Nothing else changes: no row is
-- added, removed or rewritten.
--
-- The statement may run again (the constraint is dropped and made again with the same list).

ALTER TABLE job_link_queue DROP CONSTRAINT IF EXISTS job_link_queue_origin_check;
ALTER TABLE job_link_queue ADD CONSTRAINT job_link_queue_origin_check
  CHECK (origin IN ('admin','import','sheets','ft_lake','legacy','recheck','extension'));
