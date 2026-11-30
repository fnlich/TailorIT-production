import { z } from 'zod';

// v392 TWEB (SP v392 PLAN X-5; DECISIONS-ext E-6): whether the person's own AI use for today is used up, read by the
// extension's worker as its panel opens, so the panel can say so in red before any run asks for AI:
// GET /api/autofill/ai/usage (the extension's token, any scope) -> { usedUp, message }.
//
// It is the AI gate's own answer for the token's owner (apps/api/src/ai/gate.ts serverAiRefusal), asked without starting
// anything: `usedUp` is true exactly when an AI request of theirs would now be refused `ai_usage_exhausted`, and then
// `message` is that refusal's words (the constant MSG_AI_USAGE_EXHAUSTED, as TailorIT renders it: by default "Today's AI
// use is used up: get extra credit, or use your own AI via MCP."); otherwise `usedUp` is false and `message` null.
//
// It never tells the server's state: the gate asks the server's capacity before the person's budget, so while the server
// is held (or AI is off) the answer is `usedUp: false`, the same as when all is well, and only an AI request's own vague
// `ai_unavailable` says more (TailorIT's v20 FIX-A SEC-4). It carries no number: no budget, spend, percent, reset time or
// Retry-After. An older TailorIT answers 404: the extension then shows the line only after a refused AI request.
//
// This file sits outside packages/shared/src/autofill (whose files are hash-pinned): the extension copies it byte for
// byte with its record, packages/shared/contract/extension/v1/contract.json. It imports only zod. Autofill API 9 is
// unchanged (an additive route).

/** The longest message the answer carries (TailorIT's message constants' cap; the extension keeps as many). */
export const AUTOFILL_AI_USAGE_MESSAGE_MAX = 400;

/** GET /api/autofill/ai/usage's answer: used up, with TailorIT's words for it; or not, with none. */
export const AutofillAiUsageResponseSchema = z.discriminatedUnion('usedUp', [
  z.object({ usedUp: z.literal(true), message: z.string().min(1).max(AUTOFILL_AI_USAGE_MESSAGE_MAX) }),
  z.object({ usedUp: z.literal(false), message: z.null() }),
]);
export type AutofillAiUsageResponse = z.infer<typeof AutofillAiUsageResponseSchema>;

/** This file's schemas, by name (./report.ts gathers every file's into EXTENSION_CONTRACT_SCHEMAS). */
export const AI_USAGE_CONTRACT_SCHEMAS = {
  AutofillAiUsageResponse: AutofillAiUsageResponseSchema,
} as const;

/** This file's route (./report.ts gathers every file's into EXTENSION_ROUTES): the extension's token, any scope. */
export const AI_USAGE_ROUTES = [
  {
    method: 'GET',
    path: '/api/autofill/ai/usage',
    caller: 'token',
    scope: null,
    request: null,
    status: 200,
    response: 'AutofillAiUsageResponse',
  },
] as const;
