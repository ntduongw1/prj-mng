import { AlertCircle, CheckCircle2, HelpCircle, ShieldAlert } from 'lucide-react';
import { EPISTEMIC_LABELS } from '../../domain/seed';
import type { EpistemicStatus } from '../../domain/types';

interface EpistemicBadgeProps {
  status: EpistemicStatus;
}

export function EpistemicBadge({ status }: EpistemicBadgeProps) {
  const icon =
    status === 'verified' ? (
      <CheckCircle2 size={13} />
    ) : status === 'assumption' ? (
      <HelpCircle size={13} />
    ) : status === 'missing' ? (
      <AlertCircle size={13} />
    ) : (
      <ShieldAlert size={13} />
    );

  return (
    <span className={`badge badge-${status}`}>
      {icon}
      {EPISTEMIC_LABELS[status]}
    </span>
  );
}
