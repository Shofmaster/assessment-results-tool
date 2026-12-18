import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { requireProjectOwner, requireAuth, requireProjectAccess } from "./_helpers";
import { sharedDocVisibleForCompany } from "./sharedDocVisibility";
import { assertInProject, assertStorageUsableByTenant } from "./lib/tenantScope";
import { PROFILE_FEATURE_KEYS, resolveProfileContext } from "./lib/profileEngine";
import { buildObligationRuleId } from "./lib/obligationRuleId";
import {
  applyRunCounterDelta,
  counterDeltaForItemChange,
  initialRunCounters,
} from "./lib/checklistRunCounters";

async function resolveAuthorName(ctx: any, userId: string): Promise<string> {
  const user = await ctx.db
    .query("users")
    .withIndex("by_clerkUserId", (q: any) => q.eq("clerkUserId", userId))
    .first();
  return user?.name || user?.email || "Unknown user";
}

const severityValidator = v.union(
  v.literal("critical"),
  v.literal("major"),
  v.literal("minor"),
  v.literal("observation")
);

const itemStatusValidator = v.union(
  v.literal("not_started"),
  v.literal("in_progress"),
  v.literal("complete"),
  v.literal("blocked")
);

const runStatusValidator = v.union(
  v.literal("draft"),
  v.literal("active"),
  v.literal("completed"),
  v.literal("archived")
);

const checklistItemInputValidator = v.object({
  section: v.string(),
  title: v.string(),
  description: v.optional(v.string()),
  requirementRef: v.optional(v.string()),
  evidenceHint: v.optional(v.string()),
  severity: severityValidator,
  owner: v.optional(v.string()),
  dueDate: v.optional(v.string()),
  notes: v.optional(v.string()),
});

type Severity = "critical" | "major" | "minor" | "observation";

const DOC_CATEGORIES_FOR_CHECKLISTS = new Set(["uploaded", "regulatory", "entity", "sms", "reference"]);
const MAX_DOCS_PER_RUN = 15;
const MAX_REQUIREMENTS_PER_DOC = 500;
const MAX_SENTENCE_LENGTH = 600;

function isoDateOnlyUtc(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addCalendarMonthsFromIso(isoDate: string, months: number): string {
  const raw = isoDate.slice(0, 10);
  const parts = raw.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return raw;
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCMonth(dt.getUTCMonth() + months);
  return isoDateOnlyUtc(dt);
}

function addCalendarDaysFromIso(isoDate: string, days: number): string {
  const raw = isoDate.slice(0, 10);
  const parts = raw.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return raw;
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return isoDateOnlyUtc(dt);
}

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function inferDocType(name: string, category?: string): string {
  const n = name.toLowerCase();
  if (/\b(isbao|is-bao)\b/.test(n)) return "isbao-standards";
  if (/\b(sms|safety\s*management)\b/.test(n) || category === "sms") return "sms-manual";
  if (/\b(training|training\s*program)\b/.test(n)) return "training-program";
  if (/\b(qcm|quality\s*control|qc\s*manual)\b/.test(n)) return "qcm";
  if (/\b(gmm|general\s*maintenance)\b/.test(n)) return "gmm";
  if (/\b(145|repair\s*station|rsm)\b/.test(n)) return "part-145-manual";
  if (/\b(91|part\s*91)\b/.test(n)) return "part-91-manual";
  if (/\b(mel|minimum\s*equipment)\b/.test(n)) return "mel";
  return "other";
}

function getRequiredDocTypes(framework: string, subtypeId?: string): string[] {
  if (framework === "isbao") {
    return ["isbao-standards", "sms-manual", "training-program", "part-91-manual", "ops-specs", "qcm"];
  }
  if (framework === "faa-part-145") {
    return ["part-145-manual", "gmm", "qcm", "training-program", "ops-specs", "ipm", "tool-calibration"];
  }
  if (framework === "easa-part-145") {
    return ["part-145-manual", "gmm", "qcm", "training-program", "ipm"];
  }
  if (framework === "as9100") {
    return ["qcm", "training-program", "gmm", "ipm", "tool-calibration"];
  }
  if (subtypeId?.includes("stage")) {
    return ["isbao-standards", "sms-manual", "training-program"];
  }
  return ["gmm", "qcm", "training-program", "sms-manual", "other"];
}

function toSeverityFromSentence(sentence: string): Severity {
  const s = sentence.toLowerCase();
  if (/\b(immediate|critical|prohibited|must not)\b/.test(s)) return "critical";
  if (/\b(must|shall|required)\b/.test(s)) return "major";
  if (/\b(should|recommended)\b/.test(s)) return "minor";
  return "observation";
}

function splitIntoCandidateSentences(text: string): string[] {
  const flattened = text
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
  if (!flattened) return [];

  const raw = flattened
    .split(/(?<=[.!?;])\s+|\n/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);

  return raw.filter((sentence) => sentence.length >= 40 && sentence.length <= MAX_SENTENCE_LENGTH);
}

function isLikelyNoise(sentence: string): boolean {
  const s = sentence.toLowerCase().trim();
  if (!s) return true;
  if (/^(table of contents|contents|index|revision history|copyright)/i.test(s)) return true;
  if (/^page\s+\d+(\s+of\s+\d+)?$/i.test(s)) return true;
  if (/^\d+(\.\d+)*\s*$/.test(s)) return true;
  if ((s.match(/\d+/g) || []).length > 8 && s.length < 140) return true;
  if (s.split(" ").length < 7) return true;
  return false;
}

function extractRequirementRef(sentence: string): string | undefined {
  const explicitRef = sentence.match(
    /\b(section|clause|para(?:graph)?|appendix|chapter|part)\s+([a-z0-9]+(?:[.-][a-z0-9]+)*)/i
  );
  if (explicitRef) {
    return `${explicitRef[1]} ${explicitRef[2]}`;
  }
  const numberedBullet = sentence.match(/^(\d+(?:\.\d+){1,4}|[a-z]\)|\([a-z0-9]+\))\s+/i);
  if (numberedBullet) {
    return numberedBullet[1];
  }
  return undefined;
}

function cleanSentence(sentence: string): string {
  return sentence
    .replace(/^[\s\-*•]+/, "")
    .replace(/^\(?\d+(?:\.\d+){0,4}\)?[\]).:-]?\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractRequirementsFromText(text: string): Array<{ title: string; description?: string; requirementRef?: string; severity: Severity; }> {
  const candidates = splitIntoCandidateSentences(text)
    .filter((sentence) => !isLikelyNoise(sentence));

  const dedup = new Set<string>();
  const extracted: Array<{ title: string; description?: string; requirementRef?: string; severity: Severity; }> = [];
  for (const sentence of candidates) {
    if (extracted.length >= MAX_REQUIREMENTS_PER_DOC) break;
    const clean = cleanSentence(sentence);
    const normalized = normalizeText(clean);
    if (!normalized || dedup.has(normalized)) continue;
    dedup.add(normalized);

    const requirementRef = extractRequirementRef(clean);
    const title = clean.length > 145 ? `${clean.slice(0, 142).trimEnd()}...` : clean;
    extracted.push({
      title,
      description: clean.length > 145 ? clean : undefined,
      requirementRef,
      severity: toSeverityFromSentence(clean),
    });
  }
  return extracted;
}

async function generateCarNumber(ctx: any, projectId: string): Promise<string> {
  const year = new Date().getFullYear();
  const existing = await ctx.db
    .query("entityIssues")
    .withIndex("by_projectId", (q: any) => q.eq("projectId", projectId))
    .collect();
  const yearPrefix = `CAR-${year}-`;
  const nums = existing
    .map((i: any) => i.carNumber)
    .filter((n: string | undefined) => n && n.startsWith(yearPrefix))
    .map((n: string) => parseInt(n.slice(yearPrefix.length), 10))
    .filter((n: number) => !isNaN(n));
  const next = nums.length > 0 ? Math.max(...nums) + 1 : 1;
  return `${yearPrefix}${String(next).padStart(3, "0")}`;
}

export const listRunsByProject = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await requireProjectAccess(ctx, args.projectId);
    return await ctx.db
      .query("auditChecklistRuns")
      .withIndex("by_projectId", (q) => q.eq("projectId", args.projectId))
      .collect();
  },
});

export const listItemsByRun = query({
  args: { checklistRunId: v.id("auditChecklistRuns") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.checklistRunId);
    if (!run) throw new ConvexError("Checklist run not found");
    await requireProjectAccess(ctx, run.projectId);
    return await ctx.db
      .query("auditChecklistItems")
      .withIndex("by_checklistRunId", (q) => q.eq("checklistRunId", args.checklistRunId))
      .collect();
  },
});

export const createRunFromTemplate = mutation({
  args: {
    projectId: v.id("projects"),
    profileId: v.optional(v.id("entityProfiles")),
    name: v.optional(v.string()),
    framework: v.string(),
    frameworkLabel: v.string(),
    subtypeId: v.optional(v.string()),
    subtypeLabel: v.optional(v.string()),
    generatedFromTemplateVersion: v.string(),
    notes: v.optional(v.string()),
    items: v.array(checklistItemInputValidator),
  },
  handler: async (ctx, args) => {
    const userId = await requireProjectOwner(ctx, args.projectId);
    const now = new Date().toISOString();
    const profileContext = await resolveProfileContext(ctx as any, {
      projectId: args.projectId,
      userId,
      legacyEntityProfileId: args.profileId,
      requireFeatureKey: PROFILE_FEATURE_KEYS.PROFILE_AWARE_CHECKLISTS,
    });
    const runId = await ctx.db.insert("auditChecklistRuns", {
      projectId: args.projectId,
      userId,
      profileId: args.profileId,
      certificateProfileId: profileContext.certificateProfileId,
      obligationSetVersion: profileContext.obligationSetVersion,
      name: args.name,
      framework: args.framework,
      frameworkLabel: args.frameworkLabel,
      subtypeId: args.subtypeId,
      subtypeLabel: args.subtypeLabel,
      status: "active",
      generatedFromTemplateVersion: args.generatedFromTemplateVersion,
      notes: args.notes,
      ...initialRunCounters(args.items.length),
      createdAt: now,
      updatedAt: now,
    });

    for (const item of args.items) {
      await ctx.db.insert("auditChecklistItems", {
        projectId: args.projectId,
        userId,
        checklistRunId: runId,
        framework: args.framework,
        subtypeId: args.subtypeId,
        section: item.section,
        title: item.title,
        description: item.description,
        requirementRef: item.requirementRef,
        sourceSectionIdOrRef: item.requirementRef,
        obligationRuleId: buildObligationRuleId(item.requirementRef, item.title),
        evidenceHint: item.evidenceHint,
        severity: item.severity,
        status: "not_started",
        owner: item.owner,
        dueDate: item.dueDate,
        notes: item.notes,
        sourceType: "template",
        createdAt: now,
        updatedAt: now,
      });
    }
    await ctx.db.patch(args.projectId, { updatedAt: now });
    return runId;
  },
});

export const listCustomTemplateItems = query({
  args: {
    projectId: v.id("projects"),
    framework: v.string(),
    subtypeId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireProjectAccess(ctx, args.projectId);
    const template = await ctx.db
      .query("checklistCustomTemplates")
      .withIndex("by_project_framework_subtype", (q) =>
        q.eq("projectId", args.projectId).eq("framework", args.framework).eq("subtypeId", args.subtypeId)
      )
      .first();
    return template?.items ?? [];
  },
});

export const saveCustomTemplateItems = mutation({
  args: {
    projectId: v.id("projects"),
    framework: v.string(),
    subtypeId: v.optional(v.string()),
    subtypeLabel: v.optional(v.string()),
    items: v.array(v.object({
      title: v.string(),
      description: v.optional(v.string()),
      severity: severityValidator,
      requirementRef: v.optional(v.string()),
      evidenceHint: v.optional(v.string()),
      notes: v.optional(v.string()),
    })),
  },
  handler: async (ctx, args) => {
    const userId = await requireProjectOwner(ctx, args.projectId);
    const now = new Date().toISOString();
    const existing = await ctx.db
      .query("checklistCustomTemplates")
      .withIndex("by_project_framework_subtype", (q) =>
        q.eq("projectId", args.projectId).eq("framework", args.framework).eq("subtypeId", args.subtypeId)
      )
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, {
        subtypeLabel: args.subtypeLabel,
        items: args.items,
        updatedAt: now,
      });
      return existing._id;
    }
    return await ctx.db.insert("checklistCustomTemplates", {
      projectId: args.projectId,
      userId,
      framework: args.framework,
      subtypeId: args.subtypeId,
      subtypeLabel: args.subtypeLabel,
      items: args.items,
      createdAt: now,
      updatedAt: now,
    });
  },
});

const createRunFromTemplateAndLibraryArgs = {
  projectId: v.id("projects"),
  profileId: v.optional(v.id("entityProfiles")),
  name: v.optional(v.string()),
  framework: v.string(),
  frameworkLabel: v.string(),
  subtypeId: v.optional(v.string()),
  subtypeLabel: v.optional(v.string()),
  generatedFromTemplateVersion: v.string(),
  notes: v.optional(v.string()),
  items: v.array(checklistItemInputValidator),
  selectedProjectDocumentIds: v.optional(v.array(v.id("documents"))),
  selectedSharedReferenceDocumentIds: v.optional(v.array(v.id("sharedReferenceDocuments"))),
};

const handleCreateRunFromTemplateAndLibrary = async (ctx: any, args: any) => {
    const userId = await requireProjectOwner(ctx, args.projectId);
    const profileContext = await resolveProfileContext(ctx as any, {
      projectId: args.projectId,
      userId,
      legacyEntityProfileId: args.profileId,
      requireFeatureKey: PROFILE_FEATURE_KEYS.PROFILE_AWARE_CHECKLISTS,
    });
    const projectRow = await ctx.db.get(args.projectId);
    const projectCompanyId = projectRow?.companyId ?? null;
    const now = new Date().toISOString();
    const requiredDocTypes = new Set(getRequiredDocTypes(args.framework, args.subtypeId));

    const allSharedReferenceDocs = await ctx.db.query("sharedReferenceDocuments").collect();
    const visibleSharedRefs = allSharedReferenceDocs.filter((doc: any) =>
      sharedDocVisibleForCompany(doc.companyId, projectCompanyId),
    );

    const hasProjectSelection = Boolean(args.selectedProjectDocumentIds && args.selectedProjectDocumentIds.length > 0);
    const hasSharedSelection = Boolean(args.selectedSharedReferenceDocumentIds && args.selectedSharedReferenceDocumentIds.length > 0);
    let usableProjectDocs: any[] = [];
    let usableSharedDocs: any[] = [];

    if (hasProjectSelection || hasSharedSelection) {
      const selectedProjectIds = new Set(args.selectedProjectDocumentIds ?? []);
      const selectedSharedIds = new Set(args.selectedSharedReferenceDocumentIds ?? []);

      if (selectedProjectIds.size > 0) {
        const projectDocs = await ctx.db
          .query("documents")
          .withIndex("by_projectId", (q: any) => q.eq("projectId", args.projectId))
          .collect();
        usableProjectDocs = projectDocs
          .filter((doc: any) => selectedProjectIds.has(doc._id))
          .filter((doc: any) => DOC_CATEGORIES_FOR_CHECKLISTS.has(doc.category))
          .filter((doc: any) => Boolean(doc.extractedText?.trim()));
      }

      if (selectedSharedIds.size > 0) {
        usableSharedDocs = visibleSharedRefs
          .filter((doc: any) => selectedSharedIds.has(doc._id))
          .filter((doc: any) => Boolean(doc.extractedText?.trim()));
      }
    } else {
      const projectDocs = await ctx.db
        .query("documents")
        .withIndex("by_projectId", (q: any) => q.eq("projectId", args.projectId))
        .collect();
      usableProjectDocs = projectDocs
        .filter((doc: any) => DOC_CATEGORIES_FOR_CHECKLISTS.has(doc.category))
        .filter((doc: any) => Boolean(doc.extractedText?.trim()))
        .filter((doc: any) => requiredDocTypes.has(inferDocType(doc.name, doc.category)) || requiredDocTypes.has("other"))
        .slice(0, MAX_DOCS_PER_RUN);

      usableSharedDocs = visibleSharedRefs
        .filter((doc: any) => Boolean(doc.extractedText?.trim()))
        .filter((doc: any) => requiredDocTypes.has(doc.documentType))
        .slice(0, MAX_DOCS_PER_RUN);
    }

    const savedCustomTemplate = await ctx.db
      .query("checklistCustomTemplates")
      .withIndex("by_project_framework_subtype", (q: any) =>
        q.eq("projectId", args.projectId).eq("framework", args.framework).eq("subtypeId", args.subtypeId)
      )
      .first();

    const runId = await ctx.db.insert("auditChecklistRuns", {
      projectId: args.projectId,
      userId,
      profileId: args.profileId,
      certificateProfileId: profileContext.certificateProfileId,
      obligationSetVersion: profileContext.obligationSetVersion,
      name: args.name,
      framework: args.framework,
      frameworkLabel: args.frameworkLabel,
      subtypeId: args.subtypeId,
      subtypeLabel: args.subtypeLabel,
      status: "active",
      generatedFromTemplateVersion: args.generatedFromTemplateVersion,
      notes: args.notes,
      createdAt: now,
      updatedAt: now,
    });

    const titleDedup = new Set<string>();
    let insertedCount = 0;
    const insertItem = async (item: {
      section: string;
      title: string;
      description?: string;
      requirementRef?: string;
      evidenceHint?: string;
      severity: Severity;
      owner?: string;
      dueDate?: string;
      notes?: string;
      sourceType: "template" | "document" | "custom";
      sourceDocumentId?: any;
      sourceDocumentName?: string;
      sourceSectionIdOrRef?: string;
      sourceRevisionId?: string;
      responseType?: "status" | "pass_fail_na";
      pointValue?: number;
    }) => {
      const titleKey = normalizeText(item.title);
      if (!titleKey || titleDedup.has(titleKey)) return;
      titleDedup.add(titleKey);
      await ctx.db.insert("auditChecklistItems", {
        projectId: args.projectId,
        userId,
        checklistRunId: runId,
        framework: args.framework,
        subtypeId: args.subtypeId,
        section: item.section,
        title: item.title,
        description: item.description,
        requirementRef: item.requirementRef,
        evidenceHint: item.evidenceHint,
        severity: item.severity,
        status: "not_started",
        owner: item.owner,
        dueDate: item.dueDate,
        notes: item.notes,
        sourceType: item.sourceType,
        sourceDocumentId: item.sourceDocumentId,
        sourceDocumentName: item.sourceDocumentName,
        sourceSectionIdOrRef: item.sourceSectionIdOrRef,
        sourceRevisionId: item.sourceRevisionId,
        obligationRuleId: buildObligationRuleId(item.requirementRef, item.title),
        responseType: item.responseType,
        pointValue: item.pointValue && item.pointValue > 0 ? item.pointValue : undefined,
        createdAt: now,
        updatedAt: now,
      });
      insertedCount += 1;
    };

    for (const item of args.items) {
      await insertItem({
        section: item.section,
        title: item.title,
        description: item.description,
        requirementRef: item.requirementRef,
        evidenceHint: item.evidenceHint,
        severity: item.severity as Severity,
        owner: item.owner,
        dueDate: item.dueDate,
        notes: item.notes,
        sourceType: "template",
        responseType: (item as any).responseType,
        pointValue: (item as any).pointValue,
      });
    }
    for (const doc of usableProjectDocs) {
      const extracted = extractRequirementsFromText(doc.extractedText ?? "");
      for (const req of extracted) {
        await insertItem({
          section: "Library Requirements",
          title: req.title,
          description: req.description,
          requirementRef: req.requirementRef,
          severity: req.severity,
          sourceType: "document",
          sourceDocumentId: doc._id,
          sourceDocumentName: doc.name,
          sourceSectionIdOrRef: req.requirementRef,
        });
      }
    }
    for (const doc of usableSharedDocs) {
      const extracted = extractRequirementsFromText(doc.extractedText ?? "");
      for (const req of extracted) {
        await insertItem({
          section: "Library Requirements",
          title: req.title,
          description: req.description,
          requirementRef: req.requirementRef,
          severity: req.severity,
          sourceType: "document",
          sourceDocumentId: doc._id,
          sourceDocumentName: doc.name,
          sourceSectionIdOrRef: req.requirementRef,
        });
      }
    }
    for (const item of savedCustomTemplate?.items ?? []) {
      await insertItem({
        section: "Custom Items",
        title: item.title,
        description: item.description,
        requirementRef: item.requirementRef,
        evidenceHint: item.evidenceHint,
        severity: item.severity as Severity,
        notes: item.notes,
        sourceType: "custom",
      });
    }

    await ctx.db.patch(runId, initialRunCounters(insertedCount));
    await ctx.db.patch(args.projectId, { updatedAt: now });
    return runId;
};

export const createRunFromTemplateAndLibrary = mutation({
  args: createRunFromTemplateAndLibraryArgs,
  handler: handleCreateRunFromTemplateAndLibrary,
});

export const createRunFromSelectedDocuments = mutation({
  args: createRunFromTemplateAndLibraryArgs,
  handler: handleCreateRunFromTemplateAndLibrary,
});

const checklistPurposeValidator = v.union(
  v.literal("pre_audit"),
  v.literal("recurring_ops"),
  v.literal("event"),
);

export const updateRun = mutation({
  args: {
    checklistRunId: v.id("auditChecklistRuns"),
    status: v.optional(runStatusValidator),
    notes: v.optional(v.string()),
    name: v.optional(v.string()),
    nextCycleDue: v.optional(v.string()),
    checklistPurpose: v.optional(checklistPurposeValidator),
    runIntervalMonths: v.optional(v.number()),
    runIntervalDays: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.checklistRunId);
    if (!run) throw new ConvexError("Checklist run not found");
    await requireProjectOwner(ctx, run.projectId);
    const patch: Record<string, unknown> = { updatedAt: new Date().toISOString() };
    if (args.status !== undefined) patch.status = args.status;
    if (args.notes !== undefined) patch.notes = args.notes;
    if (args.name !== undefined) patch.name = args.name.trim() || undefined;
    if (args.nextCycleDue !== undefined) {
      patch.nextCycleDue =
        args.nextCycleDue.trim() === "" ? undefined : args.nextCycleDue.trim().slice(0, 10);
    }
    if (args.checklistPurpose !== undefined) patch.checklistPurpose = args.checklistPurpose;
    if (args.runIntervalMonths !== undefined) {
      patch.runIntervalMonths = args.runIntervalMonths > 0 ? args.runIntervalMonths : undefined;
    }
    if (args.runIntervalDays !== undefined) {
      patch.runIntervalDays = args.runIntervalDays > 0 ? args.runIntervalDays : undefined;
    }
    if (args.status === "completed") patch.completedAt = new Date().toISOString();
    await ctx.db.patch(args.checklistRunId, patch);

    if (args.nextCycleDue !== undefined && run.checklistOccurrenceId) {
      const occ = await ctx.db.get(run.checklistOccurrenceId);
      const ncd = patch.nextCycleDue as string | undefined;
      if (occ && !occ.closedAt && ncd) {
        const t = new Date().toISOString();
        await ctx.db.patch(occ._id, { plannedDueDate: ncd, updatedAt: t });
      }
    }

    await ctx.db.patch(run.projectId, { updatedAt: new Date().toISOString() });
    return args.checklistRunId;
  },
});

export const deleteRun = mutation({
  args: {
    checklistRunId: v.id("auditChecklistRuns"),
  },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.checklistRunId);
    if (!run) throw new ConvexError("Checklist run not found");
    await requireProjectOwner(ctx, run.projectId);

    if (run.checklistOccurrenceId) {
      const occ = await ctx.db.get(run.checklistOccurrenceId);
      if (occ?.closedAt) {
        throw new ConvexError(
          "This run is part of a closed checklist cycle and cannot be deleted (preserves audit history).",
        );
      }
      await ctx.db.delete(run.checklistOccurrenceId);
    }

    const items = await ctx.db
      .query("auditChecklistItems")
      .withIndex("by_checklistRunId", (q) => q.eq("checklistRunId", args.checklistRunId))
      .collect();

    for (const item of items) {
      await ctx.db.delete(item._id);
    }
    await ctx.db.delete(args.checklistRunId);
    await ctx.db.patch(run.projectId, { updatedAt: new Date().toISOString() });
    return args.checklistRunId;
  },
});

const passFail_validator = v.optional(v.union(v.literal("pass"), v.literal("fail"), v.literal("na")));
const responseType_validator = v.optional(v.union(v.literal("status"), v.literal("pass_fail_na")));

export const updateItem = mutation({
  args: {
    checklistItemId: v.id("auditChecklistItems"),
    title: v.optional(v.string()),
    status: v.optional(itemStatusValidator),
    severity: v.optional(severityValidator),
    owner: v.optional(v.string()),
    dueDate: v.optional(v.string()),
    notes: v.optional(v.string()),
    intervalMonths: v.optional(v.number()),
    intervalDays: v.optional(v.number()),
    lastPerformedAt: v.optional(v.string()),
    requirementRef: v.optional(v.string()),
    signoffName: v.optional(v.string()),
    signoffCertNumber: v.optional(v.string()),
    signoffCertType: v.optional(v.string()),
    signoffDate: v.optional(v.string()),
    responseType: responseType_validator,
    passFail: passFail_validator,
    pointValue: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.checklistItemId);
    if (!item) throw new ConvexError("Checklist item not found");
    const userId = await requireProjectOwner(ctx, item.projectId);
    const patch: Record<string, unknown> = { updatedAt: new Date().toISOString() };
    if (args.title !== undefined && args.title.trim()) patch.title = args.title.trim();
    if (args.severity !== undefined) patch.severity = args.severity;
    if (args.owner !== undefined) {
      patch.owner = args.owner.trim() === "" ? undefined : args.owner.trim();
    }
    if (args.dueDate !== undefined) {
      patch.dueDate = args.dueDate.trim() === "" ? undefined : args.dueDate.trim().slice(0, 10);
    }
    if (args.notes !== undefined) patch.notes = args.notes;
    if (args.requirementRef !== undefined) {
      patch.requirementRef = args.requirementRef.trim() === "" ? undefined : args.requirementRef.trim();
    }
    if (args.signoffName !== undefined) patch.signoffName = args.signoffName.trim() || undefined;
    if (args.signoffCertNumber !== undefined) patch.signoffCertNumber = args.signoffCertNumber.trim() || undefined;
    if (args.signoffCertType !== undefined) patch.signoffCertType = args.signoffCertType.trim() || undefined;
    if (args.signoffDate !== undefined) patch.signoffDate = args.signoffDate.trim() || undefined;
    if (args.responseType !== undefined) patch.responseType = args.responseType;
    if (args.pointValue !== undefined) {
      patch.pointValue = args.pointValue > 0 ? Math.round(args.pointValue) : undefined;
    }
    // passFail drives status automatically
    if (args.passFail !== undefined) {
      patch.passFail = args.passFail;
      if (args.passFail === "pass") {
        patch.status = "complete";
        patch.completedAt = new Date().toISOString();
      } else if (args.passFail === "fail") {
        patch.status = "blocked";
        patch.completedAt = undefined;
      } else if (args.passFail === "na") {
        patch.status = "complete";
        patch.completedAt = new Date().toISOString();
      }
    }
    if (args.intervalMonths !== undefined) {
      patch.intervalMonths = args.intervalMonths > 0 ? args.intervalMonths : undefined;
    }
    if (args.intervalDays !== undefined) {
      patch.intervalDays = args.intervalDays > 0 ? args.intervalDays : undefined;
    }
    if (args.lastPerformedAt !== undefined) {
      patch.lastPerformedAt =
        args.lastPerformedAt.trim() === ""
          ? undefined
          : args.lastPerformedAt.trim().slice(0, 10);
    }

    if (args.status !== undefined) {
      const mergedIntervalMonths =
        args.intervalMonths !== undefined ? (args.intervalMonths > 0 ? args.intervalMonths : undefined) : item.intervalMonths;
      const mergedIntervalDays =
        args.intervalDays !== undefined ? (args.intervalDays > 0 ? args.intervalDays : undefined) : item.intervalDays;
      const months = mergedIntervalMonths ?? 0;
      const days = mergedIntervalDays ?? 0;
      const hasRecurrence = months > 0 || days > 0;

      /** Item-level recurrence only; whole-run “reset monthly” cycles would need `auditChecklistRuns` fields + a dedicated mutation. */
      if (args.status === "complete" && hasRecurrence) {
        const baseline = new Date().toISOString().slice(0, 10);
        let nextDue = baseline;
        if (months > 0) nextDue = addCalendarMonthsFromIso(baseline, months);
        else if (days > 0) nextDue = addCalendarDaysFromIso(baseline, days);
        patch.status = "not_started";
        patch.dueDate = nextDue;
        patch.lastPerformedAt = baseline;
        patch.completedAt = undefined;
      } else {
        patch.status = args.status;
        if (args.status === "complete") {
          patch.completedAt = new Date().toISOString();
        } else {
          patch.completedAt = undefined;
        }
      }
    }

    // Guard: if requiresEvidence, block completion/pass without attached files
    const becomingComplete =
      patch.status === "complete" ||
      (patch.passFail === "pass" && patch.status === "complete");
    if (becomingComplete && item.requiresEvidence) {
      const evidenceCount = await ctx.db
        .query("checklistItemEvidence")
        .withIndex("by_checklistItemId", (q) => q.eq("checklistItemId", args.checklistItemId))
        .collect();
      if (evidenceCount.length === 0) {
        throw new ConvexError("This item requires evidence — attach at least one file before marking it complete or pass.");
      }
    }

    await ctx.db.patch(args.checklistItemId, patch);
    const finalStatus = (patch.status as string | undefined) ?? item.status;
    await applyRunCounterDelta(
      ctx,
      item.checklistRunId,
      counterDeltaForItemChange(item.status, finalStatus),
      { updatedAt: new Date().toISOString() },
    );
    await ctx.db.patch(item.projectId, { updatedAt: new Date().toISOString() });

    // Auto-activity logging
    const activityLines: string[] = [];
    if (args.passFail !== undefined && args.passFail !== item.passFail) {
      const label = args.passFail === "na" ? "N/A" : args.passFail.charAt(0).toUpperCase() + args.passFail.slice(1);
      activityLines.push(`Marked ${label}`);
    } else if (args.status !== undefined && args.status !== item.status && !args.passFail) {
      const labels: Record<string, string> = { not_started: "Not Started", in_progress: "In Progress", complete: "Complete", blocked: "Blocked" };
      activityLines.push(`Status changed to ${labels[finalStatus] ?? finalStatus}`);
    }
    if (args.signoffName !== undefined && args.signoffName.trim() && args.signoffName.trim() !== (item.signoffName ?? "")) {
      const parts = [args.signoffName.trim()];
      if (args.signoffCertType) parts.push(`(${args.signoffCertType})`);
      if (args.signoffCertNumber) parts.push(`Cert #${args.signoffCertNumber}`);
      if (args.signoffDate) parts.push(`on ${args.signoffDate}`);
      activityLines.push(`Signed off by ${parts.join(" ")}`);
    }
    if (activityLines.length > 0) {
      const updatedItem = await ctx.db.get(args.checklistItemId);
      if (updatedItem) {
        for (const line of activityLines) {
          await insertActivityLog(ctx, updatedItem, userId, line);
        }
      }
    }

    return args.checklistItemId;
  },
});

export const deleteItem = mutation({
  args: {
    checklistItemId: v.id("auditChecklistItems"),
  },
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.checklistItemId);
    if (!item) throw new ConvexError("Checklist item not found");
    await requireProjectOwner(ctx, item.projectId);
    await ctx.db.delete(args.checklistItemId);
    const now = new Date().toISOString();
    await applyRunCounterDelta(
      ctx,
      item.checklistRunId,
      counterDeltaForItemChange(item.status, null),
      { updatedAt: now },
    );
    await ctx.db.patch(item.projectId, { updatedAt: now });
    return args.checklistItemId;
  },
});

export const addManualItem = mutation({
  args: {
    checklistRunId: v.id("auditChecklistRuns"),
    section: v.string(),
    title: v.string(),
    description: v.optional(v.string()),
    requirementRef: v.optional(v.string()),
    evidenceHint: v.optional(v.string()),
    severity: severityValidator,
    owner: v.optional(v.string()),
    dueDate: v.optional(v.string()),
    notes: v.optional(v.string()),
    responseType: responseType_validator,
    pointValue: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.checklistRunId);
    if (!run) throw new ConvexError("Checklist run not found");
    const userId = await requireProjectOwner(ctx, run.projectId);
    const now = new Date().toISOString();
    const itemId = await ctx.db.insert("auditChecklistItems", {
      projectId: run.projectId,
      userId,
      checklistRunId: args.checklistRunId,
      framework: run.framework,
      subtypeId: run.subtypeId,
      section: args.section,
      title: args.title,
      description: args.description,
      requirementRef: args.requirementRef,
      sourceSectionIdOrRef: args.requirementRef,
      obligationRuleId: buildObligationRuleId(args.requirementRef, args.title),
      evidenceHint: args.evidenceHint,
      severity: args.severity,
      status: "not_started",
      owner: args.owner,
      dueDate: args.dueDate,
      notes: args.notes,
      sourceType: "manual",
      responseType: args.responseType,
      pointValue: args.pointValue && args.pointValue > 0 ? Math.round(args.pointValue) : undefined,
      createdAt: now,
      updatedAt: now,
    });
    await applyRunCounterDelta(
      ctx,
      run._id,
      counterDeltaForItemChange(null, "not_started"),
      { updatedAt: now },
    );
    await ctx.db.patch(run.projectId, { updatedAt: now });
    return itemId;
  },
});

export const escalateItemToIssue = mutation({
  args: {
    checklistItemId: v.id("auditChecklistItems"),
  },
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.checklistItemId);
    if (!item) throw new ConvexError("Checklist item not found");
    await requireProjectOwner(ctx, item.projectId);
    if (item.linkedIssueId) return item.linkedIssueId;
    const run = await ctx.db.get(item.checklistRunId);

    const carNumber = await generateCarNumber(ctx, item.projectId);
    const now = new Date().toISOString();
    const issueId = await ctx.db.insert("entityIssues", {
      projectId: item.projectId,
      userId: item.userId,
      certificateProfileId: run?.certificateProfileId,
      obligationRuleId: item.obligationRuleId,
      source: "manual",
      sourceId: String(item._id),
      severity: item.severity,
      title: item.title,
      description: item.description ?? item.notes ?? "Checklist item escalated to CAR/Issue",
      regulationRef: item.requirementRef,
      createdAt: now,
      status: "open",
      carNumber,
      owner: item.owner,
      dueDate: item.dueDate,
    });
    const escalatedStatus = item.status === "complete" ? item.status : "blocked";
    await ctx.db.patch(args.checklistItemId, {
      linkedIssueId: issueId,
      status: escalatedStatus,
      updatedAt: now,
    });
    await applyRunCounterDelta(
      ctx,
      item.checklistRunId,
      counterDeltaForItemChange(item.status, escalatedStatus),
      { updatedAt: now },
    );
    await ctx.db.patch(item.projectId, { updatedAt: now });
    await ctx.scheduler.runAfter(0, internal.integrations.deliverCarWebhook, {
      issueId,
      eventType: "created",
    });
    return issueId;
  },
});

// ── Checklist item comments & activity log ───────────────────────────────────

async function insertActivityLog(
  ctx: any,
  item: { _id: any; checklistRunId: any; projectId: any },
  userId: string,
  body: string,
) {
  const authorName = await resolveAuthorName(ctx, userId);
  await ctx.db.insert("checklistItemComments", {
    projectId: item.projectId,
    checklistRunId: item.checklistRunId,
    checklistItemId: item._id,
    userId,
    authorName,
    body,
    commentType: "activity",
    createdAt: new Date().toISOString(),
  });
}

export const listCommentsByRun = query({
  args: { checklistRunId: v.id("auditChecklistRuns") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.checklistRunId);
    if (!run) return [];
    await requireProjectAccess(ctx, run.projectId);
    const rows = await ctx.db
      .query("checklistItemComments")
      .withIndex("by_checklistRunId", (q) => q.eq("checklistRunId", args.checklistRunId))
      .collect();
    rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return rows;
  },
});

export const addItemComment = mutation({
  args: {
    checklistItemId: v.id("auditChecklistItems"),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const body = args.body.trim();
    if (!body) throw new ConvexError("Comment cannot be empty");
    const item = await ctx.db.get(args.checklistItemId);
    if (!item) throw new ConvexError("Checklist item not found");
    const userId = await requireProjectOwner(ctx, item.projectId);
    const authorName = await resolveAuthorName(ctx, userId);
    const now = new Date().toISOString();
    const commentId = await ctx.db.insert("checklistItemComments", {
      projectId: item.projectId,
      checklistRunId: item.checklistRunId,
      checklistItemId: args.checklistItemId,
      userId,
      authorName,
      body,
      commentType: "comment",
      createdAt: now,
    });
    await ctx.db.patch(item.projectId, { updatedAt: now });
    return commentId;
  },
});

export const deleteItemComment = mutation({
  args: { commentId: v.id("checklistItemComments") },
  handler: async (ctx, args) => {
    const comment = await ctx.db.get(args.commentId);
    if (!comment) throw new ConvexError("Comment not found");
    const userId = await requireAuth(ctx);
    await requireProjectOwner(ctx, comment.projectId);
    if (comment.userId !== userId) throw new ConvexError("You can only delete your own comments");
    await ctx.db.delete(args.commentId);
    return args.commentId;
  },
});

// ── Section management ────────────────────────────────────────────────────────

export const updateSectionOrder = mutation({
  args: {
    checklistRunId: v.id("auditChecklistRuns"),
    sectionOrder: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.checklistRunId);
    if (!run) throw new ConvexError("Checklist run not found");
    await requireProjectOwner(ctx, run.projectId);
    const now = new Date().toISOString();
    await ctx.db.patch(args.checklistRunId, { sectionOrder: args.sectionOrder, updatedAt: now });
    await ctx.db.patch(run.projectId, { updatedAt: now });
  },
});

export const renameSection = mutation({
  args: {
    checklistRunId: v.id("auditChecklistRuns"),
    oldName: v.string(),
    newName: v.string(),
  },
  handler: async (ctx, args) => {
    const newName = args.newName.trim();
    if (!newName || newName === args.oldName) return;
    const run = await ctx.db.get(args.checklistRunId);
    if (!run) throw new ConvexError("Checklist run not found");
    await requireProjectOwner(ctx, run.projectId);
    const now = new Date().toISOString();
    const items = await ctx.db
      .query("auditChecklistItems")
      .withIndex("by_checklistRunId", (q) => q.eq("checklistRunId", args.checklistRunId))
      .collect();
    for (const item of items) {
      if (item.section === args.oldName) {
        await ctx.db.patch(item._id, { section: newName, updatedAt: now });
      }
    }
    const currentOrder = run.sectionOrder ?? [];
    const newOrder = currentOrder.includes(args.oldName)
      ? currentOrder.map((s) => (s === args.oldName ? newName : s))
      : [...currentOrder, newName];
    await ctx.db.patch(args.checklistRunId, { sectionOrder: newOrder, updatedAt: now });
    await ctx.db.patch(run.projectId, { updatedAt: now });
  },
});

export const moveItemToSection = mutation({
  args: {
    checklistItemId: v.id("auditChecklistItems"),
    section: v.string(),
  },
  handler: async (ctx, args) => {
    const section = args.section.trim();
    if (!section) throw new ConvexError("Section name cannot be empty");
    const item = await ctx.db.get(args.checklistItemId);
    if (!item) throw new ConvexError("Checklist item not found");
    await requireProjectOwner(ctx, item.projectId);
    const now = new Date().toISOString();
    await ctx.db.patch(args.checklistItemId, { section, updatedAt: now });
    // Add section to run's sectionOrder if not already present
    const run = await ctx.db.get(item.checklistRunId);
    if (run) {
      const order = run.sectionOrder ?? [];
      if (!order.includes(section)) {
        await ctx.db.patch(item.checklistRunId, { sectionOrder: [...order, section], updatedAt: now });
      }
    }
    await ctx.db.patch(item.projectId, { updatedAt: now });
  },
});

// ── Evidence files ────────────────────────────────────────────────────────────

export const generateEvidenceUploadUrl = mutation({
  handler: async (ctx) => {
    await requireAuth(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

export const saveEvidenceFile = mutation({
  args: {
    checklistItemId: v.id("auditChecklistItems"),
    storageId: v.id("_storage"),
    fileName: v.string(),
    fileType: v.string(),
    fileSize: v.optional(v.number()),
    caption: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.checklistItemId);
    if (!item) throw new ConvexError("Checklist item not found");
    const userId = await requireProjectOwner(ctx, item.projectId);
    await assertStorageUsableByTenant(ctx, { projectId: item.projectId }, args.storageId);
    const authorName = await resolveAuthorName(ctx, userId);
    const now = new Date().toISOString();
    const evidenceId = await ctx.db.insert("checklistItemEvidence", {
      projectId: item.projectId,
      checklistRunId: item.checklistRunId,
      checklistItemId: args.checklistItemId,
      userId,
      authorName,
      storageId: args.storageId,
      fileName: args.fileName,
      fileType: args.fileType,
      fileSize: args.fileSize,
      caption: args.caption?.trim() || undefined,
      createdAt: now,
    });
    await ctx.db.patch(item.projectId, { updatedAt: now });
    await insertActivityLog(ctx, item, userId, `Evidence attached: ${args.fileName}`);
    return evidenceId;
  },
});

export const deleteEvidenceFile = mutation({
  args: { evidenceId: v.id("checklistItemEvidence") },
  handler: async (ctx, args) => {
    const evidence = await ctx.db.get(args.evidenceId);
    if (!evidence) throw new ConvexError("Evidence not found");
    await requireProjectOwner(ctx, evidence.projectId);
    await ctx.storage.delete(evidence.storageId);
    await ctx.db.delete(args.evidenceId);
    await ctx.db.patch(evidence.projectId, { updatedAt: new Date().toISOString() });
    return args.evidenceId;
  },
});

export const listEvidenceByRun = query({
  args: { checklistRunId: v.id("auditChecklistRuns") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.checklistRunId);
    if (!run) return [];
    await requireProjectAccess(ctx, run.projectId);
    const rows = await ctx.db
      .query("checklistItemEvidence")
      .withIndex("by_checklistRunId", (q) => q.eq("checklistRunId", args.checklistRunId))
      .collect();
    rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return await Promise.all(
      rows.map(async (r) => ({
        ...r,
        url: await ctx.storage.getUrl(r.storageId),
      }))
    );
  },
});

export const updateItemRequiresEvidence = mutation({
  args: {
    checklistItemId: v.id("auditChecklistItems"),
    requiresEvidence: v.boolean(),
  },
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.checklistItemId);
    if (!item) throw new ConvexError("Checklist item not found");
    await requireProjectOwner(ctx, item.projectId);
    const now = new Date().toISOString();
    await ctx.db.patch(args.checklistItemId, { requiresEvidence: args.requiresEvidence, updatedAt: now });
    await ctx.db.patch(item.projectId, { updatedAt: now });
  },
});

// ── Approval workflow ─────────────────────────────────────────────────────────

export const setApprovalRequired = mutation({
  args: {
    checklistRunId: v.id("auditChecklistRuns"),
    approvalRequired: v.boolean(),
  },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.checklistRunId);
    if (!run) throw new ConvexError("Run not found");
    await requireProjectOwner(ctx, run.projectId);
    await ctx.db.patch(args.checklistRunId, {
      approvalRequired: args.approvalRequired,
      updatedAt: new Date().toISOString(),
    });
  },
});

export const requestApproval = mutation({
  args: { checklistRunId: v.id("auditChecklistRuns") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.checklistRunId);
    if (!run) throw new ConvexError("Run not found");
    await requireProjectOwner(ctx, run.projectId);
    await ctx.db.patch(args.checklistRunId, {
      approvalStatus: "pending",
      approvalRequestedAt: new Date().toISOString(),
      approvalResolvedAt: undefined,
      approvalResolvedBy: undefined,
      approvalResolvedByName: undefined,
      approvalNote: undefined,
      updatedAt: new Date().toISOString(),
    });
  },
});

export const resolveApproval = mutation({
  args: {
    checklistRunId: v.id("auditChecklistRuns"),
    decision: v.union(v.literal("approved"), v.literal("rejected")),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.checklistRunId);
    if (!run) throw new ConvexError("Run not found");
    const userId = await requireProjectOwner(ctx, run.projectId);
    const resolvedByName = await resolveAuthorName(ctx, userId);
    await ctx.db.patch(args.checklistRunId, {
      approvalStatus: args.decision,
      approvalResolvedAt: new Date().toISOString(),
      approvalResolvedBy: userId,
      approvalResolvedByName: resolvedByName,
      approvalNote: args.note?.trim() || undefined,
      updatedAt: new Date().toISOString(),
    });
  },
});

// ── Conditional logic ─────────────────────────────────────────────────────────

export const setItemCondition = mutation({
  args: {
    checklistItemId: v.id("auditChecklistItems"),
    conditionItemId: v.optional(v.id("auditChecklistItems")),
    conditionValue: v.optional(v.union(v.literal("pass"), v.literal("fail"), v.literal("na"))),
  },
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.checklistItemId);
    if (!item) throw new ConvexError("Item not found");
    await requireProjectOwner(ctx, item.projectId);
    await assertInProject(ctx, item.projectId, args.conditionItemId, "Condition item");
    await ctx.db.patch(args.checklistItemId, {
      conditionItemId: args.conditionItemId,
      conditionValue: args.conditionValue,
      updatedAt: new Date().toISOString(),
    });
  },
});
