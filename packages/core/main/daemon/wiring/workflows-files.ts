import { randomBytes } from "node:crypto";
import {
  closeSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, posix, resolve, sep } from "node:path";
import { isAlias, isMap, isScalar, parseDocument } from "yaml";
import {
  err,
  errorCode,
  type IdSource,
  ok,
  type Result,
} from "../../../../base/mod.ts";
import { idSchema } from "../../../../protocol/base/mod.ts";
import type { Sql } from "../../../../protocol/server/mod.ts";
import {
  WORKFLOW_DECLARATION_FILE,
  WORKFLOW_DOC_FILE,
  WORKFLOW_EXPORT_MAX_FILES,
  WORKFLOW_EXPORT_MAX_TOTAL_BYTES,
  type WorkflowExportFile,
  workflowFolder,
  workflowNameSchema,
  workflowsFolder,
} from "../../../../protocol/workflows/mod.ts";
import { dataRootOf } from "../../../lophn-agent/agents/store.ts";
import type { Query } from "../../../object-graph/declare.ts";
import { projectExists, projectNameOf } from "../../../projects/lookups.ts";
import { openConnection } from "../../../storage/ledger/mod.ts";
import type { DataStep } from "../../../storage/migration/mod.ts";
import {
  definitionIdOf,
  definitionPlace,
  ensureDefinitionId,
  renameDefinition,
} from "../../../workflows/definitions.ts";
import type {
  DefinitionFile,
  WorkflowDefinitions,
  WorkflowDirectory,
  WorkflowFiles,
} from "../../../workflows/ports.ts";

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

async function readDeclaration(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

// ---------- workspace layout (`<dataRoot>/shell/workspaces/<prj>.json`) 갱신 ----------

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function remapNodeKeys(
  node: unknown,
  keyMap: ReadonlyMap<string, string>,
): unknown {
  if (!isRecord(node)) return node;
  if (typeof node["tab"] === "string") {
    const nextTab = keyMap.get(node["tab"]) ?? node["tab"];
    const stack = Array.isArray(node["stack"])
      ? node["stack"].map((item) =>
          typeof item === "string" ? (keyMap.get(item) ?? item) : item,
        )
      : undefined;
    return stack === undefined
      ? { ...node, tab: nextTab }
      : { ...node, tab: nextTab, stack };
  }
  return {
    ...node,
    a: remapNodeKeys(node["a"], keyMap),
    b: remapNodeKeys(node["b"], keyMap),
  };
}

function leavesIn(node: unknown): string[] {
  if (!isRecord(node)) return [];
  if (typeof node["tab"] === "string") return [node["tab"]];
  return [...leavesIn(node["a"]), ...leavesIn(node["b"])];
}

function hiddenIn(node: unknown): string[] {
  if (!isRecord(node)) return [];
  if (typeof node["tab"] === "string") {
    return Array.isArray(node["stack"])
      ? node["stack"].filter(
          (key): key is string =>
            typeof key === "string" && key !== node["tab"],
        )
      : [];
  }
  return [...hiddenIn(node["a"]), ...hiddenIn(node["b"])];
}

function pruneLeaf(
  leaf: Record<string, unknown>,
  keptKeys: ReadonlySet<string>,
): unknown {
  const tab = typeof leaf["tab"] === "string" ? leaf["tab"] : null;
  if (tab === null) return null;
  if (!Array.isArray(leaf["stack"])) {
    return keptKeys.has(tab) ? leaf : null;
  }
  const all = leaf["stack"].filter((k): k is string => typeof k === "string");
  const stack = all.filter((k) => keptKeys.has(k));
  if (stack.length === all.length) return leaf;
  if (stack.length === 0) return null;
  const at = all.indexOf(tab);
  const nextTab = keptKeys.has(tab)
    ? tab
    : (all.slice(at + 1).find((k) => keptKeys.has(k)) ??
      all.slice(0, at).findLast((k) => keptKeys.has(k)));
  const { stack: _old, ...rest } = leaf;
  return stack.length < 2
    ? { ...rest, tab: nextTab }
    : { ...rest, tab: nextTab, stack };
}

function pruneGroups(
  groups: unknown[],
  keptKeys: ReadonlySet<string>,
): unknown[] {
  const prune = (node: unknown): unknown => {
    if (!isRecord(node)) return node;
    if ("tab" in node) return pruneLeaf(node, keptKeys);
    const a = prune(node["a"]);
    const b = prune(node["b"]);
    if (a === null) return b;
    if (b === null) return a;
    return a === node["a"] && b === node["b"] ? node : { ...node, a, b };
  };
  return groups.flatMap((group) => {
    if (!isRecord(group)) return [group];
    const layout = prune(group["layout"]);
    if (layout === null) return [];
    const leaves = leavesIn(layout);
    if (leaves.length === 0) return [];
    if (leaves.length < 2 && hiddenIn(layout).length === 0) return [];
    const focus =
      typeof group["focus"] === "string" && leaves.includes(group["focus"])
        ? group["focus"]
        : leaves[0];
    return [{ ...group, layout, focus }];
  });
}

function glueGroupTabs(tabs: unknown[], groups: unknown[]): unknown[] {
  const keyOf = (tab: unknown) =>
    isRecord(tab) && typeof tab["key"] === "string" ? tab["key"] : null;
  const owner = new Map<string, string[]>();
  for (const group of groups) {
    if (!isRecord(group)) continue;
    const members = [
      ...leavesIn(group["layout"]),
      ...hiddenIn(group["layout"]),
    ];
    for (const key of members) owner.set(key, members);
  }
  const byKey = new Map<string, unknown>();
  for (const tab of tabs) {
    const k = keyOf(tab);
    if (k !== null) byKey.set(k, tab);
  }
  const done = new Set<string[]>();
  return tabs.flatMap((tab) => {
    const k = keyOf(tab);
    const members = k === null ? undefined : owner.get(k);
    if (members === undefined) return [tab];
    if (done.has(members)) return [];
    done.add(members);
    return members.flatMap((key) => (byKey.has(key) ? [byKey.get(key)] : []));
  });
}

/**
 * workflow 삭제 시 배치 file에서 그 정의의 desk와 탭·group 참조를 깨끗이 지운다. 정의 desk·탭은 정의 id(`workflow`)로, 그 정의가 시작한
 * instance의 desk·탭은 `workflow_id`로 가리킨다. 이름은 보지 않는다: 다른 project의 같은 이름과 이름을 바꾼 뒤의 지우기가 갈리지 않는다.
 */
export function removeWorkflowFromLayoutText(
  text: string,
  workflow: string,
): string | null {
  let layout: unknown;
  try {
    layout = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(layout) || !isRecord(layout["desks"])) return null;
  const oldDesks = layout["desks"];
  const nextDesks: Record<string, unknown> = {};
  let changed = false;

  for (const [deskKey, desk] of Object.entries(oldDesks)) {
    const isTargetDesk =
      deskKey !== "_default" &&
      (deskKey === workflow ||
        (isRecord(desk) &&
          (desk["workflow"] === workflow || desk["workflow_id"] === workflow)));
    if (isTargetDesk) {
      changed = true;
      continue;
    }
    nextDesks[deskKey] = isRecord(desk) ? { ...desk } : desk;
  }

  if (
    typeof layout["active_desk"] === "string" &&
    !Object.hasOwn(nextDesks, layout["active_desk"])
  ) {
    layout["active_desk"] = Object.hasOwn(nextDesks, "_default")
      ? "_default"
      : (Object.keys(nextDesks)[0] ?? "_default");
    changed = true;
  }

  const isTargetTab = (tab: unknown): boolean =>
    isRecord(tab) &&
    (((tab["kind"] === "workflow" || tab["kind"] === "artifact") &&
      tab["workflow"] === workflow) ||
      (tab["kind"] === "workflow" && tab["workflow_id"] === workflow));

  for (const desk of Object.values(nextDesks)) {
    if (
      !isRecord(desk) ||
      !Array.isArray(desk["tabs"]) ||
      !Array.isArray(desk["floats"]) ||
      !Array.isArray(desk["detached"])
    ) {
      continue;
    }
    const keptTabs = desk["tabs"].filter((tab) => !isTargetTab(tab));
    const keptFloats = desk["floats"].filter(
      (item) => !(isRecord(item) && isTargetTab(item["tab"])),
    );
    const keptDetached = desk["detached"].filter(
      (item) => !(isRecord(item) && isTargetTab(item["tab"])),
    );
    if (
      keptTabs.length === desk["tabs"].length &&
      keptFloats.length === desk["floats"].length &&
      keptDetached.length === desk["detached"].length
    ) {
      continue;
    }
    changed = true;
    const keptKeys = new Set<string>(
      keptTabs
        .filter((tab): tab is Record<string, unknown> => isRecord(tab))
        .map((tab) => tab["key"])
        .filter((k): k is string => typeof k === "string"),
    );
    const groups = pruneGroups(
      Array.isArray(desk["groups"]) ? desk["groups"] : [],
      keptKeys,
    );
    const gluedTabs = glueGroupTabs(keptTabs, groups);
    const hidden = new Set(
      groups.flatMap((group) =>
        isRecord(group) ? hiddenIn(group["layout"]) : [],
      ),
    );
    const selected = desk["selected_tab"];
    if (
      typeof selected === "string" &&
      (!keptKeys.has(selected) || hidden.has(selected))
    ) {
      const next = gluedTabs.find(
        (tab) =>
          isRecord(tab) &&
          typeof tab["key"] === "string" &&
          !hidden.has(tab["key"]),
      );
      desk["selected_tab"] = isRecord(next) ? next["key"] : null;
    }
    desk["tabs"] = gluedTabs;
    desk["floats"] = keptFloats;
    desk["detached"] = keptDetached;
    desk["groups"] = groups;
  }

  if (!changed) return null;
  layout["desks"] = nextDesks;
  return JSON.stringify(layout);
}

/**
 * 옛 layout의 workflow 이름 key·칸을 정의 id로 바꾼다(`workflows.layout-workflow-ids`). 정의 desk·탭은 `workflow`와 key가 id가 되고,
 * instance desk·탭은 시작한 때의 이름(`workflow`)을 두고 `workflow_id`를 더한다(그 instance가 시작한 정의의 id, 모르면 이름으로 푼다).
 * 맞는 정의가 없는 항목은 그대로다.
 */
export function workflowIdsInLayoutText(
  text: string,
  ids: {
    idOf: (name: string) => string | null;
    idOfInstance: (instance: string) => string | null;
  },
): string | null {
  const { idOf } = ids;
  let layout: unknown;
  try {
    layout = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(layout) || !isRecord(layout["desks"])) return null;
  const oldDesks = layout["desks"];
  const nextDesks: Record<string, unknown> = {};
  let changed = false;

  for (const [deskKey, rawDesk] of Object.entries(oldDesks)) {
    let nextKey = deskKey;
    const desk = isRecord(rawDesk) ? { ...rawDesk } : rawDesk;
    if (
      isRecord(desk) &&
      deskKey !== "_default" &&
      typeof desk["workflow_instance"] === "string"
    ) {
      const id =
        ids.idOfInstance(desk["workflow_instance"]) ??
        (typeof desk["workflow"] === "string" ? idOf(desk["workflow"]) : null);
      if (id !== null && desk["workflow_id"] !== id) {
        desk["workflow_id"] = id;
        changed = true;
      }
    } else if (isRecord(desk) && deskKey !== "_default") {
      const name =
        typeof desk["workflow"] === "string" ? desk["workflow"] : deskKey;
      const id = idOf(name);
      if (id !== null) {
        desk["workflow"] = id;
        changed = true;
        if (deskKey === name && !Object.hasOwn(oldDesks, id)) nextKey = id;
        if (layout["active_desk"] === deskKey) layout["active_desk"] = nextKey;
      }
    }
    nextDesks[nextKey] = desk;
  }

  for (const desk of Object.values(nextDesks)) {
    if (!isRecord(desk)) continue;
    const keyMap = new Map<string, string>();
    const rewriteTab = (tab: unknown): unknown => {
      if (
        !isRecord(tab) ||
        typeof tab["workflow"] !== "string" ||
        (tab["kind"] !== "workflow" && tab["kind"] !== "artifact")
      ) {
        return tab;
      }
      const name = tab["workflow"];
      if (
        tab["kind"] === "workflow" &&
        typeof tab["key"] === "string" &&
        tab["key"].startsWith("workflow-instance:")
      ) {
        const own =
          typeof tab["instance"] === "string"
            ? ids.idOfInstance(tab["instance"])
            : null;
        const instanceId = own ?? idOf(name);
        if (instanceId === null || tab["workflow_id"] === instanceId) {
          return tab;
        }
        changed = true;
        return { ...tab, workflow_id: instanceId };
      }
      const id = idOf(name);
      if (id === null) return tab;
      const next: Record<string, unknown> = { ...tab, workflow: id };
      const oldKey = typeof tab["key"] === "string" ? tab["key"] : null;
      const newKey =
        oldKey === null
          ? null
          : tab["kind"] === "workflow"
            ? oldKey.replace(`workflow:${name}`, `workflow:${id}`)
            : oldKey.replace(`:${name}:`, `:${id}:`);
      if (oldKey !== null && newKey !== null && newKey !== oldKey) {
        next["key"] = newKey;
        keyMap.set(oldKey, newKey);
      }
      changed = true;
      return next;
    };
    if (Array.isArray(desk["tabs"])) {
      desk["tabs"] = desk["tabs"].map(rewriteTab);
    }
    for (const list of ["floats", "detached"]) {
      const items = desk[list];
      if (Array.isArray(items)) {
        desk[list] = items.map((item) =>
          isRecord(item) ? { ...item, tab: rewriteTab(item["tab"]) } : item,
        );
      }
    }
    if (keyMap.size > 0) {
      if (
        typeof desk["selected_tab"] === "string" &&
        keyMap.has(desk["selected_tab"])
      ) {
        desk["selected_tab"] = keyMap.get(desk["selected_tab"]);
      }
      if (Array.isArray(desk["groups"])) {
        desk["groups"] = desk["groups"].map((group) => {
          if (!isRecord(group)) return group;
          const focus =
            typeof group["focus"] === "string"
              ? (keyMap.get(group["focus"]) ?? group["focus"])
              : group["focus"];
          return {
            ...group,
            focus,
            layout: remapNodeKeys(group["layout"], keyMap),
          };
        });
      }
    }
  }

  if (!changed) return null;
  layout["desks"] = nextDesks;
  return JSON.stringify(layout);
}

// 지운 workflow의 desk와 탭을 모든 창 배치 file(`<data>/shell/workspaces/*.json`)에서 걷는다. 되풀이해도 같은 결과다.
// 정의 id는 어느 project에서도 겹치지 않아 다른 project의 같은 이름 workflow는 걸리지 않는다. 폴더가 아직 있을 필요도 없다.
export async function removeWorkflowFromLayouts(
  dataRoot: string,
  workflow: string,
): Promise<Result<void>> {
  const folder = `${dataRoot}/shell/workspaces`;
  try {
    for (const file of (await readdir(folder)).filter((name) =>
      name.endsWith(".json"),
    )) {
      const path = `${folder}/${file}`;
      const next = removeWorkflowFromLayoutText(
        await readFile(path, "utf8"),
        workflow,
      );
      if (next === null) continue;
      const mode = await stat(path).then((found) => found.mode & 0o777);
      await writeFile(`${path}.tmp`, next, { mode });
      await rename(`${path}.tmp`, path);
    }
    return ok(undefined);
  } catch (thrown) {
    if (errorCode(thrown) === "ENOENT") return ok(undefined);
    return err({
      code: "unavailable",
      message: "workspace layouts could not be updated",
    });
  }
}

const EXPORT_EXCLUDED_DIRS = new Set(["node_modules", ".git"]);
const BASE64_PATTERN =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function isSafeExportPath(rel: string): boolean {
  if (rel.length === 0 || rel.includes("\0") || rel.includes("\\")) {
    return false;
  }
  if (rel.startsWith("/") || rel.endsWith("/")) return false;
  const parts = rel.split("/");
  return parts.every(
    (part) =>
      part !== "" &&
      part !== "." &&
      part !== ".." &&
      !EXPORT_EXCLUDED_DIRS.has(part),
  );
}

// ---------- 정의의 id (ledger `workflow_definitions`) ----------

function directoriesIn(path: string): string[] {
  try {
    return readdirSync(path, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

// temp에 쓰고 rename한다. 고치는 file은 원래 mode를 지킨다.
function replaceFileSync(path: string, text: string): void {
  const mode = statSync(path).mode & 0o777;
  const temp = `${path}.tmp-${randomBytes(6).toString("hex")}`;
  const fd = openSync(temp, "wx", mode);
  try {
    try {
      writeFileSync(fd, text);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, path);
  } catch (e) {
    rmSync(temp, { force: true });
    throw e;
  }
}

// 정의 id를 읽는 길이다. ledger 표만 읽는다. 폴더가 있는지는 보지 않는다.
export function createWorkflowDirectory(
  sql: Query,
  dataRoot: string | null,
  projectName: (project: string) => string | null = () => null,
): WorkflowDirectory {
  return {
    projectName,
    idOf: (project, name) => definitionIdOf(sql, project, name),
    where: (id) => definitionPlace(sql, id),
  };
}

// ledger를 여는 쪽(선언의 `label`·`find`, tx port)이 쓴다. data root는 ledger file이 있는 폴더다.
export function workflowDirectoryOf(sql: Query): WorkflowDirectory {
  const root = dataRootOf(sql, undefined);
  return createWorkflowDirectory(sql, root.ok ? root.value : null, (project) =>
    projectNameOf(sql, project),
  );
}

// ledger를 짧게 열어 id를 읽는다(조립이 sql handle 없이 id를 풀 때).
export function withWorkflowDirectory<T>(
  ledgerPath: string,
  read: (directory: WorkflowDirectory) => T,
): T | null {
  const opened = openConnection(ledgerPath);
  if (!opened.ok) return null;
  try {
    return read(createWorkflowDirectory(opened.value.sql, null));
  } catch {
    return null;
  } finally {
    opened.value.close();
  }
}

// 폴더가 있는 정의의 id다(없으면 null). agent가 file로 쓴 정의는 목록을 읽기 전에 job이나 검토 기록이 먼저 가리킬 수 있다.
export function ensureFolderDefinition(
  dataRoot: string,
  definitions: Pick<WorkflowDefinitions, "ensure">,
  project: string,
  name: string,
): string | null {
  if (!workflowNameSchema.safeParse(name).success) return null;
  try {
    if (!statSync(workflowFolder(dataRoot, project, name)).isDirectory()) {
      return null;
    }
  } catch {
    return null;
  }
  const given = definitions.ensure(project, [name]);
  return given.ok ? (given.value[name] ?? null) : null;
}

const folderNamesOf = (dataRoot: string, project: string): string[] =>
  directoriesIn(workflowsFolder(dataRoot, project)).filter(
    (name) => workflowNameSchema.safeParse(name).success,
  );

// main thread가 정의 id를 쓰는 길이다. 호출마다 ledger를 짧게 열고 한 tx로 쓴다(writer Worker와 같은 파일을 쓰는 조립의 다른 길과 같다).
export function createWorkflowDefinitions(
  ledgerPath: string,
  ids: Pick<IdSource, "newId">,
): WorkflowDefinitions {
  const inTx = <T>(project: string, use: (sql: Sql) => T): Result<T> => {
    const opened = openConnection(ledgerPath);
    if (!opened.ok) return opened;
    try {
      opened.value.exec("BEGIN IMMEDIATE");
      if (!projectExists(opened.value.sql, project)) {
        opened.value.exec("ROLLBACK");
        return err({ code: "not_found", message: "project not found" });
      }
      const done = use(opened.value.sql);
      opened.value.exec("COMMIT");
      return ok(done);
    } catch {
      try {
        if (opened.value.inTransaction()) opened.value.exec("ROLLBACK");
      } catch {
        // ignore rollback error
      }
      return err({
        code: "unavailable",
        message: "workflow ids could not be written to the ledger",
      });
    } finally {
      opened.value.close();
    }
  };
  return {
    ensure: (project, names) =>
      inTx(project, (sql) =>
        Object.fromEntries(
          names.map((name) => [
            name,
            ensureDefinitionId(sql, () => ids.newId("wfl"), project, name),
          ]),
        ),
      ),
    rename: (project, from, to) =>
      inTx(project, (sql) => renameDefinition(sql, project, from, to)),
    where: (id) => withWorkflowDirectory(ledgerPath, (d) => d.where(id)),
  };
}

// symlink 폴더는 isDirectory()가 거짓이라 data root 밖을 가리키는 폴더가 빠진다.
export function createWorkflowFiles(
  dataRoot: string,
  definitions: WorkflowDefinitions,
): WorkflowFiles {
  async function verifyInsideWorkflowsRoot(
    project: string,
    dir: string,
  ): Promise<Result<void>> {
    let info: Awaited<ReturnType<typeof lstat>>;
    try {
      info = await lstat(dir);
    } catch {
      return err({ code: "not_found", message: "workflow not found" });
    }
    if (info.isSymbolicLink()) {
      return err({
        code: "forbidden",
        message: "workflow folder is a symbolic link",
      });
    }
    if (!info.isDirectory()) {
      return err({ code: "not_found", message: "workflow not found" });
    }
    try {
      const base = await realpath(workflowsFolder(dataRoot, project));
      const real = await realpath(dir);
      if (!real.startsWith(base + sep)) {
        return err({
          code: "forbidden",
          message: "workflow folder is outside workflows directory",
        });
      }
    } catch {
      return err({ code: "not_found", message: "workflow not found" });
    }
    return ok(undefined);
  }

  return {
    async list(project) {
      const names: string[] = [];
      try {
        for (const e of await readdir(workflowsFolder(dataRoot, project), {
          withFileTypes: true,
        })) {
          if (e.isDirectory() && workflowNameSchema.safeParse(e.name).success) {
            names.push(e.name);
          }
        }
      } catch (e) {
        if (errorCode(e) !== "ENOENT") {
          return err({
            code: "unavailable",
            message: "workflows folder could not be read",
          });
        }
      }
      names.sort();
      // 정의는 agent가 file tool로 쓰므로 만들 때 program이 끼지 못한다. 처음 본 폴더에 여기서 id를 준다(workflow.yaml은 건드리지 않는다).
      const given = definitions.ensure(project, names);
      if (!given.ok) return given;
      const files: DefinitionFile[] = [];
      for (const name of names) {
        const dir = workflowFolder(dataRoot, project, name);
        const declaration = await readDeclaration(
          `${dir}/${WORKFLOW_DECLARATION_FILE}`,
        );
        files.push({
          name,
          id: given.value[name],
          folder: resolve(dir),
          declaration,
          doc: await readDeclaration(`${dir}/${WORKFLOW_DOC_FILE}`),
        });
      }
      return ok(files);
    },

    async rename(project, from, to) {
      if (
        !workflowNameSchema.safeParse(from).success ||
        !workflowNameSchema.safeParse(to).success
      ) {
        return err({
          code: "invalid_input",
          message: "invalid workflow name",
        });
      }
      const fromDir = workflowFolder(dataRoot, project, from);
      const toDir = workflowFolder(dataRoot, project, to);
      const verified = await verifyInsideWorkflowsRoot(project, fromDir);
      if (!verified.ok) return verified;
      const targetExists = await lstat(toDir).then(
        () => true,
        () => false,
      );
      if (targetExists) {
        return err({
          code: "conflict",
          message: `workflow '${to}' already exists`,
        });
      }
      try {
        await rename(fromDir, toDir);
      } catch (e) {
        const code = errorCode(e);
        if (code === "EEXIST" || code === "ENOTEMPTY") {
          return err({
            code: "conflict",
            message: `workflow '${to}' already exists`,
          });
        }
        return err({
          code: "unavailable",
          message: "could not rename workflow folder",
        });
      }
      // id는 그대로 두고 이름 칸만 바꾼다. 못 바꾸면 폴더를 되돌려 id가 옛 이름에 남게 한다.
      const renamed = definitions.rename(project, from, to);
      if (!renamed.ok) {
        await rename(toDir, fromDir).catch(() => {});
        return renamed;
      }
      return ok(undefined);
    },

    async setCoordinator(project, workflow, coordinator) {
      const place = definitions.where(workflow);
      if (place?.project !== project) {
        return err({ code: "not_found", message: "workflow not found" });
      }
      const dir = workflowFolder(dataRoot, project, place.name);
      const verified = await verifyInsideWorkflowsRoot(project, dir);
      if (!verified.ok) return verified;
      if (definitions.where(workflow)?.name !== place.name) {
        return err({
          code: "conflict",
          message: "workflow moved; refresh and retry",
        });
      }
      const path = `${dir}/${WORKFLOW_DECLARATION_FILE}`;
      try {
        const info = lstatSync(path, { throwIfNoEntry: false });
        if (info === undefined) {
          return err({
            code: "not_found",
            message: "workflow.yaml is missing",
          });
        }
        if (!info.isFile()) {
          return err({
            code: "forbidden",
            message: "workflow.yaml is not a regular file",
          });
        }
        const text = readFileSync(path, "utf8");
        const doc = parseDocument(text, { schema: "core" });
        if (
          doc.errors.length > 0 ||
          (doc.contents !== null && !isMap(doc.contents))
        ) {
          return err({
            code: "conflict",
            message: "workflow.yaml must be a YAML mapping",
          });
        }
        const current = doc.get("coordinator", true);
        if (isScalar(current) && current.value === coordinator) {
          return ok(undefined);
        }
        if (current !== undefined && !isScalar(current) && !isAlias(current)) {
          return err({
            code: "conflict",
            message: "workflow.yaml has an invalid coordinator value",
          });
        }
        // 다른 칸이 anchor를 참조할 수 있으므로 값을 바꾸려면 file에서 먼저 alias를 푼다.
        if (isScalar(current) && current.anchor !== undefined) {
          return err({
            code: "conflict",
            message: "workflow.yaml uses an anchor on coordinator",
          });
        }
        const range =
          isScalar(current) &&
          typeof current.value === "string" &&
          current.tag === undefined
            ? current.range
            : undefined;
        if (
          range !== undefined &&
          range !== null &&
          !text.slice(range[0], range[1]).includes("\n")
        ) {
          // 한 줄 값은 그 범위만 바꿔 사람이 쓴 주석과 나머지 YAML을 보존한다.
          replaceFileSync(
            path,
            text.slice(0, range[0]) +
              JSON.stringify(coordinator) +
              text.slice(range[1]),
          );
        } else {
          doc.set("coordinator", doc.createNode(coordinator));
          const next = doc.toString({ lineWidth: 0 });
          replaceFileSync(
            path,
            text.includes("\r\n") ? next.replaceAll("\n", "\r\n") : next,
          );
        }
        return ok(undefined);
      } catch {
        return err({
          code: "unavailable",
          message: "could not save workflow.yaml",
        });
      }
    },

    async remove(project, name) {
      if (!workflowNameSchema.safeParse(name).success) {
        return err({
          code: "invalid_input",
          message: "invalid workflow name",
        });
      }
      const dir = workflowFolder(dataRoot, project, name);
      const verified = await verifyInsideWorkflowsRoot(project, dir);
      if (!verified.ok) return verified;
      try {
        await rm(dir, { recursive: true });
      } catch {
        return err({
          code: "unavailable",
          message: "could not delete workflow folder",
        });
      }
      return ok(undefined);
    },

    async exportBundle(project, name) {
      if (!workflowNameSchema.safeParse(name).success) {
        return err({
          code: "invalid_input",
          message: "invalid workflow name",
        });
      }
      const rootDir = workflowFolder(dataRoot, project, name);
      const verified = await verifyInsideWorkflowsRoot(project, rootDir);
      if (!verified.ok) return verified;

      const discovered: { rel: string; abs: string }[] = [];
      async function walk(
        relDir: string,
        absDir: string,
      ): Promise<Result<void>> {
        let entries;
        try {
          entries = await readdir(absDir, { withFileTypes: true });
        } catch {
          return err({
            code: "unavailable",
            message: "workflow folder could not be read",
          });
        }
        entries.sort((a, b) =>
          a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
        );
        for (const entry of entries) {
          if (entry.isSymbolicLink()) continue;
          const nextRel =
            relDir === "" ? entry.name : `${relDir}/${entry.name}`;
          const nextAbs = `${absDir}/${entry.name}`;
          if (entry.isDirectory()) {
            if (EXPORT_EXCLUDED_DIRS.has(entry.name)) continue;
            const nested = await walk(nextRel, nextAbs);
            if (!nested.ok) return nested;
            continue;
          }
          if (!entry.isFile()) continue;
          if (discovered.length >= WORKFLOW_EXPORT_MAX_FILES) {
            return err({
              code: "invalid_input",
              message: `workflow exceeds maximum of ${WORKFLOW_EXPORT_MAX_FILES} files`,
              details: {
                reason: "too_many_files",
                max_files: WORKFLOW_EXPORT_MAX_FILES,
              },
            });
          }
          discovered.push({ rel: posix.normalize(nextRel), abs: nextAbs });
        }
        return ok(undefined);
      }

      const walked = await walk("", rootDir);
      if (!walked.ok) return walked;
      discovered.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
      if (discovered.length === 0) {
        return err({
          code: "not_found",
          message: "workflow folder has no files to export",
        });
      }

      const files: WorkflowExportFile[] = [];
      let totalBytes = 0;
      for (const item of discovered) {
        let bytes: Buffer;
        try {
          bytes = await readFile(item.abs);
        } catch {
          return err({
            code: "unavailable",
            message: `could not read workflow file ${item.rel}`,
          });
        }
        totalBytes += bytes.byteLength;
        if (totalBytes > WORKFLOW_EXPORT_MAX_TOTAL_BYTES) {
          return err({
            code: "invalid_input",
            message: `workflow exceeds maximum export size of ${WORKFLOW_EXPORT_MAX_TOTAL_BYTES} bytes`,
            details: {
              reason: "too_large",
              max_bytes: WORKFLOW_EXPORT_MAX_TOTAL_BYTES,
            },
          });
        }
        files.push({
          path: item.rel,
          content_base64: bytes.toString("base64"),
        });
      }
      return ok(files);
    },

    async importBundle(project, name, files, options) {
      if (!workflowNameSchema.safeParse(name).success) {
        return err({
          code: "invalid_input",
          message: "invalid workflow name",
        });
      }
      if (files.length === 0 || files.length > WORKFLOW_EXPORT_MAX_FILES) {
        return err({
          code: "invalid_input",
          message: `workflow import must contain 1 to ${WORKFLOW_EXPORT_MAX_FILES} files`,
          ...(files.length > WORKFLOW_EXPORT_MAX_FILES
            ? {
                details: {
                  reason: "too_many_files",
                  max_files: WORKFLOW_EXPORT_MAX_FILES,
                },
              }
            : {}),
        });
      }

      const decoded: { rel: string; bytes: Buffer }[] = [];
      const seenPaths = new Set<string>();
      const dirPrefixes = new Set<string>();
      let totalBytes = 0;
      for (const file of files) {
        if (!isSafeExportPath(file.path)) {
          return err({
            code: "invalid_input",
            message: `invalid workflow file path: ${file.path}`,
          });
        }
        const normalized = posix.normalize(file.path);
        if (normalized !== file.path || seenPaths.has(normalized)) {
          return err({
            code: "invalid_input",
            message: `duplicate or non-canonical workflow file path: ${file.path}`,
          });
        }
        if (!BASE64_PATTERN.test(file.content_base64)) {
          return err({
            code: "invalid_input",
            message: `invalid base64 content for ${file.path}`,
          });
        }
        const bytes = Buffer.from(file.content_base64, "base64");
        totalBytes += bytes.byteLength;
        if (totalBytes > WORKFLOW_EXPORT_MAX_TOTAL_BYTES) {
          return err({
            code: "invalid_input",
            message: `workflow import exceeds maximum size of ${WORKFLOW_EXPORT_MAX_TOTAL_BYTES} bytes`,
            details: {
              reason: "too_large",
              max_bytes: WORKFLOW_EXPORT_MAX_TOTAL_BYTES,
            },
          });
        }
        seenPaths.add(normalized);
        const parts = normalized.split("/");
        for (let i = 1; i < parts.length; i += 1) {
          dirPrefixes.add(parts.slice(0, i).join("/"));
        }
        decoded.push({ rel: normalized, bytes });
      }
      for (const p of seenPaths) {
        if (dirPrefixes.has(p)) {
          return err({
            code: "invalid_input",
            message: `conflicting file and directory path: ${p}`,
          });
        }
      }
      if (!seenPaths.has(WORKFLOW_DECLARATION_FILE)) {
        return err({
          code: "invalid_input",
          message: `${WORKFLOW_DECLARATION_FILE} is required`,
        });
      }

      const parentDir = workflowsFolder(dataRoot, project);
      const targetDir = workflowFolder(dataRoot, project, name);
      const overwrite = options?.overwrite === true;
      try {
        await mkdir(parentDir, { recursive: true });
      } catch {
        return err({
          code: "unavailable",
          message: "could not create workflows directory",
        });
      }

      const exists = await lstat(targetDir).then(
        () => true,
        () => false,
      );
      if (exists) {
        if (!overwrite) {
          return err({
            code: "conflict",
            message: `workflow '${name}' already exists`,
          });
        }
        const verified = await verifyInsideWorkflowsRoot(project, targetDir);
        if (!verified.ok) return verified;
      }

      const token = randomBytes(6).toString("hex");
      const stageDir = `${parentDir}/.lophn-import-${token}`;
      const backupDir = `${parentDir}/.lophn-replace-${token}`;
      try {
        await mkdir(stageDir, { recursive: true });
        const stageRoot = resolve(stageDir);
        for (const item of decoded) {
          const dest = resolve(stageRoot, item.rel);
          if (!dest.startsWith(stageRoot + sep)) {
            return err({
              code: "invalid_input",
              message: `invalid workflow file path: ${item.rel}`,
            });
          }
          await mkdir(dirname(dest), { recursive: true });
          await writeFile(dest, item.bytes);
        }

        if (!exists) {
          try {
            await rename(stageDir, targetDir);
          } catch (e) {
            const code = errorCode(e);
            if (code === "EEXIST" || code === "ENOTEMPTY") {
              return err({
                code: "conflict",
                message: `workflow '${name}' already exists`,
              });
            }
            throw e;
          }
        } else {
          await rename(targetDir, backupDir);
          try {
            await rename(stageDir, targetDir);
          } catch (e) {
            await rename(backupDir, targetDir).catch(() => {});
            throw e;
          }
          await rm(backupDir, { recursive: true, force: true }).catch(() => {});
        }
        // 받는 쪽은 새 정의다. 덮어쓴 폴더는 그 id를 지킨다. 못 줘도 다음 목록 읽기가 준다.
        definitions.ensure(project, [name]);
        return ok({ files_written: decoded.length });
      } catch {
        return err({
          code: "unavailable",
          message: "could not write imported workflow folder",
        });
      } finally {
        await rm(stageDir, { recursive: true, force: true }).catch(() => {});
      }
    },
  };
}

// ---------- 이름으로 가리키던 것을 정의 id로 옮기는 data step ----------
// 세 step은 이 순서로 돈다(schema step 뒤). 모두 되풀이해도 같은 결과다: 이미 id가 있는 것은 건너뛴다. workflow.yaml은 읽지도 쓰지도 않는다
// (이 브랜치의 앞 판이 정의 file에 적던 `id:` 줄도 읽지 않는다).

// 폴더가 있는 모든 정의에 id를 준다(workflow.yaml이 없거나 읽히지 않는 폴더도).
export const workflowDefinitionIdsStep: DataStep = {
  id: "workflows.definition-ids",
  run(root, { ids }) {
    const definitions = createWorkflowDefinitions(`${root}/lophn.db`, ids);
    for (const project of directoriesIn(`${root}/projects`)) {
      if (!idSchema("prj").safeParse(project).success) continue;
      const names = folderNamesOf(root, project);
      if (names.length === 0) continue;
      const given = definitions.ensure(project, names);
      if (!given.ok && given.error.code !== "not_found")
        return Promise.resolve(given);
    }
    return Promise.resolve(ok(undefined));
  },
};

// 이름으로 가리키던 ledger 행(instance, SDK 검토 기록, job)을 정의 id로 옮기던 step이다. 그 행들은 엔진과 같이 없어졌다(`workflows.drop-engine`).
// 적용 기록에 id가 남아 있어 no-op으로 둔다.
export const workflowLedgerIdsStep: DataStep = {
  id: "workflows.ledger-workflow-ids",
  run: () => Promise.resolve(ok(undefined)),
};

export const workflowLayoutIdsStep: DataStep = {
  id: "workflows.layout-workflow-ids",
  run(root) {
    const opened = openConnection(`${root}/lophn.db`);
    if (!opened.ok) return Promise.resolve(opened);
    const { sql } = opened.value;
    const folder = `${root}/shell/workspaces`;
    try {
      for (const file of readdirSync(folder)) {
        const match = /^(prj_[^.]+)\.json$/.exec(file);
        if (match === null) continue;
        const project = match[1]!;
        const path = `${folder}/${file}`;
        const next = workflowIdsInLayoutText(readFileSync(path, "utf8"), {
          idOf: (name) => definitionIdOf(sql, project, name),
          // instance 표는 엔진과 같이 없어졌다(`workflows.drop-engine`). 정의 desk와 탭만 옮긴다.
          idOfInstance: () => null,
        });
        if (next !== null) replaceFileSync(path, next);
      }
      return Promise.resolve(ok(undefined));
    } catch (thrown) {
      if (errorCode(thrown) === "ENOENT") return Promise.resolve(ok(undefined));
      return Promise.resolve(
        err({
          code: "unavailable",
          message: "workflow ids could not be written to the layout files",
        }),
      );
    } finally {
      opened.value.close();
    }
  },
};

// 엔진이 있던 때의 step이다(`approvals.workflow_modes`의 key를 정의 id로, YAML step 정의를 flow code로). 옮길 것이 없어졌다.
// 적용 기록에 id가 남아 있어 no-op으로 둔다.
export const workflowModesByIdStep: DataStep = {
  id: "approvals.workflow-modes-by-id",
  run: () => Promise.resolve(ok(undefined)),
};
export const workflowYamlToFlowStep: DataStep = {
  id: "workflows.yaml-to-flow",
  run: () => Promise.resolve(ok(undefined)),
};

// 엔진이 data root에 둔 것을 걷는다: 참가자별 권한 단계 설정(`approvals.workflow_modes`)과 설치된 flow SDK 사본(`sdk/flow`).
// 정의 폴더는 건드리지 않는다(`flow.ts`와 `steps`는 사람이 지침으로 옮길 때 읽을 원본이다).
export const dropEngineSettingsStep: DataStep = {
  id: "workflows.drop-engine-settings",
  async run(root) {
    await rm(`${root}/sdk/flow`, { recursive: true, force: true }).catch(
      () => {},
    );
    const path = `${root}/settings.json`;
    let settings: unknown;
    try {
      settings = JSON.parse(await readFile(path, "utf8"));
    } catch {
      return ok(undefined);
    }
    if (!isRecord(settings) || !("approvals.workflow_modes" in settings)) {
      return ok(undefined);
    }
    const { "approvals.workflow_modes": _dropped, ...rest } = settings;
    try {
      replaceFileSync(
        path,
        `${JSON.stringify(rest, null, 2)}
`,
      );
      return ok(undefined);
    } catch {
      return err({
        code: "unavailable",
        message: "settings.json could not be written",
      });
    }
  },
};
