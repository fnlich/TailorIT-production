-- v3.9 FIX-P (SP v39 FIXES-39 D4, D5): two shown names, and the mark of a link whose board does not exist.
--
-- 1. D5: two board kinds' names say the words the owner used: `jazzhr` "ApplyToJob (JazzHR)" (its links are on
--    <company>.applytojob.com) and `ukgready` "UKG Ready (entertimeonline)" (its links are on secure<n>.entertimeonline.com;
--    a UKG Ready link on saashr.com is no link of this kind). The rows say their board descriptors' labels
--    (packages/shared/src/sourcing/boards/jazzhr.ts, ukgready.ts; pg-closed-lists.test.ts compares them).
-- 2. D4: job_verifications gains `no_board` (default false): the link's platform answered that its board does not exist
--    (Greenhouse has no such board, CareerPlug no such company, the site no Bullhorn portal settings), with the note's
--    reason `no_posting`. Admin › Review's Couldn't verify shows such a row as "No such board" (Reject, no Retry read). A
--    note written again says it again (or not) from its own read. Rows noted before say false (their reads did not tell).
-- 3. D3: Dover's job pages on app.dover.com and on a company's own careers host <sub>.dover.com (any one-label host but
--    www and staging) are Dover's (never read), as jobs.dover.com's are since 0073: a career site kept on one of those
--    hosts is turned off with 0073's dated note first (an admin's own note kept after it), as 0073 turned off
--    jobs.dover.com's (features/ingest/career/platforms.ts NEVER_READ_CAREER_SITE_NOTE_V39 says the same words).
--
-- Additive: a column with a constant default (no row is rewritten), two labels and the career sites above. Every
-- statement may run again (each finds nothing left to change).

UPDATE job_source_kinds SET label = 'ApplyToJob (JazzHR)' WHERE kind = 'jazzhr' AND label <> 'ApplyToJob (JazzHR)';
UPDATE job_source_kinds SET label = 'UKG Ready (entertimeonline)' WHERE kind = 'ukgready' AND label <> 'UKG Ready (entertimeonline)';

ALTER TABLE job_verifications ADD COLUMN IF NOT EXISTS no_board boolean NOT NULL DEFAULT false;

UPDATE job_sources
   SET enabled = false,
       updated_at = now(),
       terms_note = left(
         '2026-11-27: TailorIT doesn''t read this platform (its robots.txt asks robots not to read its job pages or data), so this career site was turned off and can''t be turned on.'
           || CASE WHEN COALESCE(terms_note, '') = '' THEN '' ELSE ' ' || terms_note END,
         1000)
 WHERE kind = 'career_site'
   AND lower(rtrim(COALESCE(NULLIF(host, ''), config->>'host', ''), '.')) ~ '^(?!(staging|www)[.])[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?[.]dover[.]com$'
   AND strpos(COALESCE(terms_note, ''), '2026-11-27: TailorIT doesn''t read this platform') = 0;
