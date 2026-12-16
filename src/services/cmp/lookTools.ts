/** Lets Ask look things up in the maintenance software open beside it. It can view, never change. */
import type { ClaudeTool } from '../claudeProxy';
import type { LookKind } from './bridge';

/** Each one moves the mechanic's screen for a few seconds. */
export const MAX_LOOKS = 3;

export const LOOK_TOOLS: ClaudeTool[] = [
  {
    name: 'search_maintenance_software',
    description:
      'Type into the search box of the mechanic\'s maintenance software and read the matching tasks, with what remains on each. Finds tasks that are not in the lists on screen. Use one or two plain words, e.g. "ELT" or "fuel pump", or a task number.',
    input_schema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'What to search for, at most 60 characters.' },
      },
      required: ['text'],
    },
  },
  {
    name: 'view_task',
    description:
      'Open one task in the maintenance software to see more than the list shows, such as its interval and projected due date. The number must be in the rows you have been given.',
    input_schema: {
      type: 'object',
      properties: {
        number: { type: 'string', description: 'The task or ATA number only, e.g. "282653".' },
      },
      required: ['number'],
    },
  },
];

/** What a tool call asks to look up, or null when it is some other tool. */
export function lookRequest(
  name: string,
  input: Record<string, unknown>
): { kind: LookKind; term: string } | null {
  const term = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  if (name === 'search_maintenance_software') return { kind: 'search', term: term(input.text) };
  // "282653 (P)" is how the list shows it; the mark is not part of the number.
  if (name === 'view_task')
    return { kind: 'open', term: term(input.number).replace(/\s*\(.*$/, '') };
  return null;
}
