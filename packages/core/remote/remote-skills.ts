// 다른 컴퓨터 앱의 public skill 사본 캐시와 동기화.
// 이 컴퓨터에는 다른 컴퓨터 앱의 active release bundle이 없어, link로 `apps/skills`를 읽어
// `<data>/remote-skills/<machine>/<app>/.lophn/skills/<name>/`에 읽기 전용 사본으로 둔다.
// 배포·거두기·재연결(`onPeerReady`)·상대 컴퓨터 앱 변경(`StateChanged{apps|releases}`) 때 맞춘다.
// 상대 컴퓨터가 꺼져 있으면 기존 사본을 그대로 두어 skill은 보이고 호출만 `unavailable`이 된다.
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  rmdir,
  writeFile,
} from "node:fs/promises";
import type { z } from "zod";
import { errorCode, type Logger, type Result } from "../../base/mod.ts";
import {
  remoteAppSkillBundle,
  remoteSkillsFolder,
} from "../../protocol/apps/app-storage.ts";
import { appSkills } from "../../protocol/apps/declaration/read.ts";
import type { Id } from "../../protocol/base/ids.ts";
import {
  REMOTE_SKILL_META_FILE,
  type RemoteSkillMeta,
  remoteSkillMetaSchema,
  type SkillDeployment,
  skillNameSchema,
} from "../../protocol/lophn-agent/skill-settings.ts";
import { appIdSchema, slugSchema } from "../../protocol/projects/values.ts";

const SKILL_MANIFEST = "SKILL.md";
const SHARED_SKILLS_REL = ".lophn/skills";
const SKILL_BODY_MAX_BYTES = 24 * 1024;
const META_MAX_BYTES = 64 * 1024;
const MAX_COMPANIONS = 32;
const MAX_APPS_PER_FETCH = 64;

export type FetchedRemoteSkill = z.infer<
  typeof appSkills.output
>["skills"][number];

function utf8Bytes(text: string): number {
  return Buffer.byteLength(text, "utf8");
}

function isFlatCompanion(name: string): boolean {
  return (
    !name.startsWith(".") &&
    name !== SKILL_MANIFEST &&
    name.endsWith(".md") &&
    !name.includes("/") &&
    !name.includes("\\") &&
    !name.includes("..")
  );
}

// 다른 컴퓨터에서 온 SKILL.md가 frontmatter를 갖고 name과 description이 형식에 맞는지 확인한다.
function hasValidFrontmatter(name: string, text: string): boolean {
  const lines = text.split("\n");
  if (lines[0]?.replace(/\r$/, "") !== "---") return false;
  const close = lines.findIndex(
    (line, i) => i > 0 && line.replace(/\r$/, "") === "---",
  );
  if (close === -1) return false;
  const head = lines.slice(1, close).join("\n");
  return (
    new RegExp(`^name:\\s*["']?${name}["']?\\s*$`, "m").test(head) &&
    /^description:\s*\S/m.test(head)
  );
}

// 다른 컴퓨터가 보낸 skill은 바깥 입력이므로 이 컴퓨터에 쓰기 전에 형식·이름·크기를 다시 거른다.
export function validateRemoteSkill(
  raw: FetchedRemoteSkill,
  expectedApp?: string,
): FetchedRemoteSkill | null {
  if (!appIdSchema.safeParse(raw.app).success) return null;
  if (expectedApp !== undefined && raw.app !== expectedApp) return null;
  if (!slugSchema.safeParse(raw.slug).success) return null;
  if (!skillNameSchema.safeParse(raw.name).success) return null;
  if (utf8Bytes(raw.skill_md) > SKILL_BODY_MAX_BYTES) return null;
  if (!hasValidFrontmatter(raw.name, raw.skill_md)) return null;
  if (raw.description.trim().length === 0 || raw.description.length > 1024) {
    return null;
  }
  const files: { name: string; text: string }[] = [];
  const seen = new Set<string>();
  for (const file of raw.files.slice(0, MAX_COMPANIONS)) {
    if (!isFlatCompanion(file.name) || seen.has(file.name)) continue;
    if (utf8Bytes(file.text) > SKILL_BODY_MAX_BYTES) continue;
    seen.add(file.name);
    files.push({ name: file.name, text: file.text });
  }
  files.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { ...raw, files };
}

async function readIfPlainFile(
  path: string,
  maxBytes: number,
): Promise<string | null> {
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.size > maxBytes) return null;
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

async function writeAtomicIfChanged(
  path: string,
  text: string,
): Promise<boolean> {
  const existing = await readIfPlainFile(
    path,
    Math.max(META_MAX_BYTES, SKILL_BODY_MAX_BYTES),
  );
  if (existing === text) return false;
  const tmp = `${path}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  await writeFile(tmp, text, "utf8");
  await rename(tmp, path);
  return true;
}

export async function readRemoteAppSkillMeta(
  dataRoot: string,
  machine: string,
  app: string,
): Promise<RemoteSkillMeta | null> {
  let bundle: string;
  try {
    bundle = remoteAppSkillBundle(dataRoot, machine, app);
  } catch {
    return null;
  }
  const text = await readIfPlainFile(
    `${bundle}/${REMOTE_SKILL_META_FILE}`,
    META_MAX_BYTES,
  );
  if (text === null) return null;
  try {
    const parsed = remoteSkillMetaSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// 다른 컴퓨터의 앱 하나가 내놓은 public skill을 캐시에 맞춘다. 빈 목록이면 캐시를 지운다.
export async function writeRemoteAppSkillCache(
  dataRoot: string,
  input: {
    machine: Id<"mch">;
    machineName?: string;
    app: Id<"app">;
    skills: readonly FetchedRemoteSkill[];
    now: string;
  },
): Promise<boolean> {
  const bundle = remoteAppSkillBundle(dataRoot, input.machine, input.app);
  const valid = input.skills
    .map((one) => validateRemoteSkill(one, input.app))
    .filter((one): one is FetchedRemoteSkill => one !== null)
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  if (valid.length === 0) {
    const existed = await lstat(bundle).then(
      () => true,
      () => false,
    );
    if (!existed) return false;
    await rm(bundle, { recursive: true, force: true });
    await rmdir(`${remoteSkillsFolder(dataRoot)}/${input.machine}`).catch(
      () => undefined,
    );
    return true;
  }

  let changed = false;
  const skillsDir = `${bundle}/${SHARED_SKILLS_REL}`;
  await mkdir(skillsDir, { recursive: true });

  const wantedNames = new Set(valid.map((one) => one.name));
  const existingDirs = await readdir(skillsDir).catch(() => [] as string[]);
  for (const name of existingDirs) {
    if (!wantedNames.has(name)) {
      await rm(`${skillsDir}/${name}`, { recursive: true, force: true });
      changed = true;
    }
  }

  for (const skill of valid) {
    const dir = `${skillsDir}/${skill.name}`;
    await mkdir(dir, { recursive: true });
    const wantedFiles = new Set([
      SKILL_MANIFEST,
      ...skill.files.map((f) => f.name),
    ]);
    const existingFiles = await readdir(dir).catch(() => [] as string[]);
    for (const name of existingFiles) {
      if (!wantedFiles.has(name)) {
        await rm(`${dir}/${name}`, { recursive: true, force: true });
        changed = true;
      }
    }
    if (
      await writeAtomicIfChanged(`${dir}/${SKILL_MANIFEST}`, skill.skill_md)
    ) {
      changed = true;
    }
    for (const file of skill.files) {
      if (await writeAtomicIfChanged(`${dir}/${file.name}`, file.text)) {
        changed = true;
      }
    }
  }

  const first = valid[0]!;
  const existingMeta = await readRemoteAppSkillMeta(
    dataRoot,
    input.machine,
    input.app,
  );
  const meta: RemoteSkillMeta = {
    machine: input.machine,
    ...(input.machineName === undefined
      ? {}
      : { machine_name: input.machineName }),
    app: input.app,
    slug: first.slug,
    release: first.release,
    skills: valid.map((one) => one.name),
    updated_at:
      !changed && existingMeta !== null ? existingMeta.updated_at : input.now,
  };
  if (
    await writeAtomicIfChanged(
      `${bundle}/${REMOTE_SKILL_META_FILE}`,
      `${JSON.stringify(meta, null, 2)}\n`,
    )
  ) {
    changed = true;
  }
  return changed;
}

// 더는 어느 층에도 배포되지 않은 다른 컴퓨터 앱의 캐시를 지운다.
export async function pruneRemoteSkillCache(
  dataRoot: string,
  deployed: readonly SkillDeployment[],
): Promise<boolean> {
  const root = remoteSkillsFolder(dataRoot);
  const machines = await readdir(root).catch(() => null);
  if (machines === null) return false;
  const wanted = new Map<string, Set<string>>();
  for (const entry of deployed) {
    if (entry.machine === undefined) continue;
    const apps = wanted.get(entry.machine) ?? new Set<string>();
    apps.add(entry.app);
    wanted.set(entry.machine, apps);
  }
  let changed = false;
  for (const machine of machines) {
    const machineDir = `${root}/${machine}`;
    const keepApps = wanted.get(machine);
    if (keepApps === undefined || keepApps.size === 0) {
      await rm(machineDir, { recursive: true, force: true });
      changed = true;
      continue;
    }
    const apps = await readdir(machineDir).catch(() => [] as string[]);
    for (const app of apps) {
      if (!keepApps.has(app)) {
        await rm(`${machineDir}/${app}`, { recursive: true, force: true });
        changed = true;
      }
    }
    const remaining = await readdir(machineDir).catch(() => [] as string[]);
    if (remaining.length === 0) {
      await rmdir(machineDir).catch(() => undefined);
    }
  }
  return changed;
}

// `<data>/remote-skills/`에 받아 둔 다른 컴퓨터 앱의 public skill 본문을 읽는다(`apps/skills`의 `remote` 입력).
export async function readCachedRemoteSkills(
  dataRoot: string,
  pairs: readonly { machine: string; app: string }[],
  machineNameOf?: (machine: string) => string | undefined,
): Promise<FetchedRemoteSkill[]> {
  const out: FetchedRemoteSkill[] = [];
  const seen = new Set<string>();
  const unique = pairs
    .filter((pair) => {
      const key = `${pair.machine}\0${pair.app}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort(
      (a, b) =>
        (a.machine < b.machine ? -1 : a.machine > b.machine ? 1 : 0) ||
        (a.app < b.app ? -1 : a.app > b.app ? 1 : 0),
    );

  for (const { machine, app } of unique) {
    const meta = await readRemoteAppSkillMeta(dataRoot, machine, app);
    if (meta === null) continue;
    const bundle = remoteAppSkillBundle(dataRoot, machine, app);
    const skillsDir = `${bundle}/${SHARED_SKILLS_REL}`;
    const resolvedMachineName = machineNameOf?.(machine) ?? meta.machine_name;
    for (const name of meta.skills) {
      if (!skillNameSchema.safeParse(name).success) continue;
      const dir = `${skillsDir}/${name}`;
      const dirStat = await lstat(dir).catch(() => null);
      if (dirStat === null || !dirStat.isDirectory()) continue;
      const manifest = await readIfPlainFile(
        `${dir}/${SKILL_MANIFEST}`,
        SKILL_BODY_MAX_BYTES,
      );
      if (manifest === null || !hasValidFrontmatter(name, manifest)) continue;
      const descMatch = /^description:\s*(.+)$/m.exec(manifest);
      const description =
        descMatch?.[1]?.trim().replace(/^["']|["']$/g, "") || name;
      const files: { name: string; text: string }[] = [];
      const names = (await readdir(dir).catch(() => [] as string[])).sort();
      for (const file of names) {
        if (!isFlatCompanion(file)) continue;
        const text = await readIfPlainFile(
          `${dir}/${file}`,
          SKILL_BODY_MAX_BYTES,
        );
        if (text !== null) files.push({ name: file, text });
      }
      out.push({
        app,
        machine,
        ...(resolvedMachineName === undefined
          ? {}
          : { machine_name: resolvedMachineName }),
        slug: meta.slug,
        release: meta.release,
        name,
        description,
        skill_md: manifest,
        files,
      });
    }
  }
  return out;
}

export type RemoteSkillSyncDeps = {
  dataRoot: string;
  now(): string;
  // 모든 층(전역, harness, workspace, agent)에 배포된 다른 컴퓨터 앱 skill 기록을 모은다.
  remoteDeployments(): Promise<readonly SkillDeployment[]>;
  // 명단에서 그 기계의 보이는 이름을 읽는다.
  machineName(machine: Id<"mch">): string | undefined;
  // 연결된 다른 컴퓨터 목록.
  connectedMachines(): readonly Id<"mch">[];
  // 그 컴퓨터의 `apps/skills`를 부른다(core-to-core).
  fetchSkills(
    machine: Id<"mch">,
    apps: readonly Id<"app">[],
  ): Promise<Result<z.infer<typeof appSkills.output>>>;
  // 캐시가 바뀌었을 때 부른다(화면·harness 동기화 알림).
  onChanged?(): void;
  logger?: Logger;
};

export type RemoteSkillSync = {
  syncMachine(machine: Id<"mch">): Promise<void>;
  syncAll(): Promise<void>;
  prune(): Promise<void>;
  cacheApp(input: {
    machine: Id<"mch">;
    machineName?: string;
    app: Id<"app">;
    skills: readonly FetchedRemoteSkill[];
  }): Promise<boolean>;
};

export function createRemoteSkillSync(
  deps: RemoteSkillSyncDeps,
): RemoteSkillSync {
  const queues = new Map<string, Promise<void>>();

  function serialize(key: string, work: () => Promise<void>): Promise<void> {
    const prev = queues.get(key) ?? Promise.resolve();
    const next = prev.then(work, work);
    queues.set(key, next);
    void next.finally(() => {
      if (queues.get(key) === next) queues.delete(key);
    });
    return next;
  }

  async function doSyncMachine(machine: Id<"mch">): Promise<void> {
    const deployed = await deps.remoteDeployments();
    const apps = [
      ...new Set(
        deployed
          .filter((entry) => entry.machine === machine)
          .map((entry) => entry.app as Id<"app">),
      ),
    ];
    if (apps.length === 0) {
      const pruned = await pruneRemoteSkillCache(deps.dataRoot, deployed);
      if (pruned) deps.onChanged?.();
      return;
    }
    const fetched: FetchedRemoteSkill[] = [];
    for (let at = 0; at < apps.length; at += MAX_APPS_PER_FETCH) {
      const chunk = apps.slice(at, at + MAX_APPS_PER_FETCH);
      const reply = await deps.fetchSkills(machine, chunk);
      if (!reply.ok) {
        // 꺼져 있거나 닿지 않으면 기존 캐시를 그대로 둔다.
        if (reply.error.code !== "unavailable") {
          deps.logger?.warn({
            component: "remote",
            event: "remote_skills_sync_failed",
            fields: {
              machine,
              code: reply.error.code,
              message: reply.error.message,
            },
          });
        }
        return;
      }
      fetched.push(...reply.value.skills);
    }
    const byApp = new Map<string, FetchedRemoteSkill[]>();
    for (const skill of fetched) {
      const list = byApp.get(skill.app) ?? [];
      list.push(skill);
      byApp.set(skill.app, list);
    }
    const machineName = deps.machineName(machine);
    const now = deps.now();
    let changed = false;
    for (const app of apps) {
      try {
        const wrote = await writeRemoteAppSkillCache(deps.dataRoot, {
          machine,
          ...(machineName === undefined ? {} : { machineName }),
          app,
          skills: byApp.get(app) ?? [],
          now,
        });
        if (wrote) changed = true;
      } catch (thrown) {
        deps.logger?.warn({
          component: "remote",
          event: "remote_skills_cache_write_failed",
          fields: {
            machine,
            app,
            code: errorCode(thrown) ?? "unknown",
          },
        });
      }
    }
    if (await pruneRemoteSkillCache(deps.dataRoot, deployed)) changed = true;
    if (changed) deps.onChanged?.();
  }

  return {
    syncMachine: (machine) => serialize(machine, () => doSyncMachine(machine)),
    async syncAll() {
      const deployed = await deps.remoteDeployments();
      const pruned = await pruneRemoteSkillCache(deps.dataRoot, deployed);
      if (pruned) deps.onChanged?.();
      const connected = new Set(deps.connectedMachines());
      const targets = [
        ...new Set(
          deployed
            .map((entry) => entry.machine)
            .filter(
              (machine): machine is Id<"mch"> =>
                machine !== undefined && connected.has(machine as Id<"mch">),
            ),
        ),
      ];
      await Promise.all(
        targets.map((machine) =>
          serialize(machine, () => doSyncMachine(machine)),
        ),
      );
    },
    async prune() {
      const deployed = await deps.remoteDeployments();
      const pruned = await pruneRemoteSkillCache(deps.dataRoot, deployed);
      if (pruned) deps.onChanged?.();
    },
    async cacheApp(input) {
      const changed = await writeRemoteAppSkillCache(deps.dataRoot, {
        ...input,
        now: deps.now(),
      });
      if (changed) deps.onChanged?.();
      return changed;
    },
  };
}
