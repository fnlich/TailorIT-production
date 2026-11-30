-- v3.9.2 ROBOTS2 (SP v392 PLAN R-c, R-d, R-f; the owner, 2026-11-29: "And also you don't need to rely on robots.txt for
-- all ats platform", confirmed: "so you should not rely on robots.txt for ats platforms(job description fetch, job list
-- fetch, check if it is closed, ...)"): no request to a job platform's own host asks robots.txt any more.
--
-- From v3.9.2 TailorIT reads a job platform's own hosts (a board kind's hosts, its lane's hosts, its API endpoints'
-- hosts; @tailorit/shared/sourcing isPlatformHost, asked in one place: core/http/robots-exemptions.ts robotsAppliesTo)
-- without robots.txt, Workday included, for every purpose (runs, a posting's read, the closed checks, Add job and the
-- link queue, imports, discovery, the extension's reports). A company's own site, a career site on a company's domain,
-- Bullhorn's portals, Common Crawl, refdata, logos and the feeds still ask it. So what robots.txt left stored on the
-- platforms goes:
--
-- 1. Every source of a board kind on a job platform's own hosts (the 43 kinds below: every board kind but career_site
--    and bullhorn, whose sources live on a company's own site; in the registry's order; features/ingest/sources.ts
--    NO_ROBOTS_KINDS: @tailorit/shared/sourcing PLATFORM_BOARD_KINDS; v392-robots-migration.test.ts holds this list to
--    it) has the robots.txt verdict `not_applicable`, checked now. A turned-on source a verdict kept off (`disallowed`,
--    `error`, `unchecked`: never due) is due at its next_run_at; `enabled` is not touched.
-- 2. Content-Signal (`ai-input=no`) is a robots.txt line, so it no longer applies to those platforms: each of their
--    sources is AI input as its kind is (job_source_kinds.ai_input), and a job of theirs that every source now allows
--    and that no admin import holds (held while waiting: jobs/add/import-jobs.ts holdImported, given back on publish)
--    is AI input again. No job turns from AI input to not.
-- 3. A Crawl-delay pace stored on a job platform's host (crawl_hosts.min_interval_ms written from its robots.txt, which
--    is never read again) is zeroed: the client's floor (INGEST_HOST_MIN_INTERVAL_MS) and each lane's own constants pace
--    it. The hosts are the registry's (PLATFORM_HOST_PATTERN as v3.9.2 has it; the test holds the literal to it). A
--    company's host keeps its Crawl-delay.
-- 4. ClearCompany stays never read, now because its pages hold no job data TailorIT can read (its descriptor's
--    `neverRead: 'no_posting'`): its links' stored can't-read notes, import rows and queue results with the reason
--    `robots` take `no_posting` (the badge "ClearCompany · Unsupported site"). The host pattern is its descriptor's
--    (CLEARCOMPANY_BOARD.hosts; the test holds it). No constraint changes: `no_posting` is a reason already.
--
-- The other platforms' "Blocks robots" notes are re-opened by the daily pass (jobs/add/robots-pass.ts, the mark
-- `v391:robots-verifications`, widened to every read kind with hosts), not here. Links still queued need nothing: they
-- are read without robots.txt when due. Nothing else changes: no source is turned on or off, added or removed; the kept
-- robots.txt files (site_robots) stay as a cache no platform's read asks.
--
-- Every statement may run again (each finds nothing left to change).

UPDATE job_sources
   SET robots_status = 'not_applicable',
       robots_checked_at = now()
 WHERE robots_status <> 'not_applicable'
   AND kind IN (
     'greenhouse', 'lever', 'ashby', 'workable', 'workday', 'workday_site', 'personio', 'recruitee', 'breezy',
     'bamboohr', 'icims', 'gem', 'pinpoint', 'rippling', 'teamtailor', 'oracle', 'adp', 'zoho_recruit', 'join',
     'recruiterflow', 'dayforce', 'smartrecruiters', 'jobvite', 'taleo', 'avature', 'paylocity', 'paycom', 'ukg',
     'successfactors', 'phenom', 'jobdiva', 'workable_jobs', 'careerplug', 'jazzhr', 'dover', 'clearcompany',
     'ukgready', 'hibob', 'eightfold', 'taleobe', 'jibe', 'isolvedhire', 'hireology'
   );

UPDATE job_sources s
   SET ai_input = k.ai_input
  FROM job_source_kinds k
 WHERE k.kind = s.kind
   AND s.ai_input IS DISTINCT FROM k.ai_input
   AND s.kind IN (
     'greenhouse', 'lever', 'ashby', 'workable', 'workday', 'workday_site', 'personio', 'recruitee', 'breezy',
     'bamboohr', 'icims', 'gem', 'pinpoint', 'rippling', 'teamtailor', 'oracle', 'adp', 'zoho_recruit', 'join',
     'recruiterflow', 'dayforce', 'smartrecruiters', 'jobvite', 'taleo', 'avature', 'paylocity', 'paycom', 'ukg',
     'successfactors', 'phenom', 'jobdiva', 'workable_jobs', 'careerplug', 'jazzhr', 'dover', 'clearcompany',
     'ukgready', 'hibob', 'eightfold', 'taleobe', 'jibe', 'isolvedhire', 'hireology'
   );

UPDATE jobs j
   SET ai_input = true
 WHERE NOT j.ai_input
   AND EXISTS (SELECT 1 FROM job_source_links l JOIN job_sources s ON s.id = l.source_id
                WHERE l.job_id = j.id
                  AND s.kind IN (
                    'greenhouse', 'lever', 'ashby', 'workable', 'workday', 'workday_site', 'personio', 'recruitee',
                    'breezy', 'bamboohr', 'icims', 'gem', 'pinpoint', 'rippling', 'teamtailor', 'oracle', 'adp',
                    'zoho_recruit', 'join', 'recruiterflow', 'dayforce', 'smartrecruiters', 'jobvite', 'taleo',
                    'avature', 'paylocity', 'paycom', 'ukg', 'successfactors', 'phenom', 'jobdiva', 'workable_jobs',
                    'careerplug', 'jazzhr', 'dover', 'clearcompany', 'ukgready', 'hibob', 'eightfold', 'taleobe',
                    'jibe', 'isolvedhire', 'hireology'
                  ))
   AND NOT EXISTS (SELECT 1 FROM job_source_links l JOIN job_sources s ON s.id = l.source_id WHERE l.job_id = j.id AND NOT s.ai_input)
   AND NOT (j.held_since IS NOT NULL
            AND EXISTS (SELECT 1 FROM job_verifications v WHERE v.job_id = j.id AND v.origin = 'import' AND v.user_id IS NULL));

UPDATE crawl_hosts h
   SET min_interval_ms = 0
 WHERE h.min_interval_ms > 0
   AND EXISTS (SELECT 1 FROM site_robots r WHERE r.host = h.host AND COALESCE(r.crawl_delay_s, 0) > 0)
   AND h.host ~ (
       '(?:^(?:job-)?boards(?:\.eu)?\.greenhouse\.io$)|(?:^boards-api\.greenhouse\.io$)'
       || '|(?:^jobs(?:\.eu)?\.lever\.co$)|(?:^api(?:\.eu)?\.lever\.co$)|(?:^jobs\.ashbyhq\.com$)'
       || '|(?:^api\.ashbyhq\.com$)|(?:^(?!jobs\.workable\.com$)(?:.+\.)?workable\.com$)|(?:^apply\.workable\.com$)'
       || '|(?:(?:^|\.)(?:myworkdayjobs|myworkdaysite)\.com$)'
       || '|(?:(?:^|\.)(?:myworkdayjobs|myworkdaysite|myworkday)\.com$)'
       || '|(?:^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.jobs\.personio\.(?:de|com)$)'
       || '|(?:^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.recruitee\.com$)'
       || '|(?:^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.breezy\.hr$)'
       || '|(?:^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.bamboohr\.com$)'
       || '|(?:^(?!(?:www|api|login)\.)(?!internal-)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.icims\.com$)'
       || '|(?:^jobs\.gem\.com$)|(?:^(?:api|jobs)\.gem\.com$)|(?:^api\.gem\.com$)'
       || '|(?:^(?!(?:www|app|api|apply|help|support|docs|blog|status|login|developers|static|cdn)\.)[a-z0-9](?:[a-z0-9-]'
       || '{0,61}[a-z0-9])?\.pinpointhq\.com$)|(?:^ats\.rippling\.com$)|(?:^(?:ats|api)\.rippling\.com$)'
       || '|(?:^api\.rippling\.com$)'
       || '|(?:^(?!(?:www|app|api|support|status|cdn|static|help|blog|docs|developer|developers|partner|partners|assets|i'
       || 'mages|login|mail|marketplace|go|info)\.)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.teamtailor\.com$)'
       || '|(?:^[a-z0-9-]+\.fa(?:(?:\.[a-z0-9-]+)?\.oraclecloud|\.ocs\.oraclegovcloud)\.com$)'
       || '|(?:^workforcenow\.adp\.com$)'
       || '|(?:^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.zohorecruit\.(?:com|eu|in|com\.au)$)|(?:^(?:www\.)?join\.com$)'
       || '|(?:^(?:www\.)?recruiterflow\.com$)|(?:^jobs\.dayforcehcm\.com$)'
       || '|(?:^(?:jobs|www|[a-z0-9]+-services)\.dayforcehcm\.com$)|(?:^www\.dayforcehcm\.com$)'
       || '|(?:^[a-z0-9]+-services\.dayforcehcm\.com$)|(?:^jobs\.smartrecruiters\.com$)'
       || '|(?:^(?:jobs|api)\.smartrecruiters\.com$)|(?:^api\.smartrecruiters\.com$)|(?:^jobs\.jobvite\.com$)'
       || '|(?:^(?!(?:www|tbe)\.)[a-z0-9-]+\.taleo\.net$)|(?:^(?!www\.)[a-z0-9-]+\.avature\.net$)'
       || '|(?:^recruiting\.paylocity\.com$)|(?:^www\.paycomonline\.net$)'
       || '|(?:^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.rec\.pro\.ukg\.net|recruiting2?\.ultipro\.com|recruiting\.ultipr'
       || 'o\.ca)$)|(?:^(?!www\.)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:successfactors\.(?:com|eu)|sapsf\.com)$)'
       || '|(?:^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.phenompro\.com$)|(?:^www\d{0,2}\.jobdiva\.com$)'
       || '|(?:^jobs\.workable\.com$)|(?:^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.careerplug\.com$)'
       || '|(?:^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.applytojob\.com$)'
       || '|(?:^(?!(?:staging|www)\.)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.dover\.com$)|(?:^app\.dover\.com$)'
       || '|(?:^(?!cc-)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.clearcompany\.com$)'
       || '|(?:^secure\d{0,2}\.(?:entertimeonline|saashr)\.com$)|(?:^public-rest\d{1,3}\.bullhornstaffing\.com$)'
       || '|(?:^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.careers\.hibob\.com$)'
       || '|(?:^(?!(?:app|www)\.)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.eightfold\.ai$)'
       || '|(?:^(?!static)[a-z]{2,8}\.tbe\.taleo\.net$)|(?:^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.jibeapply\.com$)'
       || '|(?:^(?!(?:www|feeds)\.)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:isolvedhire|applicantpro)\.com$)'
       || '|(?:^careers\.hireology\.com$)'
   );

UPDATE job_verifications
   SET reason = 'no_posting'
 WHERE reason = 'robots'
   AND host ~ '^(?!cc-)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.clearcompany\.com$';

UPDATE job_import_rows
   SET reason = 'no_posting'
 WHERE reason = 'robots'
   AND lower(substring(url from '^https?://([^/:?#]+)')) ~ '^(?!cc-)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.clearcompany\.com$';

UPDATE job_link_queue
   SET reason = 'no_posting'
 WHERE reason = 'robots'
   AND host ~ '^(?!cc-)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.clearcompany\.com$';
