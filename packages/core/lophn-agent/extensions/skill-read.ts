import { err, ok } from "../../../base/mod.ts";
import type { Id } from "../../../protocol/base/ids.ts";
import {
  type AgentWorkspace,
  type SkillDeployment,
  type WorkspaceKind,
  workspaceKindOf,
} from "../../../protocol/lophn-agent/mod.ts";
import { gatherDeployments } from "./deployments.ts";
import type { SkillReader } from "../tools/ports.ts";
import {
  discoverSkills,
  joinPath,
  type WorkspaceSkills,
  type SharedSkill,
  sharedPathOf,
  SKILL_BODY_MAX_BYTES,
  SKILL_MANIFEST,
  type SkillEntry,
  type SkillFiles,
  skillReceived,
  type SkillSkipped,
} from "./skills.ts";

// turn 시작에 고정하는 skill 판이다. 그 turn이 볼 skill 목록과 읽을 수 있는 본문,
// 딸린 파일 본문을 메모리에 읽어 둔다. 도는 turn은 파일이 그 사이에 바뀌어도 이 판만 쓴다. 꺼진 skill은 막는다.
// 전역 skill은 lophn data에 있어 file tool이 닿지 않는다. 이 reader만 읽는다.

export type SkillSnapshotDeps = {
  port: SkillFiles;
  // 내장 skill 폴더와 개인 보관소다.
  builtin_root: string | null;
  personal_store: string | null;
  // 사람이 등록한 폴더(등록 순서), 전역에서 끈 이름, 전역에 배포한 앱 skill이다. turn마다 읽는다.
  global(): Promise<{
    roots: readonly string[];
    off: readonly string[];
    deployed: readonly SkillDeployment[];
  }>;
  // workspace 폴더의 `.lophn/skills`, workspace 그릇 자리의 `skills/`와 그 workspace에서 끈 이름, 그 workspace에 배포한 앱 skill이다.
  // workspace가 null이면 Home이다. 파일이 없으면 끈 이름과 배포는 비어 있다.
  workspace(workspace: AgentWorkspace | null): Promise<{
    workspace_skills: WorkspaceSkills | null;
    workspace_data: string | null;
    off: readonly string[];
    deployed: readonly SkillDeployment[];
  }>;
  // 배포 기록이 가리킨 앱 skill이다(그 앱의 active release가 내놓은 public skill 가운데 배포한 이름). 읽지 못하면 없는 것이다.
  shared(
    deployed: readonly SkillDeployment[],
    workspace: AgentWorkspace | null,
  ): Promise<readonly SharedSkill[]>;
};

type SkillSession = {
  id: Id<"ses">;
  kind: WorkspaceKind;
  // agent가 놓인 workspace다. home은 null이다.
  workspace: AgentWorkspace | null;
  // agent 정의가 끈 이름(`skills_off`)이다.
  off: readonly string[];
  // agent 정의가 배포받은 앱 skill이다.
  deployed: readonly SkillDeployment[];
};

type SkillSnapshot = {
  // prompt의 skill 목록 재료다. 끈 skill도 enabled false로 남는다.
  skills: readonly { name: string; description: string; enabled: boolean }[];
  skipped: readonly SkillSkipped[];
  reader: SkillReader;
};

// tooLarge는 크기 상한을 넘어 읽지 않은 딸린 file 이름이다. 없는 file과 다른 이유로 실패를 알린다.
type Fixed = {
  body: string;
  files: Map<string, string>;
  tooLarge: ReadonlySet<string>;
};

export async function createSkillSnapshot(
  deps: SkillSnapshotDeps,
  session: SkillSession,
): Promise<SkillSnapshot> {
  const global = await deps.global();
  const layer = await deps.workspace(session.workspace);
  const shared = await deps.shared(
    gatherDeployments({
      global: global.deployed,
      workspace: layer.deployed,
      agent: session.deployed,
    }),
    session.workspace,
  );
  const found = discoverSkills(
    deps.port,
    {
      shared,
      bundled: deps.builtin_root,
      registered: global.roots,
      personal: deps.personal_store,
      workspace: layer.workspace_skills,
      workspaceData: layer.workspace_data,
    },
    {
      kind: session.kind,
      off: [...new Set([...global.off, ...layer.off])],
    },
  );
  // agent 정의가 끈 skill은 꺼진다. 끌 수 없는 내장 skill은 남는다.
  const entries: readonly SkillEntry[] = found.entries.map((entry) => ({
    ...entry,
    enabled: entry.enabled && skillReceived(entry, session.off),
  }));
  const skipped = found.skipped;

  const fixed = new Map<string, Fixed>();
  for (const entry of entries) {
    if (!entry.enabled) continue;
    const read =
      entry.source === "shared"
        ? sharedFixed(
            shared.find((one) => sharedPathOf(one) === entry.bundle_path),
          )
        : readFixed(deps.port, entry);
    if (read !== null) fixed.set(entry.name, read);
  }

  const reader: SkillReader = {
    read(id, name, path) {
      if (id !== session.id) {
        return Promise.resolve(
          err({ code: "not_found", message: "no skill list for this session" }),
        );
      }
      const entry = entries.find((one) => one.name === name);
      if (entry === undefined) {
        return Promise.resolve(
          err({ code: "not_found", message: `skill ${name} does not exist` }),
        );
      }
      if (!entry.enabled) {
        return Promise.resolve(
          err({ code: "forbidden", message: `skill ${name} is turned off` }),
        );
      }
      const one = fixed.get(name);
      if (one === undefined) {
        return Promise.resolve(
          err({
            code: "unavailable",
            message: `skill ${name} could not be read`,
          }),
        );
      }
      if (path === undefined) return Promise.resolve(ok(one.body));
      // SKILL.md는 본문 그 자체다. model이 실제로 보낸 `./SKILL.md`, `.`, `/`도 같은 것을 가리켰다.
      const bundled = path.replace(/^(?:\.\/|\/)+/, "");
      if (bundled === "" || bundled === "." || bundled === SKILL_MANIFEST) {
        return Promise.resolve(ok(one.body));
      }
      if (one.tooLarge.has(bundled)) {
        return Promise.resolve(
          err({
            code: "unavailable",
            message: `skill ${name} file ${path} is larger than ${SKILL_BODY_MAX_BYTES / 1024} KiB, so it cannot be read; tell the person the skill must split it into smaller bundled .md files`,
          }),
        );
      }
      const file = one.files.get(bundled);
      return Promise.resolve(
        file === undefined
          ? err({
              code: "not_found",
              message:
                one.files.size === 0
                  ? `skill ${name} has no file ${path} (no bundled files)`
                  : `skill ${name} has no file ${path} (files: ${[...one.files.keys()].sort().join(", ")})`,
            })
          : ok(file),
      );
    },
  };

  return {
    skills: entries.map((entry) => ({
      name: entry.name,
      description: entry.description,
      enabled: entry.enabled,
    })),
    skipped,
    reader,
  };
}

// 공유 skill은 core가 읽어 준 본문이 곧 skill이다. 다른 컴퓨터의 앱이면 명령에 `--on <컴퓨터>`를 붙이라고 머리에 한 줄 덧붙인다.
function sharedFixed(skill: SharedSkill | undefined): Fixed | null {
  if (skill === undefined) return null;
  const raw = bodyOf(skill.skill_md);
  if (raw === null) return null;
  const where = skill.machine_name ?? skill.machine;
  const body =
    skill.machine === undefined
      ? raw
      : `> This app runs on computer "${where}" (${skill.machine}). Pass \`--on ${JSON.stringify(where)}\` (or \`--on ${skill.machine}\`) when calling its commands.\n\n${raw}`;
  return {
    body,
    files: new Map(skill.files.map((file) => [file.name, file.text])),
    tooLarge: new Set(),
  };
}

// SKILL.md 본문(frontmatter 뒤)과 딸린 `.md` 파일을 읽어 둔다. 딸린 파일은 읽기만 하고 실행하지 않는다. 본문을 온전히
// 못 읽거나 보관소가 던지면 그 skill은 읽을 수 없다.
function readFixed(port: SkillFiles, entry: SkillEntry): Fixed | null {
  try {
    const manifest = port.read(
      joinPath(entry.bundle_path, SKILL_MANIFEST),
      SKILL_BODY_MAX_BYTES,
    );
    if (manifest === null || !manifest.complete) return null;
    const body = bodyOf(manifest.text);
    if (body === null) return null;
    const files = new Map<string, string>();
    const tooLarge = new Set<string>();
    // SKILL.md는 담지 않는다. 본문은 `body`이고, reader가 그 이름을 본문으로 돌려준다. `files`는 본문 옆에 딸린
    // file만이라 실패 문장의 목록이 곧 model이 고를 수 있는 이름이다.
    for (const name of port.list(entry.bundle_path) ?? []) {
      if (
        name.startsWith(".") ||
        name === SKILL_MANIFEST ||
        !name.endsWith(".md")
      )
        continue;
      const path = joinPath(entry.bundle_path, name);
      if (port.kind(path) !== "file") continue;
      const read = port.read(path, SKILL_BODY_MAX_BYTES);
      if (read === null) continue;
      if (read.complete) files.set(name, read.text);
      else tooLarge.add(name);
    }
    return { body, files, tooLarge };
  } catch {
    return null;
  }
}

// frontmatter 다음 줄부터가 본문이다. 형식 검사는 발견이 했다.
function bodyOf(source: string): string | null {
  const lines = source.split("\n");
  if (lines[0]?.replace(/\r$/, "") !== "---") return null;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].replace(/\r$/, "") === "---") {
      return lines.slice(i + 1).join("\n");
    }
  }
  return null;
}

// turn이 처음 skill을 읽을 때 판을 고정하는 reader다. agent가 켠 skill(`enabled`)만 읽는다.
export function turnSkillReader(
  deps: SkillSnapshotDeps,
  session: {
    id: string;
    workspace: AgentWorkspace | null;
    deployed: readonly SkillDeployment[];
  },
  enabled: readonly string[],
): SkillReader {
  let snapshot: Promise<SkillSnapshot> | undefined;
  return {
    async read(id, name, path) {
      if (!enabled.includes(name)) {
        return err({
          code: "forbidden",
          message: `skill ${name} is not available to this agent`,
        });
      }
      snapshot ??= createSkillSnapshot(deps, {
        id: session.id as Id<"ses">,
        kind: workspaceKindOf(session.workspace),
        workspace: session.workspace,
        off: [],
        deployed: session.deployed,
      });
      return (await snapshot).reader.read(id, name, path);
    },
  };
}
