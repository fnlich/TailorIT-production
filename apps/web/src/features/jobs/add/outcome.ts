import { JOB_VERIFY_REASON_MESSAGE, type AddJobResult, type JobVerifyReason } from '@tailorit/shared';
import type { FanoutAddJobResult } from '@tailorit/shared/sharing';
import { boardDescriptorOfHost, boardHostOf, boardUrlOf, neverReadReasonOfLink } from '@tailorit/shared/sourcing'; // v392 ROBOTS2 (R-f); v392 FIX-T (DT4): the platform's name
import type { MessageRenderer } from '@/lib/messages';
import { FANOUT_COPY, namesList } from '../../sharing/fanout/copy'; // v34 FANWEB
import { refusalText } from '../../sharing/fanout/results';
import type { FanoutProfile, LabelOf } from '../../sharing/fanout/targets';
import type { PublicMessageKey } from '@/lib/constants';

// v31 JOBSWEB: what the Add job dialog says after TailorIT tried to read a link (docs/design/v3.1/21-jobs-from-links.md
// §3): the four states of POST /api/jobs/add, each with its next step. The server renders the state's words (an
// admin's change included) in `message`; the reason's words ("This site's robots.txt...") come from the constants.

/** The link field's words, kept beside the dialog's other copy. */
export const ADD_JOB_COPY = {
  // v35 IMPORTWEB: one link, a file or a Google Sheet (was "Add a job by its link").
  title: 'Add jobs',
  // v32 JOBS2 (E5): one short sentence each.
  description: "Paste the posting's link; TailorIT reads the job from it.",
  linkLabel: 'Job posting link',
  linkPlaceholder: 'https://',
  linkHint: "The posting's own page, not a search results page.",
  linkRequired: 'Paste a link to the job posting.',
  add: 'Add job',
  adding: 'Reading the posting...',
  openJob: 'Open the job',
  addAnother: 'Add another',
  tryAnother: 'Try another link',
  close: 'Close',
  back: 'Back',
  saveForMe: 'Save for me only',
  detailsLead: 'Only you will see what you type here.',
  failed: "We couldn't add the job. Please try again.",
  // v35 IMPORTWEB (SPECS-W2 §3): the tabs, the details given up front, a file's or a sheet's import.
  tabs: 'Add from',
  oneLink: 'One link',
  file: 'File',
  sheet: 'Google Sheet',
  addDetails: 'Add details (optional)',
  detailsUpFront: "Used only if TailorIT can't read the link; then only you see them.",
  newImport: 'New import',
  done: 'Done',
  sheetsOff: "Google Sheet import isn't available on this server. Import the sheet as a file instead: in Google Sheets, File › Download › CSV.",
  // v38 FIX-APP (SP v38 FIXES-38 D1): a posting TailorIT read that names no company: the person types it.
  companyTitle: 'Add the company',
  companyLabel: 'Company',
  companyHint: "The employer's name, as its careers page shows it.",
  companyRequired: 'Type the company.',
  // v392 FIX-T (SP v392 FIXES-392 DT4; REVIEW392-ux L3): a platform TailorIT never reads for want of job data
  // (ClearCompany): its page IS the employer's posting, so one sentence with the one next step.
  unsupportedSite: (platform: string) => `TailorIT doesn't read ${platform} job pages. To keep this job, add it with its title and company.`,
} as const;

/**
 * v392 FIX-T (DT4): the name of the platform of a link TailorIT never reads for want of job data (its descriptor's
 * `neverRead` 'no_posting': ClearCompany); null for any other link.
 */
export function unsupportedPlatformOf(url: string | null | undefined): string | null {
  if (neverReadReasonOfLink(url) !== 'no_posting') return null;
  const parsed = url ? boardUrlOf(url) : null;
  return (parsed ? boardDescriptorOfHost(boardHostOf(parsed))?.label : null) ?? null;
}

/** v38 FIX-APP (REVIEW38-ux L7): what TailorIT read, under the outcome's title ("Robotics Engineer at Acme Robotics"). */
export function readJobLine(job: { title: string; company: { name: string } } | null | undefined): string | null {
  if (!job?.title) return null;
  return job.company.name ? `${job.title} at ${job.company.name}` : job.title;
}

/**
 * v35 IMPORTWEB: the limits under a person's import ("Up to 200 rows a file or sheet. You can import 80 more rows
 * today."), in MSG_JOB_IMPORT_ROWS_UP_TO's and MSG_JOB_IMPORT_ROWS_LEFT_TODAY's words.
 */
export function importLimitsText(maxRows: number, rowsLeftToday: number | null, t: MessageRenderer): string {
  const parts = [t('MSG_JOB_IMPORT_ROWS_UP_TO', { max: maxRows.toLocaleString('en-US') })];
  if (rowsLeftToday !== null) parts.push(t('MSG_JOB_IMPORT_ROWS_LEFT_TODAY', { rows: rowsLeftToday.toLocaleString('en-US') }));
  return parts.join(' ');
}

/**
 * v35 IMPORTWEB: on a shared profile, where the jobs go ("Saved to Ana Lopez's Job Tracker"); a profile named by its
 * owner's email ("Shared: ana@example.com") says so.
 */
export function savedToLine(profileLabel: string): string {
  if (profileLabel.startsWith('Shared: ')) return `Saved to the shared Job Tracker (${profileLabel.slice('Shared: '.length)})`;
  return `Saved to ${profileLabel}'s Job Tracker`;
}

export type AddOutcomeTone = 'success' | 'info' | 'warning' | 'error';

/** One outcome as the dialog draws it. */
export interface AddOutcomeView {
  tone: AddOutcomeTone;
  title: string;
  /** The server's words for the state. */
  body: string;
  /** Why TailorIT could not read the link, when that adds to `body` (a private job, details asked); else null. */
  why: string | null;
  /** The job to open ("Open the job"): published, waiting for an admin, or the person's own. */
  jobId: number | null;
  /**
   * The next step: open the job, type the details (title and company) for a job of one's own, or try another link; v37
   * FIX-REV (REVIEW361-ux L10): `later`, nothing wrong with the link (the site asked TailorIT to slow down): Close.
   * v38 FIX-APP (D1): `company`, TailorIT read the posting and it names no company: type it, and the job is added.
   */
  next: 'open' | 'details' | 'retry' | 'later' | 'company';
}

/** A reason's words (each reason's message is a public constant). */
export function reasonText(reason: JobVerifyReason | null, t: MessageRenderer): string | null {
  return reason ? t(JOB_VERIFY_REASON_MESSAGE[reason] as PublicMessageKey) : null;
}

/** The dialog's view of an add's answer. */
export function addOutcomeView(result: AddJobResult, t: MessageRenderer): AddOutcomeView {
  // v38 FIX-APP (SP v38 FIXES-38 D1): read, but the posting names no company (the server's words say so).
  if (result.needsCompany) return { tone: 'info', title: ADD_JOB_COPY.companyTitle, body: result.message, why: null, jobId: null, next: 'company' };
  switch (result.state) {
    case 'published':
      return { tone: 'success', title: 'Added to Jobs', body: result.message, why: null, jobId: result.jobId, next: 'open' };
    case 'waiting_admin':
      return {
        tone: 'info',
        title: t('MSG_JOB_HELD_TITLE'),
        body: result.message,
        why: null,
        jobId: result.jobId,
        next: 'open',
      };
    case 'private_unverified': {
      // v392 ROBOTS2 (SP v392 PLAN R-f): a link of a platform TailorIT never reads for want of job data (ClearCompany's
      // `no_posting`) is worded as a site TailorIT never reads ("couldn't find a job on this page" is not what happened).
      // v392 FIX-T (SP v392 FIXES-392 DT4; REVIEW392-ux L3): in one sentence naming the platform, with no second line
      // (never "add the job from the employer's own posting": its page is the employer's own posting).
      const platform = result.reason === 'no_posting' ? unsupportedPlatformOf(result.url) : null;
      if (platform) {
        if (result.needsDetails || result.jobId === null) {
          return { tone: 'warning', title: "TailorIT couldn't read this link", body: ADD_JOB_COPY.unsupportedSite(platform), why: null, jobId: null, next: 'details' };
        }
        return { tone: 'warning', title: t('LABEL_JOB_FROM_BROWSER'), body: result.message, why: null, jobId: result.jobId, next: 'open' };
      }
      const why = reasonText(result.reason, t);
      // The reason's words already said when they are the whole message (a server that answered with them).
      const extra = why && why !== result.message ? why : null;
      if (result.needsDetails || result.jobId === null) {
        return { tone: 'warning', title: "TailorIT couldn't read this link", body: result.message, why: extra, jobId: null, next: 'details' };
      }
      return { tone: 'warning', title: t('LABEL_JOB_FROM_BROWSER'), body: result.message, why: extra, jobId: result.jobId, next: 'open' };
    }
    case 'refused':
      // v37 INT-A: refused for now while the site (every Workday site) asked TailorIT to slow down (CLOSED's C3, the
      // only `refused` with `unavailable`): its message says when to try again. v37 FIX-REV (REVIEW361-ux L10): nothing
      // is wrong with the link: a warning, and Close (not "Try another link").
      if (result.reason === 'unavailable') {
        return { tone: 'warning', title: 'Try again later', body: result.message, why: null, jobId: null, next: 'later' };
      }
      return {
        tone: 'error',
        title: result.reason === 'closed' ? 'This posting has closed' : "This link can't be added",
        body: result.message,
        why: null,
        jobId: null,
        next: 'retry',
      };
  }
}

/**
 * What the person pasted, as a link the server reads: trimmed, and `https://` before an address typed without its
 * scheme ("boards.greenhouse.io/acme/jobs/1"). Anything else is sent as it is (the server says what it cannot add).
 */
export function linkInput(text: string): string {
  const value = text.trim();
  if (!value) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return value;
  return /^[\w-]+(\.[\w-]+)+(?:[/:?#]|$)/.test(value) ? `https://${value}` : value;
}

/**
 * v34 FANWEB fix (sharing L7): the outcome when the tab's own profile refused the add (the other profiles' line follows
 * under it): its reason, and try again from another profile or later.
 */
export function refusedHereView(why: string): AddOutcomeView {
  return { tone: 'error', title: FANOUT_COPY.addRefusedTitle, body: why, why: null, jobId: null, next: 'retry' };
}

/**
 * v34 FANWEB: what "Also save to" did on the other profiles, one line under the outcome ("Also on Ana. Not on Ben:
 * Needs Job Tracker › Change."); null without other profiles. A profile where the link added nothing (closed, or a
 * link TailorIT cannot read before its details are typed) says the server's words for it.
 */
export function alsoSavedLine(others: readonly FanoutAddJobResult[], profiles: readonly FanoutProfile[], label: LabelOf): string | null {
  if (others.length === 0) return null;
  const nameOf = (choice: string, answered: string) => profiles.find((profile) => profile.choice === choice)?.label ?? answered;
  const added = others.filter((entry) => entry.ok && entry.jobId !== null).map((entry) => nameOf(entry.profile, entry.name));
  const not = others
    .filter((entry) => !entry.ok || entry.jobId === null)
    .map((entry) => `${nameOf(entry.profile, entry.name)}: ${(entry.ok ? entry.message : refusalText(profiles, entry, label)).replace(/\.$/, '')}`);
  return [added.length > 0 ? FANOUT_COPY.alsoSaved(namesList(added)) : null, not.length > 0 ? FANOUT_COPY.alsoNot(not.join('; ')) : null]
    .filter(Boolean)
    .join(' ');
}
