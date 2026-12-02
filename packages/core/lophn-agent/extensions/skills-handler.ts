import { dirname, relative, resolve } from "node:path";
import { err, ok, type Result } from "../../../base/mod.ts";
import {
  type AgentWorkspace,
  skillDocumentFileSchema,
  skillDocumentRead,
  skillDocumentSave,
  skillsRead,
  workspaceOfKey,
} from "../../../protocol/lophn-agent/mod.ts";
import type {
  CommandDefinition,
  Input,
  ReadDefinition,
} from "../../../protocol/server/mod.ts";
import {
  type ProjectLayer,
  parseProjectExtensions,
  workspaceSkillsOf,
} from "./project-settings.ts";
import {
  discoverSkills,
  isSharedCompanion,
  joinPath,
  parseSkillFrontmatter,
  SKILL_BODY_MAX_BYTES,
  SKILL_MANIFEST,
  type SkillEntry,
  type SkillFiles,
  type SkillListing,
  type SkillSources,
} from "./skills.ts";
import {
  dataRootOf,
  fileHash,
  type ReadSql,
  type WorkspaceFiles,
} from "./workspace-store.ts";

type SkillsReadLookups = {
  skillSources(): Omit<SkillSources, "workspaceData" | "workspace">;
  skillsOff(): readonly string[];
  workspaceExists(workspace: AgentWorkspace): boolean;
  sourceFolder(workspace: AgentWorkspace): string | null;
};

type SkillsReadDeps = {
  projectLayer: ProjectLayer;
  files: WorkspaceFiles;
  skillFiles: SkillFiles;
  realPath(path: string): string;
  writeDocument(path: string, text: string): void;
  lookups(sql: ReadSql): SkillsReadLookups;
  dataRoot?: string;
};

type Scope = {
  readonly sources: SkillSources;
  readonly off: readonly string[];
  readonly dataRoot: string | null;
  readonly sourceFolder: string | null;
};

function readScope(
  deps: SkillsReadDeps,
  sql: ReadSql,
  input: Input<typeof skillsRead>,
): Result<Scope> {
  const lookups = deps.lookups(sql);
  const sources = lookups.skillSources();
  const off = lookups.skillsOff();
  if (input.workspace === undefined) {
    const root = dataRootOf(sql, deps.dataRoot);
    return ok({
      sources,
      off,
      dataRoot: root.ok ? root.value : null,
      sourceFolder: null,
    });
  }

  const workspace = workspaceOfKey(input.workspace) as AgentWorkspace | null;
  if (workspace !== null && !lookups.workspaceExists(workspace)) {
    return err({ code: "not_found", message: `${workspace.kind} not found` });
  }
  const root = dataRootOf(sql, deps.dataRoot);
  if (!root.ok) return root;
  const sourceFolder =
    workspace === null ? null : lookups.sourceFolder(workspace);
  try {
    const text = deps.files.read(
      deps.projectLayer.extensionsFile(root.value, workspace),
    );
    const parsed = text === null ? null : parseProjectExtensions(text);
    return ok({
      sources: {
        ...sources,
        workspace: workspaceSkillsOf(
          deps.projectLayer,
          workspace,
          sourceFolder,
        ),
        workspaceData: deps.projectLayer.workspaceDataSkillsFolder(
          root.value,
          workspace,
        ),
      },
      off: parsed?.ok
        ? [...new Set([...off, ...parsed.value.skills_off])]
        : off,
      dataRoot: root.value,
      sourceFolder,
    });
  } catch {
    return err({
      code: "unavailable",
      message: "extensions file could not be read",
    });
  }
}

function listingOf(deps: SkillsReadDeps, scope: Scope): Result<SkillListing> {
  try {
    return ok(
      discoverSkills(deps.skillFiles, scope.sources, {
        kind: null,
        off: scope.off,
      }),
    );
  } catch {
    return err({ code: "unavailable", message: "skills could not be listed" });
  }
}

type Document = {
  readonly path: string;
  readonly text: string;
  readonly revision: string | null;
  readonly bundle: string;
};

function documentRevision(path: string, text: string): string {
  // A same-name skill can replace the previous source in the visible list.
  return fileHash(JSON.stringify([path, text]));
}

function documentRoot(entry: SkillEntry, scope: Scope): string | null {
  switch (entry.source) {
    case "project":
    case "app":
      return scope.sourceFolder;
    case "workspace-data":
      return scope.dataRoot;
    case "global": {
      const bundle = resolve(entry.bundle_path);
      const parent = dirname(bundle);
      if (
        scope.sources.personal !== null &&
        resolve(scope.sources.personal) === parent
      ) {
        return scope.dataRoot;
      }
      return (
        scope.sources.registered.findLast((path) => {
          const registered = resolve(path);
          return registered === bundle || registered === parent;
        }) ?? null
      );
    }
    default:
      return null;
  }
}

function readDocument(
  deps: SkillsReadDeps,
  sql: ReadSql,
  input: Input<typeof skillDocumentRead>,
): Result<Document> {
  const scope = readScope(deps, sql, input);
  if (!scope.ok) return scope;
  const listing = listingOf(deps, scope.value);
  if (!listing.ok) return listing;
  const entry = listing.value.entries.find(
    (row) => row.name === input.name && row.source === input.source,
  );
  if (entry === undefined) {
    return err({ code: "not_found", message: "skill could not be found" });
  }
  const bundle = entry.bundle_path;
  const writeRoot = documentRoot(entry, scope.value);
  const root = writeRoot ?? dirname(bundle);
  const path = joinPath(bundle, input.file);
  try {
    if (
      scope.value.sources.registered.includes(root) &&
      deps.skillFiles.kind(root) === "symlink"
    ) {
      return err({
        code: "forbidden",
        message: "skill folder follows a symbolic link",
      });
    }
    const kind = deps.skillFiles.kind(path);
    if (kind === "symlink") {
      return err({
        code: "forbidden",
        message: "skill file follows a symbolic link",
      });
    }
    if (kind !== "file") {
      return err({
        code: "not_found",
        message: "skill file could not be found",
      });
    }
    // Resolve from the configured root to catch links in intermediate folders.
    const resolvedPath = deps.realPath(path);
    if (resolvedPath !== resolve(deps.realPath(root), relative(root, path))) {
      return err({
        code: "forbidden",
        message: "skill file follows a symbolic link",
      });
    }
    const read = deps.skillFiles.read(resolvedPath, SKILL_BODY_MAX_BYTES);
    if (read === null) {
      return err({
        code: "not_found",
        message: "skill file could not be found",
      });
    }
    if (!read.complete) {
      return err({ code: "unavailable", message: "skill file exceeds 24 KiB" });
    }
    return ok({
      path: resolvedPath,
      text: read.text,
      revision:
        writeRoot === null ? null : documentRevision(resolvedPath, read.text),
      bundle,
    });
  } catch {
    return err({
      code: "unavailable",
      message: "skill file could not be read",
    });
  }
}

export function createSkillsRead(deps: SkillsReadDeps): {
  read: ReadDefinition<typeof skillsRead>;
  readDocument: ReadDefinition<typeof skillDocumentRead>;
  saveDocument: CommandDefinition<typeof skillDocumentSave>;
} {
  return {
    read: {
      route: skillsRead,
      handle(snapshot, _ctx, input) {
        const scope = readScope(deps, snapshot.sql, input);
        if (!scope.ok) return scope;
        const listing = listingOf(deps, scope.value);
        if (!listing.ok) return listing;
        return ok({
          skills: listing.value.entries.map(
            ({ bundle_path: _path, ...row }) => row,
          ),
          skills_off: [...scope.value.off],
          as_of_seq: snapshot.as_of_seq,
          next_cursor: null,
        });
      },
    },
    readDocument: {
      route: skillDocumentRead,
      handle(snapshot, _ctx, input) {
        const doc = readDocument(deps, snapshot.sql, input);
        if (!doc.ok) return doc;
        const { text, revision, bundle } = doc.value;
        try {
          const companions = (deps.skillFiles.list(bundle) ?? [])
            .filter(
              (file) =>
                isSharedCompanion(file) &&
                skillDocumentFileSchema.safeParse(file).success &&
                deps.skillFiles.kind(joinPath(bundle, file)) === "file",
            )
            .sort();
          return ok({
            text,
            revision,
            files: [SKILL_MANIFEST, ...companions],
            as_of_seq: snapshot.as_of_seq,
            next_cursor: null,
          });
        } catch {
          return err({
            code: "unavailable",
            message: "skill folder could not be read",
          });
        }
      },
    },
    saveDocument: {
      route: skillDocumentSave,
      handle(tx, _ctx, input, compare) {
        const doc = readDocument(deps, tx.sql, input);
        if (!doc.ok) return doc;
        if (doc.value.revision === null) {
          return err({ code: "forbidden", message: "this skill is read-only" });
        }
        if (compare.revision !== doc.value.revision) {
          return err({ code: "conflict", message: "skill file changed" });
        }
        if (Buffer.byteLength(input.text, "utf8") > SKILL_BODY_MAX_BYTES) {
          return err({
            code: "invalid_input",
            message: "skill file exceeds 24 KiB",
          });
        }
        if (input.file === SKILL_MANIFEST) {
          const parsed = parseSkillFrontmatter(input.text);
          if (!parsed.ok) {
            return err({ code: "invalid_input", message: parsed.error });
          }
          if (parsed.value.name !== input.name) {
            return err({
              code: "invalid_input",
              message: "skill name must stay the same",
            });
          }
        }
        try {
          deps.writeDocument(doc.value.path, input.text);
          return ok({ revision: documentRevision(doc.value.path, input.text) });
        } catch {
          return err({
            code: "unavailable",
            message: "skill file could not be saved",
          });
        }
      },
    },
  };
}
