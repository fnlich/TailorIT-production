'use client';

import type { JobVerification } from '@tailorit/shared';
import { clsx } from 'clsx';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ArrowsClockwiseIcon, EyeSlashIcon } from '@/components/ui/icons';
import { usePublicConstants } from '@/lib/constants';
import { relativeTime } from '@/lib/format';
import { useNow } from '@/lib/useNow';
import { reasonText } from '../add/outcome';
import { HelpTip } from '@/components/ui/HelpTip';
import { isNeverRead, RETRY_READ_COPY } from './copy'; // v38 FIX-APP (ux L3): isNeverRead
import { ApprovedJobBadge } from './VerificationBadge';
import { useIsAdmin } from '@/lib/auth'; // v36 JOBS
import { useRetryRead } from './useRetryRead';

/**
 * v31 JOBSWEB: the state of the person's own job TailorIT could not read (./copy.ts), on the job's detail and the
 * Tracker's: "From your browser, not verified", and Retry read. v32 JOBS2 (E4): a chip, not a banner: its "?" holds the
 * sentence ("Only you can see this job until TailorIT verifies it."), why, and when TailorIT last tried. Nothing for any
 * other job (a job waiting for an admin has v3.0's held state).
 */
export function VerificationNotice({
  jobId,
  verification,
  url = null,
  onRead,
  className,
}: {
  jobId: number;
  verification: JobVerification | undefined;
  /** v38 FIX-APP (REVIEW38-ux L3): the job's link (a site TailorIT never reads has no Retry read). */
  url?: string | null;
  /** The shared job that took the place of this one after a Retry read that worked. */
  onRead?: (jobId: number) => void;
  className?: string;
}) {
  const { t } = usePublicConstants();
  const now = useNow();
  const { retry, pending } = useRetryRead({ onRead });
  const admin = useIsAdmin();
  // v32 INT-1 (E6): a job an admin published as it was added: its chip and "?" (no Retry read: everyone sees it). v36
  // JOBS (PLAN J7): for admins only.
  if (verification?.state === 'admin_approved') return admin ? <ApprovedJobBadge className={className} /> : null;
  if (verification?.state !== 'private_unverified') return null;
  const title = t('LABEL_JOB_FROM_BROWSER');
  // v38 FIX-APP (REVIEW38-ux L3): a site TailorIT never reads: the job stays its adder's (no "until verified", no Retry).
  const never = isNeverRead(verification.reason, url);
  // v392 ROBOTS2 (SP v392 PLAN R-f): a never-read platform with no job data (ClearCompany's `no_posting`) has no second
  // line ("couldn't find a job on this page" is not what happened: the first line says it).
  const why = never && verification.reason === 'no_posting' ? null : reasonText(verification.reason, t);
  return (
    <span className={clsx('inline-flex flex-wrap items-center gap-1.5', className)} data-private-state="">
      <span className="inline-flex items-center gap-1">
        <Badge tone="warning" icon={<EyeSlashIcon size={12} weight="bold" aria-hidden="true" />} data-private-badge="">
          {title}
        </Badge>
        <HelpTip label={title}>
          <span data-only-you-line="">{never ? t('MSG_JOB_ADD_NEVER_READ') : t('MSG_JOB_ONLY_YOU_UNTIL_VERIFIED')}</span>
          {why && ` ${why}`}
          {verification.checkedAt && ` ${RETRY_READ_COPY.checked} ${relativeTime(verification.checkedAt, now)}.`}
        </HelpTip>
      </span>
      {!never && (
        <Button
          variant="outline"
          size="sm"
          icon={<ArrowsClockwiseIcon size={14} />}
          loading={pending}
          onClick={() => retry(jobId)}
          className="h-7 px-2.5"
          data-retry-read=""
        >
          {RETRY_READ_COPY.button}
        </Button>
      )}
    </span>
  );
}
