import { action, query, mutation } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import { api, internal } from "./_generated/api";
import { ConvexError, v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireLogbookEnabled, requireProjectAccess, requireCompanyOrDelegatedSupportAccess, isLocalReferenceCategory, isStandardsReferenceCategory } from "./_helpers";
import { normalizeText } from "./_textUtils";
import { decideLocalFolderRefAction } from "./lib/localFolderRefDedupe";
import { assertStorageUsableByTenant } from "./lib/tenantScope";

function isLogbookDisabledError(error: unknown): boolean {
  return error instanceof Error && error.message === "Logbook module disabled";
}

/**
 * Bump the project's monotonic search-index version (and refresh updatedAt).
 * Call from any mutation that changes what the search index would contain so the
 * Drive-hosted index can detect staleness via documents.searchIndexState with a
 * single project-row read. Idempotent-safe: a missing project is a no-op.
 */
export async function bumpSearchIndexVersion(
  ctx: MutationCtx,
  projectId: Id<"projects">,
): Promise<void> {
  const project = await ctx.db.get(projectId);
  if (!project) return;
  // `as any`: the generated dataModel only learns about searchIndexVersion after
  // codegen (next `convex dev`/`deploy`); the schema field above is authoritative.
  const current = ((project as any).searchIndexVersion ?? 0) as number;
  await ctx.db.patch(projectId, {
    searchIndexVersion: current + 1,
    updatedAt: new Date().toISOString(),
  } as any);
}

/**
 * Current search-index version for a project. The only Convex read a search on a
 * fresh index performs: one small project row, no document rows.
 */
export const searchIndexState = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await requireProjectAccess(ctx, args.projectId);
    const project = await ctx.db.get(args.projectId);
    return { version: ((project as any)?.searchIndexVersion ?? 0) as number };
  },
});

/** Stay under Convex's 16 MiB per-function read ceiling even when a page of rows still carries inline extractedText. */
const INDEX_META_MAX_BYTES_READ = 8 * 1024 * 1024;
/** Cap rows per page so linking thousands of folder-ref manuals cannot scan the whole table in one query. */
const INDEX_META_MAX_ROWS_READ = 128;

function toIndexMeta(d: Doc<"documents">) {
  return {
    _id: d._id,
    name: d.name,
    source: d.source,
    path: d.path,
    mimeType: d.mimeType,
    category: d.category,
    storageId: d.storageId,
    contentHash: d.contentHash,
    extractedAt: d.extractedAt,
    // True when Convex holds a resolvable text copy (inline or overflow storage).
    // Such docs are owned + searched by the Convex documentChunks index, so the
    // Drive index skips them to avoid double-embedding. Only no-copy external
    // references (no Convex text) are indexed on Drive.
    hasConvexText: !!(
      (d.extractedText && d.extractedText.trim().length > 0) ||
      d.extractedTextStorageId
    ),
  };
}

/**
 * Lightweight per-document metadata for incremental index rebuilds — only the
 * fields the Drive index builder needs (no extractedText in the result).
 *
 * Cursor-paginated: `.collect()` of every document row reads inline
 * `extractedText` and blows past Convex's 16 MiB / 32k-document limits once a
 * project has a large linked-manuals library. Callers must walk pages until
 * `isDone`. Honors the same logbook gating as listByProject.
 */
export const listIndexMetaByProject = query({
  args: {
    projectId: v.id("projects"),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    await requireProjectAccess(ctx, args.projectId);
    const result = await ctx.db
      .query("documents")
      .withIndex("by_projectId", (q) => q.eq("projectId", args.projectId))
      .paginate({
        ...args.paginationOpts,
        maximumBytesRead: Math.min(
          args.paginationOpts.maximumBytesRead ?? INDEX_META_MAX_BYTES_READ,
          INDEX_META_MAX_BYTES_READ,
        ),
        maximumRowsRead: Math.min(
          args.paginationOpts.maximumRowsRead ?? INDEX_META_MAX_ROWS_READ,
          INDEX_META_MAX_ROWS_READ,
        ),
      });
    let logbookAllowed = true;
    try {
      await requireLogbookEnabled(ctx);
    } catch (error) {
      if (isLogbookDisabledError(error)) logbookAllowed = false;
      else throw error;
    }
    const visible = logbookAllowed
      ? result.page
      : result.page.filter((d) => d.category !== "logbook");
    return { ...result, page: visible.map(toIndexMeta) };
  },
});

export const listByProject = query({
  args: {
    projectId: v.id("projects"),
    category: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireProjectAccess(ctx, args.projectId);
    if (args.category) {
      if (args.category === "logbook") {
        await requireLogbookEnabled(ctx);
      }
      return await ctx.db
        .query("documents")
        .withIndex("by_projectId_category", (q) =>
          q.eq("projectId", args.projectId).eq("category", args.category!)
        )
        .collect();
    }
    const docs = await ctx.db
      .query("documents")
      .withIndex("by_projectId", (q) => q.eq("projectId", args.projectId))
      .collect();
    try {
      await requireLogbookEnabled(ctx);
      return docs;
    } catch (error) {
      if (isLogbookDisabledError(error)) {
        return docs.filter((doc) => doc.category !== "logbook");
      }
      throw error;
    }
  },
});

export const listByProjectAndFolder = query({
  args: {
    projectId: v.id("projects"),
    category: v.optional(v.string()),
    folderId: v.optional(v.union(v.id("libraryFolders"), v.null())),
  },
  handler: async (ctx, args) => {
    await requireProjectAccess(ctx, args.projectId);
    let docs = await ctx.db
      .query("documents")
      .withIndex("by_projectId", (q) => q.eq("projectId", args.projectId))
      .collect();
    if (args.category) docs = docs.filter((doc) => doc.category === args.category);
    if (args.folderId !== undefined) {
      docs = args.folderId === null ? docs.filter((doc) => !doc.folderId) : docs.filter((doc) => doc.folderId === args.folderId);
    }
    return docs;
  },
});

/**
 * Cursor-paginated variant of listByProject for human-scrolled document lists
 * (e.g. ManualManagement) so a project with thousands of linked docs reads only a
 * page at a time instead of every row. Returns the native Convex paginate shape
 * ({ page, isDone, continueCursor }) for use with usePaginatedQuery. Full-array
 * consumers keep using listByProject — they genuinely need every row.
 */
export const pageByProject = query({
  args: {
    projectId: v.id("projects"),
    category: v.optional(v.string()),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    await requireProjectAccess(ctx, args.projectId);
    if (args.category) {
      if (args.category === "logbook") {
        await requireLogbookEnabled(ctx);
      }
      return await ctx.db
        .query("documents")
        .withIndex("by_projectId_category", (q) =>
          q.eq("projectId", args.projectId).eq("category", args.category!),
        )
        .order("desc")
        .paginate(args.paginationOpts);
    }
    const result = await ctx.db
      .query("documents")
      .withIndex("by_projectId", (q) => q.eq("projectId", args.projectId))
      .order("desc")
      .paginate(args.paginationOpts);
    try {
      await requireLogbookEnabled(ctx);
      return result;
    } catch (error) {
      if (isLogbookDisabledError(error)) {
        return { ...result, page: result.page.filter((doc) => doc.category !== "logbook") };
      }
      throw error;
    }
  },
});

export const listByCompany = query({
  args: {
    companyId: v.id("companies"),
    category: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireCompanyOrDelegatedSupportAccess(ctx, args.companyId);
    const projects = await ctx.db
      .query("projects")
      .withIndex("by_companyId", (q) => q.eq("companyId", args.companyId))
      .collect();

    let logbookAllowed = true;
    if (!args.category || args.category !== "logbook") {
      try {
        await requireLogbookEnabled(ctx);
      } catch (error) {
        if (isLogbookDisabledError(error)) {
          logbookAllowed = false;
        } else {
          throw error;
        }
      }
    }

    const out: Array<Doc<"documents"> & { projectName: string }> = [];

    for (const project of projects) {
      let docs;
      if (args.category) {
        if (args.category === "logbook") {
          await requireLogbookEnabled(ctx);
        }
        docs = await ctx.db
          .query("documents")
          .withIndex("by_projectId_category", (q) =>
            q.eq("projectId", project._id).eq("category", args.category!),
          )
          .collect();
      } else {
        docs = await ctx.db
          .query("documents")
          .withIndex("by_projectId", (q) => q.eq("projectId", project._id))
          .collect();
        if (!logbookAllowed) {
          docs = docs.filter((doc) => doc.category !== "logbook");
        }
      }
      for (const doc of docs) {
        out.push({ ...doc, projectName: project.name });
      }
    }
    return out;
  },
});

export const get = query({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) return null;
    await requireProjectAccess(ctx, doc.projectId);
    return doc;
  },
});

/** Download URL for the original binary (any project member with document access). */
export const getFileUrl = query({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc?.storageId) return null;
    await requireProjectAccess(ctx, doc.projectId);
    return await ctx.storage.getUrl(doc.storageId);
  },
});

export const getExtractedTextOverflowUrl = query({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc?.extractedTextStorageId) return null;
    await requireProjectAccess(ctx, doc.projectId);
    return await ctx.storage.getUrl(doc.extractedTextStorageId);
  },
});

/**
 * Inline extracted text for one document, fetched on demand (e.g. at DCT
 * document-check run start) so list views can subscribe to metadata-only
 * queries instead of shipping every manual's text on page load.
 */
export const getExtractedTextById = query({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) return null;
    await requireProjectAccess(ctx, doc.projectId);
    return doc.extractedText ?? null;
  },
});

const TEXT_SLICE_DEFAULT_PADDING = 1500;
const TEXT_SLICE_MAX_PADDING = 4000;

/**
 * Resolve a cited chunk span back into highlightable text: the span itself plus
 * surrounding context. Offsets are interpreted against the SAME normalized text
 * that documentChunks.indexDocument chunked (see _textUtils.normalizeText), so a
 * chunk's stored startChar/endChar highlight exactly the indexed passage.
 * Action (not query) because overflow text lives in storage and must be fetched.
 */
export const getTextSlice = action({
  args: {
    documentId: v.id("documents"),
    startChar: v.number(),
    endChar: v.number(),
    padding: v.optional(v.number()),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    docName: string;
    category: string;
    before: string;
    span: string;
    after: string;
    sliceStart: number;
    sliceEnd: number;
    textLength: number;
  } | null> => {
    // api.documents.get enforces project access for the caller.
    const doc = await ctx.runQuery(api.documents.get, { documentId: args.documentId });
    if (!doc) return null;

    let fullText = (doc.extractedText || "").trim();
    if (doc.extractedTextStorageId) {
      try {
        const url = await ctx.storage.getUrl(doc.extractedTextStorageId);
        if (url) {
          const response = await fetch(url);
          if (response.ok) {
            const storageText = (await response.text()).trim();
            if (storageText) fullText = storageText;
          }
        }
      } catch {
        // Fall back to inline text.
      }
    }
    const text = normalizeText(fullText);
    if (!text) return null;

    const padding = Math.max(0, Math.min(args.padding ?? TEXT_SLICE_DEFAULT_PADDING, TEXT_SLICE_MAX_PADDING));
    const start = Math.max(0, Math.min(Math.floor(args.startChar), text.length));
    const end = Math.max(start, Math.min(Math.floor(args.endChar), text.length));
    const sliceStart = Math.max(0, start - padding);
    const sliceEnd = Math.min(text.length, end + padding);

    return {
      docName: doc.name,
      category: doc.category,
      before: text.slice(sliceStart, start),
      span: text.slice(start, end),
      after: text.slice(end, sliceEnd),
      sliceStart,
      sliceEnd,
      textLength: text.length,
    };
  },
});

export const findByContentHash = query({
  args: {
    projectId: v.id("projects"),
    contentHash: v.string(),
  },
  handler: async (ctx, args) => {
    await requireProjectAccess(ctx, args.projectId);
    const existing = await ctx.db
      .query("documents")
      .withIndex("by_projectId_contentHash", (q) =>
        q.eq("projectId", args.projectId).eq("contentHash", args.contentHash),
      )
      .first();
    return existing ? { documentId: existing._id, name: existing.name } : null;
  },
});

export const add = mutation({
  args: {
    projectId: v.id("projects"),
    folderId: v.optional(v.id("libraryFolders")),
    category: v.string(),
    documentType: v.optional(v.string()),
    name: v.string(),
    path: v.string(),
    source: v.string(),
    mimeType: v.optional(v.string()),
    size: v.optional(v.number()),
    extractedText: v.optional(v.string()),
    extractionMeta: v.optional(v.object({
      backend: v.string(),
      confidence: v.optional(v.number()),
    })),
    storageId: v.optional(v.id("_storage")),
    extractedTextStorageId: v.optional(v.id("_storage")),
    contentHash: v.optional(v.string()),
    documentSourceId: v.optional(v.id("documentSources")),
    extractedAt: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await requireProjectAccess(ctx, args.projectId);
    // Checked before anything below attaches or deletes these blobs.
    await assertStorageUsableByTenant(ctx, { projectId: args.projectId }, args.storageId);
    await assertStorageUsableByTenant(ctx, { projectId: args.projectId }, args.extractedTextStorageId);
    if (args.category === "logbook") {
      await requireLogbookEnabled(ctx);
    }
    // Copyrighted material (manufacturer manuals + compliance standards) is referenced
    // from a customer source — never persist a copy. Strip any text/bytes the client
    // may have sent and drop blobs. Exception: a company an AeroGap admin has explicitly
    // opted in (allowManufacturerDocStorage for manuals; allowStandardsStorage for
    // standards) stores full copies as before.
    const localRef = isLocalReferenceCategory(args.category);
    if (localRef) {
      const project = await ctx.db.get(args.projectId);
      const companyId = project?.companyId;
      const policy = companyId
        ? await ctx.db
            .query("companyFeaturePolicies")
            .withIndex("by_companyId", (q) => q.eq("companyId", companyId))
            .unique()
        : null;
      const storageEnabled = isStandardsReferenceCategory(args.category)
        ? policy?.allowStandardsStorage === true
        : policy?.allowManufacturerDocStorage === true;
      if (!storageEnabled) {
        if (args.storageId) await ctx.storage.delete(args.storageId);
        if (args.extractedTextStorageId) await ctx.storage.delete(args.extractedTextStorageId);
        args.extractedText = undefined;
        args.extractionMeta = undefined;
        args.storageId = undefined;
        args.extractedTextStorageId = undefined;
      }
    }
    if (args.folderId) {
      const project = await ctx.db.get(args.projectId);
      const folder = await ctx.db.get(args.folderId);
      if (!project?.companyId || !folder || folder.companyId !== project.companyId) {
        throw new ConvexError("Folder does not belong to this document's company");
      }
    }
    if (args.contentHash) {
      const existing = await ctx.db
        .query("documents")
        .withIndex("by_projectId_contentHash", (q) =>
          q.eq("projectId", args.projectId).eq("contentHash", args.contentHash!),
        )
        .first();
      if (existing) {
        // Duplicate content already stored for this project. The caller uploaded
        // its blobs to storage before calling add(); since we're reusing the
        // existing row, those uploads are orphaned — delete them so dedup doesn't
        // leak storage. (Skip any blob the existing row happens to reference.)
        if (args.storageId && args.storageId !== existing.storageId) {
          await ctx.storage.delete(args.storageId);
        }
        if (
          args.extractedTextStorageId &&
          args.extractedTextStorageId !== existing.extractedTextStorageId
        ) {
          await ctx.storage.delete(args.extractedTextStorageId);
        }
        return existing._id;
      }
    }
    await ctx.db.patch(args.projectId, { updatedAt: new Date().toISOString() });
    const documentId = await ctx.db.insert("documents", {
      projectId: args.projectId,
      userId,
      folderId: args.folderId,
      category: args.category,
      documentType: args.documentType,
      name: args.name,
      path: args.path,
      source: args.source,
      mimeType: args.mimeType,
      size: args.size,
      extractedText: args.extractedText,
      extractionMeta: args.extractionMeta,
      storageId: args.storageId,
      extractedTextStorageId: args.extractedTextStorageId,
      contentHash: args.contentHash,
      documentSourceId: args.documentSourceId,
      extractedAt: args.extractedAt,
    });
    if (args.extractedText?.trim().length || args.extractedTextStorageId) {
      await ctx.scheduler.runAfter(0, internal.documentChunks.indexDocument, { documentId });
    }
    await bumpSearchIndexVersion(ctx, args.projectId);
    return documentId;
  },
});

const localFolderRefItem = v.object({
  relativePath: v.string(),
  name: v.string(),
  size: v.number(),
  contentHash: v.string(),
  mimeType: v.optional(v.string()),
  publicationType: v.union(
    v.literal("maintenance_manual"),
    v.literal("parts_catalog"),
    v.literal("wiring_diagram"),
    v.literal("logbook_scan"),
    v.literal("other"),
  ),
  title: v.string(),
  /** Folder path segments under the company library (from relativePath dirs). */
  folderSegments: v.optional(v.array(v.string())),
});

/**
 * Register a batch of no-copy local folder references (metadata only). Used by
 * "Link manuals folder" so thousands of files become Convex rows without one
 * round-trip per file. Never stores bytes or extracted text.
 */
export const registerLocalFolderRefs = mutation({
  args: {
    companyId: v.id("companies"),
    projectId: v.id("projects"),
    makeModel: v.optional(v.string()),
    manufacturer: v.optional(v.string()),
    aircraftIds: v.optional(v.array(v.id("aircraftAssets"))),
    aircraftTypeIds: v.optional(v.array(v.id("aircraftTypes"))),
    /** When preserve-structure is off, all new pubs land in this folder (or root). */
    defaultFolderId: v.optional(v.id("libraryFolders")),
    preserveFolderStructure: v.boolean(),
    items: v.array(localFolderRefItem),
  },
  handler: async (ctx, args) => {
    if (args.items.length === 0) {
      return { added: 0, updated: 0, skippedDuplicate: 0, documentIds: [] as Id<"documents">[] };
    }
    if (args.items.length > 100) {
      throw new ConvexError("registerLocalFolderRefs accepts at most 100 items per call");
    }

    const userId = await requireCompanyOrDelegatedSupportAccess(ctx, args.companyId);
    await requireProjectAccess(ctx, args.projectId);
    const project = await ctx.db.get(args.projectId);
    if (!project || project.companyId !== args.companyId) {
      throw new ConvexError("Project must belong to the same company");
    }

    if (args.defaultFolderId) {
      const folder = await ctx.db.get(args.defaultFolderId);
      if (!folder || folder.companyId !== args.companyId) {
        throw new ConvexError("Folder does not belong to this company");
      }
    }

    if (args.aircraftIds?.length) {
      for (const aid of args.aircraftIds) {
        const ac = await ctx.db.get(aid);
        if (!ac || ac.projectId !== args.projectId) {
          throw new ConvexError("Each linked aircraft must belong to the same project");
        }
      }
    }
    if (args.aircraftTypeIds?.length) {
      for (const tid of args.aircraftTypeIds) {
        const row = await ctx.db.get(tid);
        if (!row || row.projectId !== args.projectId) {
          throw new ConvexError("Each linked aircraft type must belong to the same project");
        }
      }
    }

    // Dedup + folder cache must stay O(batch), not O(library). Full .collect() of
    // technicalPublications / libraryFolders blows past Convex read limits once a
    // company already has thousands of linked manuals.
    const folderKey = (parentId: string | undefined, name: string) =>
      `${parentId ?? ""}|${name.trim().replace(/\s+/g, " ").toLowerCase()}`;
    const folderIds = new Map<string, Id<"libraryFolders">>();
    /** Titles / stems seen in this mutation (and known hits) — not the whole company. */
    const existingTitles = new Set<string>();
    /** Paths already handled in this batch (local source). */
    const seenLocalPaths = new Set<string>();

    const findChildFolder = async (
      parentId: Id<"libraryFolders"> | undefined,
      name: string,
    ): Promise<Id<"libraryFolders"> | undefined> => {
      const key = folderKey(parentId, name);
      const cached = folderIds.get(key);
      if (cached) return cached;
      const normalized = name.trim().replace(/\s+/g, " ").toLowerCase();
      // Root folders use undefined parentFolderId; index eq(undefined) matches those rows.
      const siblings = await ctx.db
        .query("libraryFolders")
        .withIndex("by_companyId_parent", (q) =>
          q.eq("companyId", args.companyId).eq("parentFolderId", parentId),
        )
        .collect();
      for (const row of siblings) {
        folderIds.set(folderKey(row.parentFolderId, row.name), row._id);
      }
      return folderIds.get(key) ??
        siblings.find(
          (row) => row.name.trim().replace(/\s+/g, " ").toLowerCase() === normalized,
        )?._id;
    };

    const ensureFolderPath = async (
      segments: string[],
    ): Promise<Id<"libraryFolders"> | undefined> => {
      if (segments.length === 0) return undefined;
      let parentId: Id<"libraryFolders"> | undefined;
      const now = new Date().toISOString();
      for (const raw of segments) {
        const name = raw.trim();
        if (!name) continue;
        const existing = await findChildFolder(parentId, name);
        if (existing) {
          parentId = existing;
          continue;
        }
        const id = await ctx.db.insert("libraryFolders", {
          companyId: args.companyId,
          parentFolderId: parentId,
          name,
          createdBy: userId,
          createdAt: now,
          updatedAt: now,
        });
        folderIds.set(folderKey(parentId, name), id);
        parentId = id;
      }
      return parentId;
    };

    const now = new Date().toISOString();
    let added = 0;
    let updated = 0;
    let skippedDuplicate = 0;
    const documentIds: Id<"documents">[] = [];

    for (const item of args.items) {
      const titleNorm = item.title.toLowerCase().replace(/\s+/g, " ").trim();
      const stemNorm = item.name
        .replace(/\.[^/.]+$/, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
      if (existingTitles.has(titleNorm) || (stemNorm && existingTitles.has(stemNorm))) {
        skippedDuplicate += 1;
        continue;
      }

      // Path-first dedupe for local refs. Mtime used to live in contentHash, so
      // hash-only skips could miss an existing path and insert duplicates.
      // Do not use search indexes here: reading/writing by_title / by_name during
      // bulk link races Convex's search flusher and surfaces as OCC errors.
      const byPath = await ctx.db
        .query("documents")
        .withIndex("by_projectId_source_path", (q) =>
          q.eq("projectId", args.projectId).eq("source", "local").eq("path", item.relativePath),
        )
        .first();
      if (byPath || seenLocalPaths.has(item.relativePath)) {
        const decision = byPath
          ? decideLocalFolderRefAction(byPath, {
              contentHash: item.contentHash,
              size: item.size,
            })
          : "skip";
        if (decision === "update" && byPath) {
          await ctx.db.patch(byPath._id, {
            size: item.size,
            contentHash: item.contentHash,
            mimeType: item.mimeType ?? byPath.mimeType,
            extractedAt: now,
          });
          updated += 1;
          documentIds.push(byPath._id);
        } else {
          skippedDuplicate += 1;
        }
        seenLocalPaths.add(item.relativePath);
        existingTitles.add(titleNorm);
        if (stemNorm) existingTitles.add(stemNorm);
        continue;
      }

      if (item.contentHash) {
        const byHash = await ctx.db
          .query("documents")
          .withIndex("by_projectId_contentHash", (q) =>
            q.eq("projectId", args.projectId).eq("contentHash", item.contentHash),
          )
          .first();
        if (byHash) {
          skippedDuplicate += 1;
          existingTitles.add(titleNorm);
          if (stemNorm) existingTitles.add(stemNorm);
          continue;
        }
      }

      const category =
        item.publicationType === "other" ? "uploaded" : item.publicationType;

      let folderId: Id<"libraryFolders"> | undefined;
      if (args.preserveFolderStructure && item.folderSegments?.length) {
        folderId = await ensureFolderPath(item.folderSegments);
      } else if (args.defaultFolderId) {
        folderId = args.defaultFolderId;
      }

      const documentId = await ctx.db.insert("documents", {
        projectId: args.projectId,
        userId,
        folderId,
        category,
        name: item.name,
        path: item.relativePath,
        source: "local",
        mimeType: item.mimeType,
        size: item.size,
        contentHash: item.contentHash,
        extractedAt: now,
      });

      await ctx.db.insert("technicalPublications", {
        companyId: args.companyId,
        projectId: args.projectId,
        documentId,
        title: item.title,
        publicationType: item.publicationType,
        makeModel: args.makeModel,
        manufacturer: args.manufacturer,
        aircraftIds: args.aircraftIds,
        aircraftTypeIds: args.aircraftTypeIds,
        uploadedBy: userId,
        folderId,
        createdAt: now,
        updatedAt: now,
      });

      existingTitles.add(titleNorm);
      if (stemNorm) existingTitles.add(stemNorm);
      seenLocalPaths.add(item.relativePath);
      documentIds.push(documentId);
      added += 1;
    }

    if (added > 0 || updated > 0) {
      await bumpSearchIndexVersion(ctx, args.projectId);
    }

    return { added, updated, skippedDuplicate, documentIds };
  },
});

export const remove = mutation({
  args: { documentId: v.id("documents") },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) throw new ConvexError("Document not found");
    await requireProjectAccess(ctx, doc.projectId);
    if (doc.category === "logbook") {
      await requireLogbookEnabled(ctx);
    }
    if (doc.storageId) {
      await ctx.storage.delete(doc.storageId);
    }
    if (doc.extractedTextStorageId) {
      await ctx.storage.delete(doc.extractedTextStorageId);
    }
    await ctx.scheduler.runAfter(0, internal.documentChunks.clearForDocument, { documentId: args.documentId });
    await ctx.db.delete(args.documentId);
    await bumpSearchIndexVersion(ctx, doc.projectId);
  },
});

export const updateExtractedText = mutation({
  args: {
    documentId: v.id("documents"),
    extractedText: v.string(),
    extractedAt: v.string(),
    mimeType: v.optional(v.string()),
    size: v.optional(v.number()),
    extractionMeta: v.optional(v.object({
      backend: v.string(),
      confidence: v.optional(v.number()),
    })),
    extractedTextStorageId: v.optional(v.union(v.id("_storage"), v.null())),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) throw new ConvexError("Document not found");
    await requireProjectAccess(ctx, doc.projectId);
    if (isLocalReferenceCategory(doc.category)) {
      throw new ConvexError("Cannot store extracted text for manufacturer-reference documents (referenced from source).");
    }
    if (doc.category === "logbook") {
      await requireLogbookEnabled(ctx);
    }
    await assertStorageUsableByTenant(ctx, { projectId: doc.projectId }, args.extractedTextStorageId);
    const prevOverflow = doc.extractedTextStorageId;
    const patch: Record<string, unknown> = {
      extractedText: args.extractedText,
      extractedAt: args.extractedAt,
      mimeType: args.mimeType ?? doc.mimeType,
      size: args.size ?? doc.size,
      extractionMeta: args.extractionMeta ?? (doc as any).extractionMeta,
    };
    if (args.extractedTextStorageId !== undefined) {
      if (args.extractedTextStorageId === null) {
        if (prevOverflow) await ctx.storage.delete(prevOverflow);
        patch.extractedTextStorageId = undefined;
      } else {
        if (prevOverflow && prevOverflow !== args.extractedTextStorageId) {
          await ctx.storage.delete(prevOverflow);
        }
        patch.extractedTextStorageId = args.extractedTextStorageId;
      }
    }
    await ctx.db.patch(args.documentId, patch as any);
    await ctx.scheduler.runAfter(0, internal.documentChunks.indexDocument, { documentId: args.documentId });
    await bumpSearchIndexVersion(ctx, doc.projectId);
    return args.documentId;
  },
});

/** Attach or replace the original binary file in storage (e.g. retry after failed upload). */
export const updateBinaryStorage = mutation({
  args: {
    documentId: v.id("documents"),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) throw new ConvexError("Document not found");
    await requireProjectAccess(ctx, doc.projectId);
    await assertStorageUsableByTenant(ctx, { projectId: doc.projectId }, args.storageId);
    if (isLocalReferenceCategory(doc.category)) {
      await ctx.storage.delete(args.storageId);
      throw new ConvexError("Cannot store binary for manufacturer-reference documents (referenced from source).");
    }
    if (doc.category === "logbook") {
      await requireLogbookEnabled(ctx);
    }
    const prev = doc.storageId;
    if (prev && prev !== args.storageId) {
      await ctx.storage.delete(prev);
    }
    await ctx.db.patch(args.documentId, { storageId: args.storageId });
    await ctx.db.patch(doc.projectId, { updatedAt: new Date().toISOString() });
    return args.documentId;
  },
});

export const updateCategory = mutation({
  args: {
    documentId: v.id("documents"),
    category: v.string(),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) throw new ConvexError("Document not found");
    await requireProjectAccess(ctx, doc.projectId);
    if (doc.category === "logbook" || args.category === "logbook") {
      await requireLogbookEnabled(ctx);
    }
    if (doc.category === args.category) return args.documentId;
    // Reclassifying into a manufacturer-reference category: purge any persisted copy.
    if (isLocalReferenceCategory(args.category)) {
      if (doc.storageId) await ctx.storage.delete(doc.storageId);
      if (doc.extractedTextStorageId) await ctx.storage.delete(doc.extractedTextStorageId);
      await ctx.scheduler.runAfter(0, internal.documentChunks.clearForDocument, { documentId: args.documentId });
      await ctx.db.patch(args.documentId, {
        category: args.category,
        extractedText: undefined,
        extractionMeta: undefined,
        storageId: undefined,
        extractedTextStorageId: undefined,
      });
      await bumpSearchIndexVersion(ctx, doc.projectId);
      return args.documentId;
    }
    await ctx.db.patch(args.documentId, { category: args.category });
    await ctx.scheduler.runAfter(0, internal.documentChunks.indexDocument, {
      documentId: args.documentId,
    });
    await bumpSearchIndexVersion(ctx, doc.projectId);
    return args.documentId;
  },
});

export const moveToFolder = mutation({
  args: {
    documentId: v.id("documents"),
    folderId: v.optional(v.union(v.id("libraryFolders"), v.null())),
  },
  handler: async (ctx, args) => {
    const doc = await ctx.db.get(args.documentId);
    if (!doc) throw new ConvexError("Document not found");
    await requireProjectAccess(ctx, doc.projectId);
    if (args.folderId !== undefined && args.folderId !== null) {
      const project = await ctx.db.get(doc.projectId);
      const folder = await ctx.db.get(args.folderId);
      if (!project?.companyId || !folder || folder.companyId !== project.companyId) {
        throw new ConvexError("Folder does not belong to this document's company");
      }
    }
    await ctx.db.patch(args.documentId, {
      folderId: args.folderId === null ? undefined : args.folderId,
    });
    await ctx.db.patch(doc.projectId, { updatedAt: new Date().toISOString() });
    return args.documentId;
  },
});

export const clear = mutation({
  args: {
    projectId: v.id("projects"),
    category: v.string(),
  },
  handler: async (ctx, args) => {
    await requireProjectAccess(ctx, args.projectId);
    if (args.category === "logbook") {
      await requireLogbookEnabled(ctx);
    }
    const docs = await ctx.db
      .query("documents")
      .withIndex("by_projectId_category", (q) =>
        q.eq("projectId", args.projectId).eq("category", args.category)
      )
      .collect();
    for (const doc of docs) {
      if (doc.storageId) {
        await ctx.storage.delete(doc.storageId);
      }
      if (doc.extractedTextStorageId) {
        await ctx.storage.delete(doc.extractedTextStorageId);
      }
      await ctx.scheduler.runAfter(0, internal.documentChunks.clearForDocument, { documentId: doc._id });
      await ctx.db.delete(doc._id);
    }
    await bumpSearchIndexVersion(ctx, args.projectId);
  },
});
