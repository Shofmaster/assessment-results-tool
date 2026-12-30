import { v } from "convex/values";

/** What a mechanic records while working a squawk, kept on the squawk itself. */
export const flowFields = {
  checks: v.optional(
    v.array(
      v.object({
        id: v.string(),
        text: v.string(),
        /** Passages from the shop's own manuals. None means general practice. */
        refs: v.array(v.object({ docName: v.string(), excerpt: v.string() })),
        done: v.boolean(),
        result: v.string(),
        /** Typed by the mechanic, not suggested. */
        own: v.optional(v.boolean()),
      }),
    ),
  ),
  found: v.optional(v.string()),
  done: v.optional(v.string()),
  parts: v.optional(
    v.array(
      v.object({
        id: v.string(),
        description: v.string(),
        partNumber: v.string(),
        serialOff: v.string(),
        serialOn: v.string(),
      }),
    ),
  ),
  /** The manual, task and revision the work was done to. */
  dataUsed: v.optional(v.string()),
  outcome: v.optional(v.union(v.literal("fixed"), v.literal("no_fault"), v.literal("deferred"))),
  deferral: v.optional(
    v.object({
      item: v.string(),
      category: v.string(),
      expires: v.string(),
      /** The mechanic said it has no expiry date, rather than leaving it out. */
      noExpiry: v.optional(v.boolean()),
    }),
  ),
  /** Work has stopped until this arrives or somebody answers. Null once it has. */
  waiting: v.optional(v.union(v.null(), v.object({ on: v.string(), expected: v.string() }))),
  writeUp: v.optional(
    v.object({
      discrepancy: v.string(),
      correctiveAction: v.string(),
      missing: v.array(v.string()),
      /** Fingerprint of the record it was drafted from, to notice later changes. */
      basis: v.string(),
    }),
  ),
};

/** The part a client may change. */
export const flowChanges = v.object(flowFields);

export const squawkFlow = v.object({
  ...flowFields,
  startedAt: v.string(),
  /** Who last recorded something, so two people do not pick up the same one. */
  lastBy: v.optional(v.object({ userId: v.string(), name: v.string(), at: v.string() })),
  finishedAt: v.optional(v.string()),
  /** The squawk's status when it was finished, put back if it is reopened. */
  statusBefore: v.optional(v.string()),
});
