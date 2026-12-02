import { defaultLetterDownloadStem } from '@tailorit/shared';
import type { AppDeps } from '../../core/context';
import { getResumeEvidence } from '../resumes/evidence';

// v394 PDFTITLE (the owner, 2026-12-02): a cover letter is downloaded as "First_Last_Cover_Letter" (the stem of its
// file, and the title printed inside the PDF or Word file), never as its own title, which a tailored letter makes
// "<Company> - <Job title>". The name is the one on the resume the letter is written with, else on the default (or the
// newest) resume (getResumeEvidence's choice; a resume with no name takes the account's); with no resume at all, the
// stem is "Cover_Letter".

/** The stem a letter's download is named and titled with. */
export async function letterFileStem(deps: Pick<AppDeps, 'db'>, userId: string, resumeId: string | null): Promise<string> {
  const evidence = (resumeId ? await getResumeEvidence(deps, userId, resumeId) : null) ?? (await getResumeEvidence(deps, userId));
  return defaultLetterDownloadStem(evidence?.profile.name);
}
