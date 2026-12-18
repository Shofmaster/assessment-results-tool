import type { TableNames } from "../_generated/dataModel";

/**
 * What happens to each table when a project is deleted.
 *
 * Every table in schema.ts that points at a project must be in exactly one of
 * the two lists below; convex/__tests__/projectDeletion.test.ts fails if not.
 */

export type ProjectTable = {
  table: TableNames;
  /** Index whose first field is projectId. Defaults to "by_projectId". */
  index?: string;
  /** Rows may hold stored files, which go too. */
  hasFiles?: true;
  /** Rows that belong to one of these rows and have no projectId of their own. */
  children?: Array<{ table: TableNames; index: string; field: string }>;
  /** A row that also names a company is the company's: unlink it instead of deleting it. */
  companyRowsStay?: true;
  /** Working data (search index, secrets, job state) left out of the copy people can download. */
  notExported?: true;
};

/** Deleted with the project (or moved back when it is restored), in this order. */
export const PROJECT_TABLES: ProjectTable[] = [
  // First: whatever still acts on the project by itself, or shows outside it.
  { table: "calendarFeedTokens", notExported: true },
  { table: "adWatchSubscriptions" },
  { table: "dctProjectSettings" },
  { table: "dctTraceabilityRuns", notExported: true },
  { table: "checklistSeries" },
  {
    table: "technicalPublications",
    children: [{ table: "publicationSections", index: "by_publicationId", field: "publicationId" }],
  },

  // Documents and their search index.
  { table: "documents", hasFiles: true },
  { table: "documentChunks", notExported: true },
  { table: "documentIndexStatus", notExported: true },
  { table: "documentSources" },
  { table: "documentRevisions" },
  { table: "documentReviews" },
  { table: "projectAgentDocuments", index: "by_projectId_agentId", hasFiles: true },

  // Aircraft and maintenance records.
  { table: "aircraftAssets" },
  { table: "aircraftTypes" },
  { table: "aircraftDiscrepancies" },
  { table: "aircraftComponents" },
  { table: "aircraftModifications" },
  { table: "aircraftModificationEdges" },
  { table: "externalDueItems" },
  { table: "inspectionScheduleItems" },
  { table: "logbookEntries" },
  { table: "logbookDraftEntries" },
  { table: "form337Records" },
  { table: "adWatchFindings" },
  { table: "complianceFindings" },

  // Audits, CARs and checklists.
  { table: "assessments" },
  { table: "analyses" },
  { table: "simulationResults" },
  { table: "entityIssues" },
  { table: "auditChecklistRuns" },
  { table: "auditChecklistItems" },
  { table: "checklistItemEvidence", hasFiles: true },
  { table: "checklistItemComments" },
  { table: "checklistOccurrences" },
  { table: "checklistCustomTemplates" },

  // Manuals being written.
  { table: "manualSections" },
  { table: "manualRevisionLinks" },
  {
    table: "manuals",
    children: [
      { table: "manualRevisions", index: "by_manualId", field: "manualId" },
      { table: "manualChangeLogs", index: "by_manualId", field: "manualId" },
    ],
  },

  // DCT.
  { table: "dctToolDocuments" },
  { table: "dctQuestions" },
  { table: "dctComparisons" },
  { table: "dctDocumentChecks" },
  { table: "dctRevisionChecks" },
  { table: "dctReports" },
  { table: "dctBulkDeleteJobs", notExported: true },

  // Roster.
  { table: "rosterPersonnel" },
  { table: "rosterRequirementTypes" },
  { table: "rosterAssignments" },
  { table: "rosterDepartments" },
  { table: "rosterReportingLines" },
  { table: "rosterOrgChartLayouts" },
  { table: "rosterOrgPrimaryRoutes" },
  { table: "rosterCardColorRules" },

  // Belong to a personal project, or to a company and all its projects.
  { table: "entityClassRatings", companyRowsStay: true },
  { table: "entityCapabilityList", companyRowsStay: true },
  { table: "entityOpSpecs", companyRowsStay: true },
  { table: "entityLimitedRatings", companyRowsStay: true },
  { table: "certificateProfiles", companyRowsStay: true },
  { table: "entityProfiles", companyRowsStay: true },
  { table: "shopApps", companyRowsStay: true },
  { table: "handovers" },
];

/** Tables that point at a project and are kept on purpose, with the reason. */
export const KEPT_ON_PROJECT_DELETE: Partial<Record<TableNames, string>> = {
  projectDeletions: "The record of the deletion itself.",
  userFeedback: "Sent to AeroGap about the product; the project is only where the person was at the time.",
  productEvents: "Product usage counts; the project is only where the event happened.",
  userSettings: "The person's own settings. A pointer to a deleted project is ignored wherever it is read.",
};

export const projectIndexOf = (entry: ProjectTable): string => entry.index ?? "by_projectId";
