import { createHash } from "node:crypto";
import { dirname, isAbsolute } from "node:path";
import { err, ok, type Result } from "../../../base/mod.ts";
import { idSchema } from "../../../protocol/base/ids.ts";
import {
  type AgentId,
  isLophn,
  type SkillDeployment,
} from "../../../protocol/lophn-agent/mod.ts";
import {
  type AgentFileDefinition,
  parseAgentFile,
  serializeAgentFile,
} from "./definition-file.ts";
import type { AgentFileSystem, ReadSql } from "./ports.ts";

// 정의 파일을 lophn data root 아래에서 읽고 쓰는 저장소다. 정의는 project나 앱 폴더가 아니라 lophn data의
// `agents/`에 둔다. 파일 IO는 port로 받는다. hash는 파일 글의 sha256이고 CAS가 이것을 비교한다.

export type AgentSlot = { folder: string; file: string };

function fileHash(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export type AgentFile = { text: string; hash: string };

export type AgentStore = {
  root: string;
  read(slot: AgentSlot): Result<AgentFile | null>;
  // 쓴 글의 hash를 돌려준다. expectedHash가 주어지면 쓰기 직전 현재 파일의 hash(없으면 null)와 대조해 다르면 conflict다.
  write(
    slot: AgentSlot,
    text: string,
    expectedHash?: string | null,
  ): Result<string>;
  remove(slot: AgentSlot): Result<void>;
  // 폴더 안의 파일 이름에서 뺀 `agt_...` id들(이름순).
  agentIds(): Result<string[]>;
};

function unavailable(what: string): Result<never> {
  return err({
    code: "unavailable",
    message: `agent file could not be ${what}`,
  });
}

export function createAgentStore(
  files: AgentFileSystem,
  root: string,
): AgentStore {
  const folder = `${root}/agents`;
  const pathOf = (slot: AgentSlot) => `${slot.folder}/${slot.file}`;
  return {
    root,
    read(slot) {
      try {
        const text = files.read(pathOf(slot));
        return ok(text === null ? null : { text, hash: fileHash(text) });
      } catch {
        return unavailable("read");
      }
    },
    write(slot, text, expectedHash) {
      try {
        if (expectedHash !== undefined) {
          const current = files.read(pathOf(slot));
          const currentHash = current === null ? null : fileHash(current);
          if (currentHash !== expectedHash) {
            return err({
              code: "conflict",
              message: "agent file hash changed",
            });
          }
        }
        files.writeAtomic(pathOf(slot), text);
        return ok(fileHash(text));
      } catch {
        return unavailable("written");
      }
    },
    remove(slot) {
      try {
        files.remove(pathOf(slot));
        return ok(undefined);
      } catch {
        return unavailable("removed");
      }
    },
    agentIds() {
      try {
        const ids = files
          .list(folder)
          .filter(
            (name) =>
              name.endsWith(".md") &&
              idSchema("agt").safeParse(name.slice(0, -3)).success,
          )
          .map((name) => name.slice(0, -3));
        return ok(ids.sort());
      } catch {
        return unavailable("listed");
      }
    },
  };
}

export function agentSlotOf(root: string, id: string): AgentSlot {
  return { folder: `${root}/agents`, file: `${id}.md` };
}

// 코드가 data root를 따로 받지 않으면 ledger 파일이 있는 폴더가 data root다(reader도 같은 파일을 연다).
export function dataRootOf(
  sql: ReadSql,
  fixed: string | undefined,
): Result<string> {
  if (fixed !== undefined) return ok(fixed);
  const row = sql.get(
    "select file from pragma_database_list where name = 'main'",
    [],
  );
  const file = row?.["file"];
  // 메모리 DB는 빈 이름이다. Windows 경로는 `\`로 나뉘어 `/`로 자르지 않는다.
  if (typeof file !== "string" || !isAbsolute(file)) {
    return err({ code: "unavailable", message: "ledger location is unknown" });
  }
  return ok(dirname(file));
}

// 정의 파일의 칸 몇 개만 바꿔 다시 쓴다. 다른 칸과 본문은 그대로다. 파일이 없는 agent는 쓰지 않는다. lophn은 파일이 없어도 기본 정의가 있다.
// 읽은 시점의 hash로 CAS 쓰기를 하고, 그 사이 사람이 저장해 conflict가 나면 한 번 다시 읽어 적용한다.
function rewriteAgentFile(
  store: AgentStore,
  agent: AgentId,
  patch: (definition: AgentFileDefinition) => AgentFileDefinition | null,
  defaultName?: string,
): Result<{ changed: boolean; hash: string | null }> {
  const slot = agentSlotOf(store.root, agent);
  const target = {
    agent,
    ...(defaultName === undefined ? {} : { defaultName }),
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const read = store.read(slot);
    if (!read.ok) return read;
    const expectedHash = read.value?.hash ?? null;
    const current = read.value?.text ?? (isLophn(agent) ? "" : null);
    if (current === null) {
      return err({ code: "not_found", message: "agent not found" });
    }
    const parsed = parseAgentFile(current, target);
    if (!parsed.ok) return parsed;
    const next = patch(parsed.value);
    if (next === null) return ok({ changed: false, hash: expectedHash });
    const text = serializeAgentFile(next, target);
    if (!text.ok) return text;
    const written = store.write(slot, text.value, expectedHash);
    if (written.ok) return ok({ changed: true, hash: written.value });
    if (written.error.code !== "conflict" || attempt === 1) return written;
  }
  return err({ code: "conflict", message: "agent file hash changed" });
}

// agent 층의 배포 기록(`deployed_skills`)만 바꿔 쓴다.
export function writeAgentDeployedSkills(
  store: AgentStore,
  agent: AgentId,
  deployed: readonly SkillDeployment[],
): Result<string> {
  const updated = rewriteAgentFile(store, agent, (definition) => ({
    ...definition,
    deployed_skills: [...deployed],
  }));
  return updated.ok ? ok(updated.value.hash ?? "") : updated;
}

// agent 층의 배포 기록(`deployed_skills`)을 최신 파일 기준으로 변환·CAS 저장한다(충돌 시 1회 재시도).
export function updateAgentDeployedSkills(
  store: AgentStore,
  agent: AgentId,
  transform: (
    current: readonly SkillDeployment[],
  ) => readonly SkillDeployment[] | null,
  defaultName?: string,
): Result<boolean> {
  const updated = rewriteAgentFile(
    store,
    agent,
    (definition) => {
      const next = transform(definition.deployed_skills ?? []);
      return next === null
        ? null
        : { ...definition, deployed_skills: [...next] };
    },
    defaultName,
  );
  return updated.ok ? ok(updated.value.changed) : updated;
}
