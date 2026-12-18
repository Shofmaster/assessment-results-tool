import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { shortTime } from '../../utils/dates';
import { HANDOVER_GROUPS, type Handover, type HandoverLine } from '../../utils/handover';
import { GlassCard } from '../ui';

export default function HandoverCard({
  handover,
  children,
}: {
  handover: Handover;
  children?: ReactNode;
}) {
  return (
    <GlassCard padding="sm" className="space-y-3">
      <h3 className="font-semibold text-white">
        {handover.mine ? 'From you' : `From ${handover.author}`}
        <span className="ml-2 text-sm font-normal text-white/70">
          {shortTime(handover.createdAt)}
        </span>
      </h3>
      {handover.note ? (
        <p className="whitespace-pre-wrap break-words text-white">{handover.note}</p>
      ) : null}
      <HandoverLines lines={handover.lines} />
      {handover.readBy.length > 0 ? (
        <p className="text-sm text-white/70">Read by {handover.readBy.join(', ')}</p>
      ) : null}
      {children ? <div className="flex flex-wrap gap-2">{children}</div> : null}
    </GlassCard>
  );
}

export function HandoverLines({
  lines,
  aside,
}: {
  lines: HandoverLine[];
  aside?: (line: HandoverLine) => ReactNode;
}) {
  return HANDOVER_GROUPS.map(({ kind, title }) => {
    const rows = lines.filter((l) => l.kind === kind);
    if (rows.length === 0) return null;
    return (
      <section key={kind} aria-label={title}>
        <h4 className="text-sm font-semibold text-white/70">{title}</h4>
        <ul className="divide-y divide-white/10">
          {rows.map((line) => (
            <li key={line.squawkId} className="flex items-start gap-3 py-2 text-sm">
              {aside?.(line)}
              <div className="min-w-0 flex-1 break-words text-white">
                <Link
                  to={`/squawk/${line.squawkId}`}
                  className="text-sky-lighter underline underline-offset-2"
                >
                  {line.tailNumber}: {line.text}
                </Link>
                {line.detail ? <p className="mt-0.5 text-white/80">{line.detail}</p> : null}
              </div>
            </li>
          ))}
        </ul>
      </section>
    );
  });
}
