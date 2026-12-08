// place를 workspace로 부르게 되면서 data root 파일에 남은 옛 이름을 옮기는 wiring이다. ledger의 열과 JSON은
// 각 module의 schema step이 옮기고, 여기는 ledger 밖 파일만 맡는다:
// - `shell/places/<workspace>.json`을 `shell/workspaces/`로 옮기고 판 9의 agent 탭 `work_place`를 `workspace`로
//   바꿔 판 10으로 쓴다. 옮길 자리에 이미 파일이 있으면 덮지 않고 옛 파일을 남긴다.
// artifact-move가 `shell/places`의 판 8을 판 9로 옮긴 뒤에 돌아야 해서 assembly.ts의 WIRINGS에서 그보다 뒤다.
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  rmdir,
  stat,
  writeFile,
} from "node:fs/promises";
import { err, errorCode, ok, type Result } from "../../../../base/mod.ts";
import type { DataStep } from "../../../storage/migration/mod.ts";
import type { WiringFactory } from "./context.ts";

async function readText(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (thrown) {
    if (errorCode(thrown) === "ENOENT") return null;
    throw thrown;
  }
}

async function namesIn(path: string): Promise<string[]> {
  try {
    return await readdir(path);
  } catch (thrown) {
    if (errorCode(thrown) === "ENOENT") return [];
    throw thrown;
  }
}

const exists = (path: string) =>
  lstat(path)
    .then(() => true)
    .catch(() => false);

// 고치는 파일은 원래 mode를 지킨다. 새 파일은 shell과 settings처럼 0600이다.
async function writeAtomic(path: string, text: string): Promise<void> {
  const mode = await stat(path)
    .then((found) => found.mode & 0o777)
    .catch(() => 0o600);
  await writeFile(`${path}.tmp`, text, { mode });
  await rename(`${path}.tmp`, path);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// 이미 적용한 data root가 id를 기록하고 있어 목록에서 뺄 수 없는 옛 data step이다. 설정 key는 `settings.call-policy-drop`이 지운다.
const retiredPolicyRenameStep: DataStep = {
  id: "settings.call-policy-workspaces",
  run: () => Promise.resolve(ok(undefined)),
};

// workflow.yaml 참가자와 flow.ts agent 주소의 `place`를 `workspace`로 바꾸던 step이다. 둘 다 엔진과 같이 없어져 lophn이 읽지 않는다.
// 지금 lophn이 읽는 칸(`coordinator`, `inputs`)에는 workspace 주소가 없다. 적용 기록에 id가 남아 있어 no-op으로 둔다.
const retiredWorkflowWorkspaceStep: DataStep = {
  id: "workflows.participant-workspace",
  run: () => Promise.resolve(ok(undefined)),
};

// agent 탭만 `work_place`를 가진다. 탭이 desk의 tabs·floats·detached 어디에 있든 같다.
function renameAgentTabs(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) renameAgentTabs(item);
    return;
  }
  if (!isRecord(value)) return;
  if (value["kind"] === "agent" && "work_place" in value) {
    value["workspace"] = value["work_place"];
    delete value["work_place"];
  }
  for (const item of Object.values(value)) renameAgentTabs(item);
}

// 판 9가 아닌 파일(손상, 다른 판)은 내용을 고치지 않고 자리만 옮긴다. 읽는 쪽이 지금처럼 거절한다.
export function layoutTextOf(text: string): string {
  let layout: unknown;
  try {
    layout = JSON.parse(text);
  } catch {
    return text;
  }
  if (!isRecord(layout) || layout["schema_version"] !== 9) return text;
  renameAgentTabs(layout);
  layout["schema_version"] = 10;
  return JSON.stringify(layout);
}

// 새 자리에 먼저 쓰고 옛 파일을 지운다. 끊겨 다시 돌면 이미 쓴 파일은 덮지 않는다.
export const workspaceLayoutsStep: DataStep = {
  id: "shell.workspace-layouts",
  async run(root): Promise<Result<void>> {
    const from = `${root}/shell/places`;
    const to = `${root}/shell/workspaces`;
    try {
      const names = (await namesIn(from)).filter((name) =>
        name.endsWith(".json"),
      );
      if (names.length > 0) await mkdir(to, { recursive: true, mode: 0o700 });
      for (const name of names) {
        if (await exists(`${to}/${name}`)) continue;
        const text = await readText(`${from}/${name}`);
        if (text === null) continue;
        await writeAtomic(`${to}/${name}`, layoutTextOf(text));
        await rm(`${from}/${name}`);
      }
      await rmdir(from).catch(() => {});
      return ok(undefined);
    } catch {
      return err({
        code: "unavailable",
        message: "shell layout 파일을 workspace 자리로 옮기지 못했다",
      });
    }
  },
};

export const workspaceRenameWiring: WiringFactory = () => ({
  name: "workspace-rename",
  dataSteps: [
    retiredPolicyRenameStep,
    workspaceLayoutsStep,
    retiredWorkflowWorkspaceStep,
  ],
});
