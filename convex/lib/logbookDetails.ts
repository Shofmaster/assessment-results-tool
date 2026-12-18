import { v } from "convex/values";

/**
 * What the logbook reader works out beyond the words of an entry. The Due List,
 * parts search and compliance checks run on these, so every way of saving an
 * entry has to accept them.
 */
export const logbookDetails = {
  adComplianceDetails: v.optional(v.any()),
  sbComplianceDetails: v.optional(v.any()),
  componentMentions: v.optional(v.any()),
  regulatoryBasis: v.optional(v.string()),
  inspectionType: v.optional(v.string()),
  nextDueDate: v.optional(v.string()),
  recurrenceInterval: v.optional(v.number()),
  recurrenceUnit: v.optional(v.string()),
};
