import { err, ok, type Result } from "../../../base/mod.ts";
import {
  checkIconUpload,
  type PortKey,
  parseActor,
} from "../../../protocol/base/mod.ts";
import {
  type ProjectRecord,
  projectApi,
  projectIdentityApi,
} from "../../../protocol/projects/mod.ts";
import type {
  CommandDefinition,
  RequestContext,
  Tx,
} from "../../../protocol/server/mod.ts";
import { objectGraph } from "../../object-graph/ports.ts";
import type { FolderResolver } from "../ports.ts";
import { authorizeProject } from "./authorization.ts";
import {
  PROJECT_CLONE_PRINCIPAL,
  PROJECT_IDENTITY_PRINCIPAL,
} from "./contexts.ts";
import {
  nextRevision,
  type Project,
  type ProjectCandidate,
  validateFolderRoots,
} from "./model.ts";
import { folderResolverPort } from "./ports.ts";
import { recordOf } from "./record.ts";
import {
  identityHeldElsewhere,
  insertProject,
  loadProject,
  replaceChildren,
  replaceMetadata,
  storeIdentity,
  storeProjectIcon,
  storeSeparated,
} from "./store.ts";

function forbidden(): Result<never> {
  return err({ code: "forbidden", message: "project changes are user only" });
}

function notFound(): Result<never> {
  return err({ code: "not_found", message: "project not found" });
}

function conflict(message: string): Result<never> {
  return err({ code: "conflict", message });
}

function invalid(message: string): Result<never> {
  return err({ code: "invalid_input", message });
}

function unwired(name: string): Result<never> {
  return err({ code: "internal", message: `${name} is not wired` });
}

function requireUser(ctx: RequestContext): Result<void> {
  return parseActor(ctx.actor)?.kind === "user" ? ok(undefined) : forbidden();
}

// 정해진 core 안 machine 자격 하나만 받는다(contexts.ts).
function requireMachine(ctx: RequestContext, principal: string): Result<void> {
  return parseActor(ctx.actor)?.kind === "machine" &&
    ctx.principal === principal
    ? ok(undefined)
    : err({ code: "forbidden", message: `${principal} only` });
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

// 등록하지 않은 port는 던진다. fail-closed로 받는다.
function portOf<T>(tx: Tx, key: PortKey<T>): T | undefined {
  try {
    return tx.port(key);
  } catch {
    return undefined;
  }
}

function resolverOf(tx: Tx): Result<FolderResolver> {
  const resolver = portOf(tx, folderResolverPort);
  return resolver === undefined ? unwired("folder resolver") : ok(resolver);
}

export function createProjectCommands(): {
  register: CommandDefinition<typeof projectApi.register>;
  edit: CommandDefinition<typeof projectApi.edit>;
  relinkFolder: CommandDefinition<typeof projectApi.relinkFolder>;
  archive: CommandDefinition<typeof projectApi.archive>;
  unarchive: CommandDefinition<typeof projectApi.unarchive>;
  delete: CommandDefinition<typeof projectApi.delete>;
  setIcon: CommandDefinition<typeof projectApi.setIcon>;
  recordIdentity: CommandDefinition<typeof projectIdentityApi.recordIdentity>;
  linkIdentity: CommandDefinition<typeof projectIdentityApi.linkIdentity>;
  renewIdentity: CommandDefinition<typeof projectIdentityApi.renewIdentity>;
  matchIdentity: CommandDefinition<typeof projectIdentityApi.matchIdentity>;
} {
  return {
    register: {
      route: projectApi.register,
      handle(tx, ctx, input) {
        // clone한 저장소는 core가 machine 자격으로 등록한다.
        const machine = parseActor(ctx.actor)?.kind === "machine";
        const actor = machine
          ? requireMachine(ctx, PROJECT_CLONE_PRINCIPAL)
          : requireUser(ctx);
        if (!actor.ok) return actor;
        // 다른 기계의 id를 들고 오는 것은 clone뿐이다.
        if (input.identity !== undefined && !machine) {
          return invalid("only a clone brings an identity");
        }
        const shape = validateFolderRoots(input.folders);
        if (!shape.ok) return shape;
        const { identity: brought, ...fields } = input;
        const candidate: ProjectCandidate = {
          ...fields,
          status: "active",
          identity: brought ?? tx.newId("pri"),
          former_identities: [],
          separated: false,
          repo: null,
          remote: null,
        };
        const access = authorizeProject(
          tx.port,
          ctx,
          projectApi.register.name,
          { kind: "command", before: null, after: candidate },
        );
        if (!access.ok) return access;
        const existing = loadProject(tx.sql, input.id);
        if (!existing.ok) return existing;
        if (existing.value !== null) {
          return conflict("project id already exists");
        }
        const named = tx.sql.get("SELECT id FROM projects WHERE name = ?", [
          input.name,
        ]);
        if (named !== undefined) return conflict("project name already exists");
        if (identityHeldElsewhere(tx.sql, candidate.identity, input.id)) {
          return err({
            code: "conflict",
            message: "another project on this computer has that identity",
            details: { reason: "identity_in_use" },
          });
        }
        const resolver = resolverOf(tx);
        if (!resolver.ok) return resolver;
        const project: Project = { ...candidate, revision: "1" };
        insertProject(tx, project);
        return ok(recordOf(project, resolver.value));
      },
    },
    edit: {
      route: projectApi.edit,
      handle(tx, ctx, input, compare) {
        const actor = requireUser(ctx);
        if (!actor.ok) return actor;
        const current = loadProject(tx.sql, input.project);
        if (!current.ok) return current;
        if (current.value === null) return notFound();
        const before = current.value;
        const folders = input.folders ?? before.folders;
        if (input.folders !== undefined) {
          const shape = validateFolderRoots(input.folders);
          if (!shape.ok) return shape;
        }
        const { revision: _revision, ...metadata } = before;
        const next: ProjectCandidate = {
          ...metadata,
          name: input.name ?? before.name,
          title: input.title ?? before.title,
          purpose: input.purpose ?? before.purpose,
          folders,
        };
        const access = authorizeProject(tx.port, ctx, projectApi.edit.name, {
          kind: "command",
          before,
          after: next,
        });
        if (!access.ok) return access;
        if (before.revision !== compare.base_revision) {
          return conflict("project revision changed");
        }
        const changed = (["name", "title", "purpose", "folders"] as const).some(
          (field) =>
            input[field] !== undefined &&
            !sameJson(input[field], before[field]),
        );
        if (!changed) return invalid("edit does not change project");
        const resolver = resolverOf(tx);
        if (!resolver.ok) return resolver;
        if (next.name !== before.name) {
          const named = tx.sql.get(
            "SELECT id FROM projects WHERE name = ? AND id <> ?",
            [next.name, next.id],
          );
          if (named !== undefined) {
            return conflict("project name already exists");
          }
        }
        const project: Project = {
          ...next,
          revision: nextRevision(before.revision),
        };
        const stored = replaceMetadata(tx, project);
        if (!stored.ok) return stored;
        if (input.folders !== undefined) {
          replaceChildren(tx, project.id, project.folders);
        }
        return ok(recordOf(project, resolver.value));
      },
    },
    relinkFolder: {
      route: projectApi.relinkFolder,
      handle(tx, ctx, input, compare) {
        const actor = requireUser(ctx);
        if (!actor.ok) return actor;
        const current = loadProject(tx.sql, input.project);
        if (!current.ok) return current;
        if (current.value === null) return notFound();
        const before = current.value;
        const target = before.folders.find(
          (folder) => folder.path === input.folder_path,
        );
        if (target === undefined) return notFound();
        if (input.new_path === input.folder_path) {
          return invalid("new path is the same as the folder");
        }
        // 폴더 설명은 그대로 따라간다.
        const folders = before.folders.map((folder) =>
          folder === target ? { ...folder, path: input.new_path } : folder,
        );
        const roots = validateFolderRoots(folders);
        if (!roots.ok) {
          return conflict("new path overlaps another folder of the project");
        }
        const { revision: _revision, ...metadata } = before;
        const next: ProjectCandidate = { ...metadata, folders };
        const access = authorizeProject(
          tx.port,
          ctx,
          projectApi.relinkFolder.name,
          { kind: "command", before, after: next },
        );
        if (!access.ok) return access;
        if (before.revision !== compare.base_revision) {
          return conflict("project revision changed");
        }
        const resolver = resolverOf(tx);
        if (!resolver.ok) return resolver;
        if (!resolver.value.exists(input.new_path)) {
          return invalid("new path not found");
        }
        const project: Project = {
          ...next,
          revision: nextRevision(before.revision),
        };
        const stored = replaceMetadata(tx, project);
        if (!stored.ok) return stored;
        replaceChildren(tx, project.id, project.folders);
        return ok(recordOf(project, resolver.value));
      },
    },
    // 모양일 뿐이라 revision 비교도 event도 없다. 올린 icon 하나를 덮어쓰거나 지운다.
    setIcon: {
      route: projectApi.setIcon,
      handle(tx, ctx, input) {
        const actor = requireUser(ctx);
        if (!actor.ok) return actor;
        const icon =
          input.icon === null ? ok(null) : checkIconUpload(input.icon);
        if (!icon.ok) return icon;
        const current = loadProject(tx.sql, input.project);
        if (!current.ok) return current;
        if (current.value === null) return notFound();
        const { revision: _revision, ...metadata } = current.value;
        const access = authorizeProject(tx.port, ctx, projectApi.setIcon.name, {
          kind: "command",
          before: current.value,
          after: metadata,
        });
        if (!access.ok) return access;
        storeProjectIcon(tx, input.project, icon.value);
        return ok({ uploaded: icon.value !== null });
      },
    },
    recordIdentity: {
      route: projectIdentityApi.recordIdentity,
      handle(tx, ctx, input) {
        const actor = requireMachine(ctx, PROJECT_IDENTITY_PRINCIPAL);
        if (!actor.ok) return actor;
        const current = loadProject(tx.sql, input.project);
        if (!current.ok) return current;
        if (current.value === null) return notFound();
        const before = current.value;
        const { revision: _revision, ...metadata } = before;
        const access = authorizeProject(
          tx.port,
          ctx,
          projectIdentityApi.recordIdentity.name,
          { kind: "command", before, after: metadata },
        );
        if (!access.ok) return access;
        const resolver = resolverOf(tx);
        if (!resolver.ok) return resolver;
        // 폴더를 읽지 못했으면 아무것도 바꾸지 않는다.
        if (!input.found) return ok(recordOf(before, resolver.value));
        const project = storeIdentity(tx, before, {
          identity: before.identity,
          repo: input.repo,
          remote: input.remote,
        });
        return ok(recordOf(project, resolver.value));
      },
    },
    linkIdentity: {
      route: projectIdentityApi.linkIdentity,
      handle(tx, ctx, input) {
        const actor = requireUser(ctx);
        if (!actor.ok) return actor;
        const current = loadProject(tx.sql, input.project);
        if (!current.ok) return current;
        if (current.value === null) return notFound();
        const before = current.value;
        const { revision: _revision, ...metadata } = before;
        const access = authorizeProject(
          tx.port,
          ctx,
          projectIdentityApi.linkIdentity.name,
          {
            kind: "command",
            before,
            after: { ...metadata, identity: input.identity },
          },
        );
        if (!access.ok) return access;
        const resolver = resolverOf(tx);
        if (!resolver.ok) return resolver;
        if (before.identity === input.identity) {
          return ok(recordOf(before, resolver.value));
        }
        // git project는 저장소로 자동으로 맞춰진다. 아직 폴더를 읽지 못한 project(repo null)도 git일 수 있다.
        if (before.repo !== "none") {
          return err({
            code: "conflict",
            message: "a git project is matched by its repository",
            details: { reason: "git_project" },
          });
        }
        if (identityHeldElsewhere(tx.sql, input.identity, before.id)) {
          return err({
            code: "conflict",
            message: "another project on this computer has that identity",
            details: { reason: "identity_in_use" },
          });
        }
        const project = storeIdentity(tx, before, {
          identity: input.identity,
          repo: before.repo,
          remote: before.remote,
        });
        return ok(recordOf(project, resolver.value));
      },
    },
    renewIdentity: {
      route: projectIdentityApi.renewIdentity,
      handle(tx, ctx, input) {
        const actor = requireUser(ctx);
        if (!actor.ok) return actor;
        const current = loadProject(tx.sql, input.project);
        if (!current.ok) return current;
        if (current.value === null) return notFound();
        const before = current.value;
        const { revision: _revision, ...metadata } = before;
        const access = authorizeProject(
          tx.port,
          ctx,
          projectIdentityApi.renewIdentity.name,
          { kind: "command", before, after: metadata },
        );
        if (!access.ok) return access;
        const resolver = resolverOf(tx);
        if (!resolver.ok) return resolver;
        const project = storeSeparated(
          tx,
          storeIdentity(
            tx,
            before,
            {
              identity: tx.newId("pri"),
              repo: before.repo,
              remote: before.remote,
            },
            { keepFormer: false },
          ),
        );
        return ok(recordOf(project, resolver.value));
      },
    },
    matchIdentity: {
      route: projectIdentityApi.matchIdentity,
      handle(tx, ctx, input) {
        const actor = requireMachine(ctx, PROJECT_IDENTITY_PRINCIPAL);
        if (!actor.ok) return actor;
        const current = loadProject(tx.sql, input.project);
        if (!current.ok) return current;
        if (current.value === null) return notFound();
        const before = current.value;
        const { revision: _revision, ...metadata } = before;
        const access = authorizeProject(
          tx.port,
          ctx,
          projectIdentityApi.matchIdentity.name,
          { kind: "command", before, after: metadata },
        );
        if (!access.ok) return access;
        const resolver = resolverOf(tx);
        if (!resolver.ok) return resolver;
        const refused = (reason: string): Result<never> =>
          err({
            code: "conflict",
            message: "the project no longer matches this way",
            details: { reason },
          });
        // 계산한 뒤 바뀌었으면(사람이 나눴다, 다른 match가 먼저 적었다) 덮지 않는다.
        if (before.identity !== input.from) return refused("stale");
        const key = before.remote?.key;
        if (
          before.status !== "active" ||
          before.repo !== "git" ||
          key === undefined ||
          before.separated
        ) {
          return refused("not_matched");
        }
        if ("separated" in input) {
          return ok(recordOf(storeSeparated(tx, before), resolver.value));
        }
        if (
          input.identity >= before.identity ||
          before.former_identities.includes(input.identity) ||
          identityHeldElsewhere(tx.sql, input.identity, before.id)
        ) {
          return refused("not_allowed");
        }
        // 이 기계에 같은 저장소가 둘인지는 부르는 쪽(자동 match)이 본다: private인 project는 세지 않는데 private은 ledger 밖의
        // 설정이다.
        const project = storeIdentity(tx, before, {
          identity: input.identity,
          repo: before.repo,
          remote: before.remote,
        });
        return ok(recordOf(project, resolver.value));
      },
    },
    archive: {
      route: projectApi.archive,
      handle(tx, ctx, input, compare) {
        return transition(
          tx,
          ctx,
          input.project,
          compare.base_revision,
          "archive",
        );
      },
    },
    delete: {
      route: projectApi.delete,
      unboundedRows: true,
      handle(tx, ctx, input, compare) {
        const actor = requireUser(ctx);
        if (!actor.ok) return actor;
        const current = loadProject(tx.sql, input.project);
        if (!current.ok) return current;
        if (current.value === null) return notFound();
        const access = authorizeProject(tx.port, ctx, projectApi.delete.name, {
          kind: "project",
          project: current.value,
        });
        if (!access.ok) return access;
        if (current.value.revision !== compare.base_revision) {
          return conflict("project revision changed");
        }
        if (current.value.status !== "archived") {
          return conflict("archive the project before deleting it");
        }
        const removed = tx
          .port(objectGraph)
          .remove({ kind: "project", id: input.project });
        return removed.ok ? ok({ project: input.project }) : removed;
      },
    },
    unarchive: {
      route: projectApi.unarchive,
      handle(tx, ctx, input, compare) {
        return transition(
          tx,
          ctx,
          input.project,
          compare.base_revision,
          "unarchive",
        );
      },
    },
  };
}

// 보관해도 폴더의 파일은 그대로다. 이 command는 상태 칸만 바꾼다.
function transition(
  tx: Tx,
  ctx: RequestContext,
  id: string,
  base: string,
  action: "archive" | "unarchive",
): Result<ProjectRecord> {
  const actor = requireUser(ctx);
  if (!actor.ok) return actor;
  const current = loadProject(tx.sql, id);
  if (!current.ok) return current;
  if (current.value === null) return notFound();
  const { revision: _revision, ...metadata } = current.value;
  const next: ProjectCandidate = {
    ...metadata,
    status: action === "archive" ? "archived" : "active",
  };
  const access = authorizeProject(
    tx.port,
    ctx,
    action === "archive" ? projectApi.archive.name : projectApi.unarchive.name,
    { kind: "command", before: current.value, after: next },
  );
  if (!access.ok) return access;
  if (current.value.revision !== base) {
    return conflict("project revision changed");
  }
  const expected = action === "archive" ? "active" : "archived";
  if (current.value.status !== expected) {
    return conflict("project status changed");
  }
  const resolver = resolverOf(tx);
  if (!resolver.ok) return resolver;
  const project: Project = {
    ...next,
    revision: nextRevision(current.value.revision),
  };
  const stored = replaceMetadata(tx, project);
  if (!stored.ok) return stored;
  const ref = { kind: "project" as const, id: project.id };
  const graphed =
    action === "archive"
      ? tx.port(objectGraph).archive(ref)
      : tx.port(objectGraph).restore(ref);
  if (!graphed.ok) return graphed;
  return ok(recordOf(project, resolver.value));
}
