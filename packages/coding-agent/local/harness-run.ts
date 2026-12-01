// `lophn harness detect|refresh|install|status|uninstall`의 실행이다. 감지·설치 engine을 부르는 일만 하고 새 규칙은 없다.
// `install`·`uninstall`은 home 기준 전역 위치에 쓴다.
// `detect`는 실행 파일만 찾고 `refresh`는 version probe까지 돈다. 결과는 저장하지 않는다.
import {
  chmod,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  rmdir,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname } from "node:path";
import {
  err,
  errorCode,
  type LophnError,
  ok,
  type Result,
} from "../../base/mod.ts";
import {
  adapterOf,
  HARNESS_IDS,
  type HarnessAdapter,
  type HarnessDetection,
  type HarnessId,
} from "../../protocol/coding-agent/mod.ts";
import type {
  HarnessDeployment,
  HarnessSkillSource,
} from "../../protocol/lophn-agent/skill-settings.ts";
import {
  detectHarnesses,
  executableOf,
  type InstallPorts,
  installGlobal,
  runProbe,
  type SharedSkill,
  type SkillCopyResult,
  syncSkillCopies,
  uninstallGlobal,
} from "../harnesses/mod.ts";
import type { LocalContext } from "./types.ts";

export function runHarnessDetect(
  mode: "detect" | "refresh",
  local: LocalContext,
  adapters?: readonly HarnessAdapter[],
): Promise<Result<HarnessDetection[], LophnError>> {
  const probeEnv: Record<string, string> = {};
  // Windows의 .cmd shim은 cmd.exe와 node를 찾는 데 이 값들이 필요하다.
  const names =
    process.platform === "win32"
      ? [
          "PATH",
          "HOME",
          "USERPROFILE",
          "APPDATA",
          "SystemRoot",
          "ComSpec",
          "PATHEXT",
        ]
      : ["PATH", "HOME"];
  for (const name of names) {
    const value = local.env.get(name);
    if (value !== undefined) probeEnv[name] = value;
  }
  return detectHarnesses(
    {
      executable: executableOf,
      run: (argv) => runProbe(argv, probeEnv),
      path: local.env.get("PATH"),
      home: local.home,
      platform: process.platform,
      env: local.env,
    },
    { probe: mode === "refresh", now: local.now(), adapters },
  );
}

const nodePorts: InstallPorts = {
  async read(path) {
    try {
      return await readFile(path, "utf8");
    } catch (thrown) {
      if (errorCode(thrown) === "ENOENT") return null;
      throw thrown;
    }
  },
  async write(path, text, executable) {
    // 쓰는 중에 끝나도 설정이 반쯤 쓰인 채 남지 않게 같은 폴더의 tmp에 쓰고 rename한다.
    // symlink인 dotfile은 실제 대상을 고치고 권한은 있던 file의 것을 따른다.
    let target = path;
    let mode: number | undefined;
    try {
      target = await realpath(path);
      mode = (await stat(target)).mode & 0o7777;
    } catch (thrown) {
      if (errorCode(thrown) !== "ENOENT") throw thrown;
    }
    const tmp = `${target}.${process.pid}.tmp`;
    try {
      // 폴더가 이미 있으면 file 하나의 권한만으로 쓴다(폴더째 권한을 열지 않는 harness가 있다).
      try {
        await writeFile(tmp, text);
      } catch (thrown) {
        if (errorCode(thrown) !== "ENOENT") throw thrown;
        await mkdir(dirname(target), { recursive: true });
        await writeFile(tmp, text);
      }
      const want = executable === true ? 0o755 : mode;
      if (want !== undefined) await chmod(tmp, want);
      await rename(tmp, target);
    } catch (thrown) {
      await rm(tmp, { force: true });
      throw thrown;
    }
  },
  async list(dir) {
    try {
      const names: string[] = [];
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        names.push(entry.name);
      }
      return names;
    } catch (thrown) {
      if (errorCode(thrown) === "ENOENT") return null;
      throw thrown;
    }
  },
  // 옵션이 없어 비지 않은 폴더는 던진다. 사람의 다른 file을 지울 길이 없다.
  // rmdir은 file에 ENOTDIR(Windows는 ENOENT)로 던지므로 그때만 rm으로 지운다. 정말 없는 path면 rm도 ENOENT로 던진다.
  remove: async (path) => {
    try {
      await rmdir(path);
    } catch (thrown) {
      const code = errorCode(thrown);
      if (code !== "ENOTDIR" && code !== "ENOENT") throw thrown;
      await rm(path);
    }
  },
};

// `skills`는 등록이 정한 skill 폴더다: user는 사람 home 기준 절대 경로, project는 project 폴더 기준 상대 경로, account_home은 계정 폴더를 주는 env 이름이다.
// 어느 project·계정에 실제로 사본이 있는지는 `sync-skills`가 낸다.
type InstallView = {
  skill: string;
  hook: string;
  files: string[];
  skills?: {
    user: string;
    project: string | null;
    account_home: string | null;
  };
};

// harness의 전역 위치에 hook 설정을 놓고 지운 skill의 옛 사본을 지운다. `dry_run`이면 쓰지도 지우지도 않고 할 일이 있는지만 본다.
export async function runHarnessInstall(
  input: {
    harness: HarnessId;
    dry_run?: boolean;
    command?: string;
    adapters?: readonly HarnessAdapter[];
  },
  home: string,
  now: string,
): Promise<Result<InstallView, LophnError>> {
  const done = await installGlobal(nodePorts, {
    harness: input.harness,
    home,
    dryRun: input.dry_run === true,
    command: input.command,
    now,
    adapters: input.adapters,
  });
  return done.ok ? ok(done.value) : err(done.error);
}

// 모든 harness의 `install --dry_run`이다. 한 harness가 실패해도 나머지를 보이고 그 harness는 `failed`다.
export async function runHarnessStatus(
  input: { command?: string; adapters?: readonly HarnessAdapter[] },
  home: string,
  now: string,
): Promise<Result<(InstallView & { harness: HarnessId })[], LophnError>> {
  const rows = await Promise.all(
    [...HARNESS_IDS, ...(input.adapters ?? []).map((one) => one.id)].map(
      async (harness) => {
        const done = await runHarnessInstall(
          {
            harness,
            dry_run: true,
            command: input.command,
            adapters: input.adapters,
          },
          home,
          now,
        );
        const skills = adapterOf(harness, input.adapters)?.skills;
        return done.ok
          ? {
              harness,
              ...done.value,
              ...(skills === null || skills === undefined
                ? {}
                : { skills: { ...skills, user: pathJoin(home, skills.user) } }),
            }
          : { harness, skill: "failed", hook: "failed", files: [] };
      },
    ),
  );
  return ok(rows);
}

export async function runHarnessUninstall(
  input: { harness: HarnessId; adapters?: readonly HarnessAdapter[] },
  home: string,
): Promise<Result<{ hook: string; files: string[] }, LophnError>> {
  const done = await uninstallGlobal(nodePorts, {
    harness: input.harness,
    home,
    adapters: input.adapters,
  });
  if (!done.ok) return err(done.error);
  // lophn이 쓴 공유 skill 사본도 같이 지운다. 같은 폴더를 쓰는 다른 harness의 hook이 남았으면 다음 sync-skills가 다시 둔다.
  const skillDir =
    adapterOf(input.harness, input.adapters)?.skills?.user ?? null;
  if (skillDir === null) return ok(done.value);
  const dir = pathJoin(home, skillDir);
  const copies = await syncSkillCopies(nodePorts, { dir, skills: [] });
  return ok({
    hook: done.value.hook,
    files: [
      ...done.value.files,
      ...copies.removed.map((name) => pathJoin(dir, name)),
    ],
  });
}

// lophn 계정 폴더가 있는 harness다. 등록의 `skills.account_home`이 있는 harness만 계정 폴더 아래 `skills`를 읽는다.
const ACCOUNT_HARNESS_OF: Readonly<Record<string, string>> = {
  claude: "claude-code",
  codex: "codex",
};

export type SkillPlaces = {
  /** project마다 skill을 놓을 폴더들(등록 폴더, 준비된 lophn worktree). */
  projects: readonly { id: string; folders: readonly string[] }[];
  /** lophn이 가진 계정 폴더. */
  accounts: readonly { id: string; harness: string; folder: string }[];
  /** 이 ledger가 아는 앱. 없는 앱의 기록은 사본을 그대로 둔다. */
  apps: readonly { id: string; archived: boolean }[];
};

export type SkillSyncRow = SkillCopyResult & {
  /** 이 폴더를 쓰는 harness들. */
  harnesses: HarnessId[];
  dir: string;
  scope: "user" | { project: string };
  /** 계정 폴더면 그 계정 id, 사람의 기본 폴더(와 project 폴더)면 null이다. */
  account: string | null;
};

type Target = {
  dir: string;
  harnesses: HarnessId[];
  scope: "user" | { project: string };
  account: string | null;
  // 이 폴더를 쓰는 harness마다 그 harness에 걸린 기록이다.
  wanted: { harness: HarnessId; records: HarnessDeployment[] }[];
};

const pathJoin = (base: string, relative: string): string => {
  const sep = /\\|^[A-Za-z]:/.test(base) ? "\\" : "/";
  return `${base.replace(/[\\/]+$/, "")}${sep}${relative.replaceAll("/", sep)}`;
};

// 기록 하나가 이 harness의 이 자리에 닿는가. account는 user scope에서만 뜻이 있다. 계정 폴더가 없는 harness(`account_home`이 없다)는 계정을 가리지 않는다.
function reaches(
  record: HarnessDeployment,
  place: {
    scope: "user" | { project: string };
    account: string | null;
    accounts: boolean;
  },
): boolean {
  if (place.scope === "user") {
    if (record.scope !== "user") return false;
    if (!place.accounts) return true;
    return place.account === null
      ? record.account === "all" || record.account === "default"
      : record.account === "all" || record.account === place.account;
  }
  return (
    typeof record.scope === "object" &&
    record.scope.project === place.scope.project
  );
}

// 폴더마다 그 폴더에 닿는 기록을 모은다. 폴더를 같이 쓰는 harness는 한 폴더로 합친다.
function targetsOf(
  rows: readonly { harness: HarnessId; adapter: HarnessAdapter }[],
  deployed: readonly HarnessDeployment[],
  home: string,
  places: SkillPlaces,
): Target[] {
  const byDir = new Map<string, Target>();
  const add = (
    harness: HarnessId,
    adapter: HarnessAdapter,
    dir: string,
    scope: Target["scope"],
    account: string | null,
  ) => {
    const records = deployed.filter(
      (one) =>
        one.harness === harness &&
        reaches(one, {
          scope,
          account,
          accounts: adapter.skills!.account_home !== null,
        }),
    );
    const found = byDir.get(dir) ?? {
      dir,
      harnesses: [],
      scope,
      account,
      wanted: [],
    };
    found.harnesses.push(harness);
    found.wanted.push({ harness, records });
    byDir.set(dir, found);
  };
  for (const { harness, adapter } of rows) {
    const skills = adapter.skills;
    if (skills === null) continue;
    add(harness, adapter, pathJoin(home, skills.user), "user", null);
    const accountHarness = ACCOUNT_HARNESS_OF[harness];
    if (skills.account_home !== null && accountHarness !== undefined) {
      for (const account of places.accounts) {
        if (account.harness !== accountHarness) continue;
        add(
          harness,
          adapter,
          pathJoin(account.folder, "skills"),
          "user",
          account.id,
        );
      }
    }
    if (skills.project !== null) {
      for (const project of places.projects) {
        for (const folder of project.folders) {
          add(
            harness,
            adapter,
            pathJoin(folder, skills.project),
            { project: project.id },
            null,
          );
        }
      }
    }
  }
  return [...byDir.values()];
}

// 다른 컴퓨터 앱의 skill 사본에는 `--on`을 쓰라는 안내를 붙인다.
function withRemoteNote(
  skillMd: string,
  machine: string,
  machineName?: string,
): string {
  const where = machineName ?? machine;
  const note = `> This app runs on computer "${where}" (${machine}). Pass \`--on ${JSON.stringify(where)}\` (or \`--on ${machine}\`) when calling its commands.\n\n`;
  const lines = skillMd.split("\n");
  if (lines[0]?.replace(/\r$/, "") !== "---") return `${note}${skillMd}`;
  const close = lines.findIndex(
    (line, i) => i > 0 && line.replace(/\r$/, "") === "---",
  );
  if (close === -1) return `${note}${skillMd}`;
  return `${lines.slice(0, close + 1).join("\n")}\n\n${note}${lines
    .slice(close + 1)
    .join("\n")
    .replace(/^\n+/, "")}`;
}

// 배포 기록(`deployed`)대로 harness의 skill 폴더(사람 home, project 폴더, lophn 계정 폴더)에 사본을 맞춘다. 기록은 harness마다 어느 skill을
// 어느 scope·계정에 두는지 말한다. hook을 놓은(`unchanged`) harness만 받고, hook이 없는(`missing`) harness의 폴더에서는 lophn이 쓴 사본만 지운다.
// hook 상태를 못 읽은 harness의 폴더는 건드리지 않는다. 폴더를 같이 쓰는 harness는 하나라도 hook이 놓였으면 둔다.
// 기록은 있으나 지금 내용을 못 읽은 skill(이 ledger가 모르는 앱, 읽지 못한 내장 skill)은 있던 사본을 그대로 둔다: 읽지 못한 것을 지운 것으로 보지 않는다.
// 앱이 보관됐거나 skill을 더는 public으로 내놓지 않으면 기록은 두고 사본은 거둔다.
export async function runHarnessSyncSkills(
  input: {
    deployed: readonly HarnessDeployment[];
    // 읽어 온 skill 내용이다. 앱 skill은 앱 id와 이름, 내장 skill은 이름이 열쇠다.
    // 다른 컴퓨터 앱의 skill(`source.machine`)은 `machine_name`(그 컴퓨터의 이름)을 안내에 쓴다.
    skills: readonly (SharedSkill & { machine_name?: string })[];
    places: SkillPlaces;
    adapters?: readonly HarnessAdapter[];
  },
  home: string,
  now: string,
): Promise<Result<SkillSyncRow[], LophnError>> {
  const root = home.replace(/[\\/]+$/, "");
  const status = await runHarnessStatus(
    { adapters: input.adapters },
    root,
    now,
  );
  if (!status.ok) return status;
  const hookOf = new Map(status.value.map((row) => [row.harness, row.hook]));
  const rows = status.value.flatMap((row) => {
    const adapter = adapterOf(row.harness, input.adapters);
    return adapter === undefined || adapter.skills === null
      ? []
      : [{ harness: row.harness, adapter }];
  });
  const keyOf = (source: HarnessSkillSource): string =>
    source.kind === "app"
      ? `app\0${source.machine ?? ""}\0${source.app}\0${source.skill}`
      : `lophn\0${source.skill}`;
  const content = new Map(input.skills.map((one) => [keyOf(one.source), one]));
  const apps = new Map(input.places.apps.map((one) => [one.id, one.archived]));

  const out: SkillSyncRow[] = [];
  let failure: string | null = null;
  for (const target of targetsOf(rows, input.deployed, root, input.places)) {
    const states = target.harnesses.map((id) => hookOf.get(id));
    const live = target.wanted.filter(
      (one) => hookOf.get(one.harness) === "unchanged",
    );
    if (live.length === 0 && !states.every((state) => state === "missing")) {
      continue;
    }
    const wanted: SharedSkill[] = [];
    const keep = new Set<string>();
    for (const record of live.flatMap((one) => one.records)) {
      const found = content.get(keyOf(record.source));
      if (found !== undefined) {
        wanted.push(
          record.source.kind === "app" && record.source.machine !== undefined
            ? {
                ...found,
                skill_md: withRemoteNote(
                  found.skill_md,
                  record.source.machine,
                  found.machine_name,
                ),
              }
            : found,
        );
      }
      // 앱을 이 ledger가 모르거나(새 ledger) 내장 skill을 못 읽었으면 지금 내용을 모를 뿐이다. 보관한 앱, 내놓지 않는 skill은 거둔다.
      else if (record.source.kind === "lophn" || !apps.has(record.source.app)) {
        keep.add(record.source.skill);
      }
    }
    try {
      const done = await syncSkillCopies(nodePorts, {
        dir: target.dir,
        skills: wanted,
        keep,
      });
      if (done.written.length + done.removed.length + done.skipped.length > 0) {
        out.push({
          ...done,
          harnesses: target.harnesses,
          dir: target.dir,
          scope: target.scope,
          account: target.account,
        });
      }
    } catch {
      failure ??= `cannot write the skill copies in ${target.dir}`;
    }
  }
  return failure === null
    ? ok(out)
    : err({ code: "unavailable", message: failure });
}
