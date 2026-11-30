import { Router } from 'express';
import { MINUTE_MS } from '@tailorit/shared';
import { cutAtWord } from '@tailorit/shared/autofill';
import { AUTOFILL_AI_USAGE_MESSAGE_MAX, type AutofillAiUsageResponse } from '@tailorit/shared/extension';
import { serverAiRefusal } from '../../ai/gate';
import { payerOf } from '../../core/accounts/payer';
import type { AppDeps } from '../../core/context';
import { asyncHandler } from '../../core/http/errors';
import { allow, perAccountLimit } from './auth';

// v392 TWEB (SP v392 PLAN X-5; DECISIONS-ext E-6): whether the person's own AI use for today is used up, so the
// extension's panel can say so (in red, TailorIT's words) as it opens, before a run meets the refusal. Mounted at
// /api/autofill:
//   GET /ai/usage  the extension's token alone, any scope → AutofillAiUsageResponse {usedUp, message}
//
// The AI gate's own answer for the token's owner (serverAiRefusal, the same call GET /session folds into ai.available),
// asked without starting anything: usedUp exactly when an AI request of theirs would now be refused ai_usage_exhausted,
// with that refusal's words (MSG_AI_USAGE_EXHAUSTED, cut to the contract's 400); else {usedUp: false, message: null}.
//
// v20 FIX-A (SEC-4) holds: that review kept the server's state (the capacity block, AI off) from being told apart from
// the person's own in an answer the extension reads. The gate asks the server's capacity before the person's budget, so
// while the server is held this answers usedUp: false, as when all is well; usedUp: true says only what any of the
// person's AI requests already answers (ai_usage_exhausted, which the gate gives only once the server's step passed),
// and nothing the session's ai.available does not fold in. No number goes out: no budget, spend, percent, reset time or
// Retry-After (the AI routes' refusal carries a reset; this answer does not).

/** Reads per account per minute: an anti-flood limit (the worker asks as the panel opens and comes back into view). */
export const AI_USAGE_READS_PER_MINUTE = 30;

/** The answer for a gate refusal (or none). */
export function aiUsageAnswer(refusal: { code: string; message: string } | null): AutofillAiUsageResponse {
  return refusal?.code === 'ai_usage_exhausted'
    ? { usedUp: true, message: cutAtWord(refusal.message.trim(), AUTOFILL_AI_USAGE_MESSAGE_MAX) }
    : { usedUp: false, message: null };
}

export function createAutofillAiUsageRouter(deps: AppDeps): Router {
  const router = Router();
  const limit = perAccountLimit('autofill-ai-usage', AI_USAGE_READS_PER_MINUTE, MINUTE_MS);

  router.get(
    '/ai/usage',
    allow('token'),
    limit,
    asyncHandler(async (req, res) => {
      // The token's owner (a token never names a shared profile): their own budget and credit, as GET /session asks.
      res.json(aiUsageAnswer(await serverAiRefusal(deps, payerOf(req))));
    }),
  );

  return router;
}
