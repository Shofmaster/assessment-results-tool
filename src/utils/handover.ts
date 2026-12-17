import { shortTime } from './dates';

export type HandoverKind = 'started' | 'new' | 'finished';

export interface HandoverLine {
  squawkId: string;
  kind: HandoverKind;
  tailNumber: string;
  text: string;
  detail: string;
}

export interface Handover {
  _id: string;
  author: string;
  note: string;
  lines: HandoverLine[];
  createdAt: string;
  mine: boolean;
  read: boolean;
  readBy: string[];
}

/** In the order the next shift needs them: what to pick up, then what is new, then what is done. */
export const HANDOVER_GROUPS: Array<{ kind: HandoverKind; title: string }> = [
  { kind: 'started', title: 'Still in work' },
  { kind: 'new', title: 'New, not started' },
  { kind: 'finished', title: 'Finished' },
];

/** The whole handover as plain text, for a message or an email. */
export function handoverText(
  from: Pick<Handover, 'author' | 'createdAt' | 'note' | 'lines'>
): string {
  const parts = [`Shift handover from ${from.author}, ${shortTime(from.createdAt)}`];
  if (from.note) parts.push(from.note);
  for (const { kind, title } of HANDOVER_GROUPS) {
    const lines = from.lines.filter((l) => l.kind === kind);
    if (lines.length === 0) continue;
    parts.push(
      [
        `${title}:`,
        ...lines.map((l) => `- ${l.tailNumber}: ${l.text}${l.detail ? ` (${l.detail})` : ''}`),
      ].join('\n')
    );
  }
  return parts.join('\n\n');
}
