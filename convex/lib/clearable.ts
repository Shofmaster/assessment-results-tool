/**
 * Emptying a field on an edit form.
 *
 * A value of undefined never reaches the server, so an edit that sends it
 * leaves the old value in place. Edits send null to empty a field instead.
 */
import { v, type Validator } from "convex/values";

export function clearable<T>(value: Validator<T, "required", any>) {
  return v.optional(v.union(value, v.null()));
}

/** The patch for an edit: missing fields are left alone, null ones are emptied. */
export function editPatch(updates: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(updates)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, value === null ? undefined : value]),
  );
}
