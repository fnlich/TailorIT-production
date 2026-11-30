import { z } from 'zod';
import { AI_USAGE_CONTRACT_SCHEMAS, AI_USAGE_ROUTES } from './ai-usage'; // v392 TWEB

// v391 AUTO (SP v391 PLAN X-a, X-b, X-h): the extension's automatic job adds. When a page the person opens is a job
// posting TailorIT can read from its platform (./postings.ts names those addresses), the extension's worker sends its
// address alone: POST /api/autofill/jobs/report (the extension's token, scope jobs:add), answered { queued }.
//
// TailorIT only QUEUES its own read of the link (the link queue's origin `extension`, read later in the worker by the
// queue's normal reader): nothing is read inside the request, and the read keeps no note of who opened the page (no
// tracker entry, no adder, the queue row's `added_by` null). Its result is the job lake's alone, under today's rules
// (published unless an admin approves new jobs; a new board's source made off and waiting for an admin).
//
// Never an error for a link TailorIT cannot read, a job it has already, the day's cap or the admin's off switch: each
// is `queued: false` (200). `queued: true` (202): TailorIT will read the posting (now queued, or already waiting). An
// older TailorIT answers 404: the extension then stops sending for the session.
//
// This file and its folder sit outside packages/shared/src/autofill (whose files are hash-pinned): the extension copies
// them byte for byte with their record, packages/shared/contract/extension/v1/contract.json. They import only zod and
// their own files. Autofill API 9 is unchanged (an additive route).

/** The longest address a report carries (the lookup's own limit). */
export const AUTOFILL_JOB_REPORT_URL_MAX = 2048;

/** POST /api/autofill/jobs/report's body: the posting's address, as the extension names the page to TailorIT. */
export const AutofillJobReportRequestSchema = z.strictObject({
  url: z.string().min(1).max(AUTOFILL_JOB_REPORT_URL_MAX),
});
export type AutofillJobReportRequest = z.infer<typeof AutofillJobReportRequestSchema>;

/** Its answer: whether TailorIT will read the posting (queued now, or waiting already). */
export const AutofillJobReportResponseSchema = z.object({
  queued: z.boolean(),
});
export type AutofillJobReportResponse = z.infer<typeof AutofillJobReportResponseSchema>;

/** The schemas this folder's record describes (contract.json `schemas`), by name. */
export const EXTENSION_CONTRACT_SCHEMAS = {
  AutofillJobReportRequest: AutofillJobReportRequestSchema,
  AutofillJobReportResponse: AutofillJobReportResponseSchema,
  ...AI_USAGE_CONTRACT_SCHEMAS, // v392 TWEB: GET /api/autofill/ai/usage (./ai-usage.ts)
} as const;

/**
 * The routes this folder adds (contract.json `routes`): the extension's token alone; the report with scope jobs:add,
 * v392 TWEB: the AI usage with any scope (`scope: null`; ./ai-usage.ts).
 */
export const EXTENSION_ROUTES = [
  {
    method: 'POST',
    path: '/api/autofill/jobs/report',
    caller: 'token',
    scope: 'jobs:add',
    request: 'AutofillJobReportRequest',
    status: 200,
    accepted: 202,
    response: 'AutofillJobReportResponse',
  },
  ...AI_USAGE_ROUTES, // v392 TWEB
] as const;
