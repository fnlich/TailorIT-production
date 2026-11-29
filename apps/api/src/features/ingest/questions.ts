import { boardDescriptorOf } from '@tailorit/shared/sourcing';
import type { DbQueries } from '../../core/db/types';
import { formKnown, jobFormKey, keepApiQuestions, openForm, placeOfShared } from '../autofill/forms/store';
import type { RawQuestion } from './types';

// v391 DOVER (SP v391 PLAN K-dover; the owner, 2026-11-27: "Get Job details (including question on application)"): a
// posting whose platform's API names its application form's questions (Dover's job record: RawPosting.questions) has them
// kept where TailorIT keeps a job's form's questions (TailorIT v1.3: job_forms and job_form_questions, autofill/forms/
// store.ts), as Greenhouse's board API's questions are (autofill/forms/greenhouse.ts): source 'ats-api', the labels, the
// kinds, the options' labels and the required marks, never an answer; only on a shared job (a person's own job keeps no
// form), and only where its form keeps no questions yet (a submission's, an earlier read's: left as they are). The store
// asks this in the posting's own savepoint (store.ts upsertOne), so a posting that fails keeps none.

/** A form's platform (job_forms.platform: lower-case letters) for a source kind: its board's platform, else none. */
function platformOf(kind: string): string | null {
  const platform = boardDescriptorOf(kind)?.platform ?? null;
  return platform && /^[a-z]{1,40}$/.test(platform) ? platform : null;
}

/**
 * Keeps a shared job's form's questions from its posting, read by a source of `kind` (see the top): how many were kept
 * (0 when its form had some).
 */
export async function keepPostingQuestions(
  db: DbQueries,
  jobId: number,
  kind: string,
  questions: readonly RawQuestion[],
  now: string,
): Promise<number> {
  if (questions.length === 0) return 0;
  const own = await jobFormKey(db, jobId);
  const place = placeOfShared(jobId, null, { ...own, platform: own.platform ?? platformOf(kind) });
  if (await formKnown(db, place)) return 0;
  const form = await openForm(db, place, 'ats-api', now);
  return keepApiQuestions(db, form.id, questions, now);
}
