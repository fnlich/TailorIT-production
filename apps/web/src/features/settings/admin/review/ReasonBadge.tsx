'use client';

import { verifyBadgeText, verifyReasonBadge, type JobVerifyReason, type VerifyBadgeTone } from '@tailorit/shared/jobs';
import { useId } from 'react';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { NO_BOARD_ADMIN_TEXT, REASON_ADMIN_TEXT, UNSUPPORTED_ADMIN_TEXT } from './unverified';

// v39 REASON (SP v39 PLAN "R", the owner: "show the reason that can't be verified as badge so that admin can recognize
// easily"): why TailorIT couldn't read a link, as a badge ("Career site", "Dover · Blocks robots"), on Admin › Review's
// rows that have a verify reason (Couldn't verify's rows, its Approve confirm, Edit job). The words say it (the tone only
// helps): a tone per meaning from the kit's Badge tokens. The sentence (REASON_ADMIN_TEXT) stays the detail, and is the
// badge's accessible description where it is drawn.

/** Each badge tone as the kit's Badge draws it. */
export const REASON_BADGE_TONE: Record<VerifyBadgeTone, BadgeTone> = {
  info: 'tint',
  warning: 'warning',
  neutral: 'neutral',
  pending: 'sky',
  danger: 'destructive',
};

/**
 * The badge of a reason on a link; `describedBy`: the id of the sentence that says more. v39 FIX-P (D4): `noBoard`, the
 * note says its board does not exist ("No such board").
 */
export function ReasonBadge({
  reason,
  url,
  noBoard,
  describedBy,
  className,
}: {
  reason: JobVerifyReason;
  url: string | null | undefined;
  noBoard?: boolean;
  describedBy?: string;
  className?: string;
}) {
  const badge = verifyReasonBadge(reason, url, noBoard === true);
  return (
    <Badge
      tone={REASON_BADGE_TONE[badge.tone]}
      wrap
      className={className}
      data-verify-badge={badge.key}
      {...(badge.platform ? { 'data-verify-platform': badge.platform } : {})}
      {...(describedBy ? { 'aria-describedby': describedBy } : {})}
    >
      {verifyBadgeText(badge)}
    </Badge>
  );
}

/**
 * The badge and its sentence on one line (Couldn't verify's Approve confirm, Edit job): why, then what it means. v39 FIX-P
 * (D4): the sentence is the badge's ("Unsupported site" and "No such board" have their own).
 */
export function ReasonLine({ reason, url, noBoard, className }: { reason: JobVerifyReason; url: string | null | undefined; noBoard?: boolean; className?: string }) {
  const id = useId();
  const key = verifyReasonBadge(reason, url, noBoard === true).key;
  const words = key === 'no_board' ? NO_BOARD_ADMIN_TEXT : key === 'unsupported_site' ? UNSUPPORTED_ADMIN_TEXT : REASON_ADMIN_TEXT[reason];
  return (
    <p className={className ?? 'flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-5 text-foreground'} data-verify-reason-line={reason}>
      <ReasonBadge reason={reason} url={url} noBoard={noBoard === true} describedBy={id} />
      <span id={id} className="min-w-0 break-words text-muted-foreground">
        {words}
      </span>
    </p>
  );
}
