// 떠 있는 패널(float)은 desk가 아니라 창의 것이 되었다(shell renderer `shell/float-model.ts`). 저장된 layout 파일
// (`shell/workspaces/<key>.json`, 판 13·15)의 desk마다 있던 `floats`를 창의 float 파일(`shell/global-floats.json`, 판 5)로 옮기고
// desk에서 지운다. 판 15는 판 16으로 올리고, 판 13(옛 project 명령이 남은 파일)은 판을 그대로 두어 shell main이 명령을 옮기며
// 판을 올리게 한다. 앱 panel 값을 옮기는 `shell.app-panel-one-screen`(판 14→15, 전역 float 4→5) 뒤에 돈다.
// - 옮긴 float은 그 layout 파일의 workspace(파일 이름 `home` | `prj_…` | `app_…`, 다른 기계면 `-mch_…`가 붙는다)를 지닌다.
// - 창의 float은 20개까지다. 넘거나 float 파일이 다른 판·손상이면 그 float의 탭을 그 desk 탭 줄 끝에 둔다(탭을 잃지 않는다).
// 다른 판과 손상된 layout 파일은 건드리지 않는다. 다시 돌아도 같다(옮길 float이 없으면 아무것도 쓰지 않는다).
import { readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { err, errorCode, ok, type Result } from "../../../../base/mod.ts";
import { appPanelFloatRectsSetting } from "../../../config/shell-settings.ts";
import type { DataStep } from "../../../storage/migration/mod.ts";
import { rewriteSavedJson } from "./app-screen-steps.ts";
import type { WiringFactory } from "./context.ts";

const FLOATS_MAX = 20;
const GLOBAL_FLOATS_VERSION = 5;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** layout 파일 이름(`.json` 뺀 것)의 workspace. 모르는 모양이면 null이다. */
export function workspaceOfLayoutName(
  name: string,
): Record<string, string> | null {
  const match =
    /^(home|prj_[0-9a-z]+|app_[0-9a-z]+)(?:-(mch_[0-9a-z]+))?$/.exec(name);
  if (match === null) return null;
  const [, key, machine] = match as unknown as [string, string, string?];
  const base: Record<string, string> =
    key === "home"
      ? { kind: "home" }
      : key.startsWith("prj_")
        ? { kind: "project", id: key }
        : { kind: "app", id: key };
  return machine === undefined ? base : { ...base, machine };
}

export interface LayoutFile {
  readonly name: string;
  readonly text: string;
}

/**
 * layout 파일들과 float 파일을 옮긴 뒤의 텍스트. 바뀐 layout 파일만 돌려주고, float 파일은 바뀌었을 때만 있다(없던 파일이면 새로
 * 짓는다).
 */
export function movedLayoutFloats(
  layouts: readonly LayoutFile[],
  globalText: string | null,
): { layouts: Map<string, string>; global: string | null } {
  let global: Record<string, unknown> | null;
  if (globalText === null) {
    global = { schema_version: GLOBAL_FLOATS_VERSION, floats: [] };
  } else {
    try {
      const parsed: unknown = JSON.parse(globalText);
      global =
        isRecord(parsed) &&
        parsed["schema_version"] === GLOBAL_FLOATS_VERSION &&
        Array.isArray(parsed["floats"])
          ? parsed
          : null;
    } catch {
      global = null;
    }
  }
  const floats: unknown[] =
    global === null ? [] : [...(global["floats"] as unknown[])];
  const out = new Map<string, string>();
  for (const { name, text } of layouts) {
    let file: unknown;
    try {
      file = JSON.parse(text);
    } catch {
      continue;
    }
    if (!isRecord(file) || !isRecord(file["desks"])) continue;
    const version = file["schema_version"];
    if (version !== 13 && version !== 15) continue;
    const workspace = workspaceOfLayoutName(name);
    const desks: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(file["desks"])) {
      if (!isRecord(value)) {
        desks[key] = value;
        continue;
      }
      const { floats: deskFloats, ...rest } = value;
      const tabs = Array.isArray(rest["tabs"]) ? [...rest["tabs"]] : [];
      for (const item of Array.isArray(deskFloats) ? deskFloats : []) {
        if (!isRecord(item) || !isRecord(item["tab"])) continue;
        if (
          global !== null &&
          workspace !== null &&
          floats.length < FLOATS_MAX
        ) {
          floats.push({ ...item, workspace });
        } else {
          tabs.push(item["tab"]);
        }
      }
      desks[key] = { ...rest, tabs };
    }
    out.set(
      name,
      JSON.stringify({
        ...file,
        schema_version: version === 15 ? 16 : 13,
        desks,
      }),
    );
  }
  const moved =
    global !== null && floats.length !== (global["floats"] as unknown[]).length;
  return {
    layouts: out,
    global: moved ? JSON.stringify({ ...global, floats }) : null,
  };
}

async function replace(path: string, text: string): Promise<void> {
  const mode = await stat(path).then(
    (found) => found.mode & 0o777,
    () => 0o600,
  );
  await writeFile(`${path}.tmp`, text, { mode });
  await rename(`${path}.tmp`, path);
}

export const shellLayoutFloatsStep: DataStep = {
  id: "shell.layout-global-floats",
  async run(root): Promise<Result<void>> {
    try {
      const folder = `${root}/shell/workspaces`;
      const names = await readdir(folder).catch((thrown: unknown) => {
        if (errorCode(thrown) === "ENOENT") return [];
        throw thrown;
      });
      const layouts: LayoutFile[] = [];
      for (const file of names) {
        if (!file.endsWith(".json")) continue;
        layouts.push({
          name: file.slice(0, -".json".length),
          text: await readFile(`${folder}/${file}`, "utf8"),
        });
      }
      const globalPath = `${root}/shell/global-floats.json`;
      const globalText = await readFile(globalPath, "utf8").catch(
        (thrown: unknown) => {
          if (errorCode(thrown) === "ENOENT") return null;
          throw thrown;
        },
      );
      const moved = movedLayoutFloats(layouts, globalText);
      // float 파일을 먼저 쓴다. layout만 바뀌고 float 파일 쓰기가 실패하면 float을 잃는다.
      if (moved.global !== null) await replace(globalPath, moved.global);
      for (const [name, text] of moved.layouts) {
        await replace(`${folder}/${name}.json`, text);
      }
      return ok(undefined);
    } catch {
      return err({
        code: "unavailable",
        message: "shell layout 파일의 float을 창의 float 파일로 옮기지 못했다",
      });
    }
  },
};

function removeLayoutQuickLaunch(layout: Record<string, unknown>): boolean {
  if (!isRecord(layout.desks)) return false;
  if (layout.schema_version === 13 && Object.hasOwn(layout, "quick")) {
    // Shell main still needs version 13 to import the project commands.
    delete layout.quick;
    return true;
  }
  if (layout.schema_version !== 16) return false;
  delete layout.quick;
  layout.schema_version = 17;
  return true;
}

function removeSettingsQuickLaunch(settings: Record<string, unknown>): boolean {
  const hasLaunch = Object.hasOwn(settings, "shell.app_launch");
  if (!hasLaunch && !Object.hasOwn(settings, "shell.quick_launch"))
    return false;

  const launch = settings["shell.app_launch"];
  if (isRecord(launch)) {
    const setting = appPanelFloatRectsSetting;
    const rects = Object.fromEntries(
      Object.entries(launch).flatMap(([app, item]) =>
        isRecord(item) && item.rect !== undefined ? [[app, item.rect]] : [],
      ),
    );
    const parsed = setting.type.safeParse(rects);
    if (parsed.success && Object.keys(parsed.data).length > 0) {
      settings[setting.key] = parsed.data;
    }
  }
  delete settings["shell.app_launch"];
  delete settings["shell.quick_launch"];
  return true;
}

export const removeQuickLaunchStep: DataStep = {
  id: "shell.remove-quick-launch",
  async run(root) {
    try {
      const folder = `${root}/shell/workspaces`;
      const files = await readdir(folder, { withFileTypes: true }).catch(
        (thrown: unknown) => {
          if (errorCode(thrown) === "ENOENT") return [];
          throw thrown;
        },
      );
      for (const file of files) {
        if (file.isFile() && file.name.endsWith(".json")) {
          await rewriteSavedJson(
            `${folder}/${file.name}`,
            removeLayoutQuickLaunch,
          );
        }
      }
      await rewriteSavedJson(
        `${root}/settings.json`,
        removeSettingsQuickLaunch,
      );
      return ok(undefined);
    } catch {
      return err({
        code: "unavailable",
        message: "could not replace the old quick launch settings and layouts",
      });
    }
  },
};

// `shell.app-panel-one-screen`(app-screen-steps) 뒤에 둔다: 그 step이 판 14 layout과 판 4 float 파일의 앱 panel 값을 옮긴 뒤에
// desk float을 옮겨야 옮긴 float의 앱 panel도 새 모양이다.
export const shellLayoutFloatsWiring: WiringFactory = () => ({
  name: "shell-layout-floats",
  dataSteps: [shellLayoutFloatsStep, removeQuickLaunchStep],
});
