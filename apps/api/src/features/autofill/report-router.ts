import { Router } from 'express';
import { AutofillJobReportRequestSchema, type AutofillJobReportResponse } from '@tailorit/shared/extension';
import { MINUTE_MS } from '@tailorit/shared';
import { userOf } from '../../core/auth/guards';
import type { AppDeps } from '../../core/context';
import { asyncHandler } from '../../core/http/errors';
import { parseInput } from '../../core/http/validate';
import { allow, perAccountLimit } from './auth';
import { reportJob, type JobReportOutcome } from './auto-add';

// v391 AUTO (SP v391 PLAN X-a): the extension's automatic job adds, mounted at /api/autofill:
//   POST /jobs/report  the extension's token alone (jobs:add) AutofillJobReportRequest {url} → AutofillJobReportResponse
//                      {queued}: 202 when TailorIT will read the posting (queued now, or waiting already), else 200
//                      (a link it cannot read, a job it has, the day's cap, the admin's switch: never an error).
// auto-add.ts decides and queues; nothing is read inside the request. An anti-flood limit (JOB_REPORTS_PER_MINUTE) beside
// the silent daily cap (EXT_AUTO_ADD_PER_ACCOUNT_PER_DAY). A POST, so the address stays out of the path and the query.
// The debug line names what the report came to and nothing else: never the account (whose reports would then name the
// postings its person opened), the address, the platform or the job.

/** Reports per account per minute: an anti-flood limit (the extension sends at most a few a minute). */
export const JOB_REPORTS_PER_MINUTE = 30;

const OUTCOME_WORDS: Record<JobReportOutcome, string> = {
  queued: 'queued for its read',
  waiting: 'waiting for its read already',
  known: 'in TailorIT already',
  unsupported: 'not a posting TailorIT reads',
  not_set_up: 'not read here (BOT_USER_AGENT is not set)',
  over_cap: "over the account's day",
  off: 'automatic adds are off',
};

export function createAutofillReportRouter(deps: AppDeps): Router {
  const router = Router();
  const limit = perAccountLimit('autofill-job-report', JOB_REPORTS_PER_MINUTE, MINUTE_MS);

  router.post(
    '/jobs/report',
    allow('token', 'jobs:add'),
    limit,
    asyncHandler(async (req, res) => {
      const userId = userOf(req).id;
      const request = parseInput(AutofillJobReportRequestSchema, req.body ?? {}, 'request');
      const { queued, outcome } = await reportJob(deps, userId, request.url);
      deps.log.debug(`[autofill] job report: ${OUTCOME_WORDS[outcome]}`);
      const body: AutofillJobReportResponse = { queued };
      res.status(queued ? 202 : 200).json(body);
    }),
  );

  return router;
}
