import { describe, it, expect } from 'vitest';
import { ConvexError } from 'convex/values';
import { getConvexErrorMessage, withPlainErrors } from '../../utils/convexError';

describe('getConvexErrorMessage', () => {
  it('extracts message from ConvexError', () => {
    const err = new ConvexError({ message: 'Not authorized' });
    expect(getConvexErrorMessage(err)).toBe('Not authorized');
  });

  it('returns fallback for ConvexError without message', () => {
    const err = new ConvexError({});
    expect(getConvexErrorMessage(err)).toBe('Something went wrong');
  });

  it('returns the message from a standard Error', () => {
    expect(getConvexErrorMessage(new Error('some error'))).toBe('some error');
  });

  it('returns hint for FUNCTION_INVOCATION_FAILED errors', () => {
    const err = new Error('[CONVEX FUNCTION_INVOCATION_FAILED] Server crashed');
    const msg = getConvexErrorMessage(err);
    expect(msg).toContain('Backend call failed');
    expect(msg).toContain('FIX_SERVER_ERROR_STEPS.md');
  });

  it('shows only what the server said', () => {
    const local = new Error(
      '[CONVEX M(roster:addCardColorRule)] [Request ID: abc123] Server Error\nUncaught ConvexError: Enter a whole number.\n    at handler (../convex/roster.ts:1649:13)\n\n  Called by client',
    );
    expect(getConvexErrorMessage(local)).toBe('Enter a whole number.');
    // Live, only the text meant for people comes through, beside the error.
    const live = Object.assign(new ConvexError('x'), {
      message: '[CONVEX M(roster:addCardColorRule)] [Request ID: abc123] Server Error\n  Called by client',
      data: 'Enter a whole number.',
    });
    expect(getConvexErrorMessage(live)).toBe('Enter a whole number.');
  });

  it('gives a code to report when the server hides the reason', () => {
    const hidden = new Error('[CONVEX A(x:y)] [Request ID: abc123] Server Error\n  Called by client');
    expect(getConvexErrorMessage(hidden)).toBe(
      'Something went wrong. Try again. If it keeps happening, report code abc123.',
    );
  });

  it('cleans the message of a failed save before a screen sees it', async () => {
    const failure = () => Promise.reject(new Error('[CONVEX M(a:b)] [Request ID: 1] Server Error\nUncaught Error: Name is required\n    at handler'));
    const client = withPlainErrors({ mutation: failure, action: async () => 'fine' });
    await expect(client.mutation()).rejects.toThrow(/^Name is required$/);
    await expect(client.action()).resolves.toBe('fine');
  });

  it('returns fallback for Error with empty message', () => {
    expect(getConvexErrorMessage(new Error(''))).toBe('Something went wrong');
  });

  it('returns fallback for non-Error values', () => {
    expect(getConvexErrorMessage('string error')).toBe('Something went wrong');
    expect(getConvexErrorMessage(null)).toBe('Something went wrong');
    expect(getConvexErrorMessage(undefined)).toBe('Something went wrong');
    expect(getConvexErrorMessage(42)).toBe('Something went wrong');
  });
});
