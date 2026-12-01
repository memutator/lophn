// `lophn harness`: 이 컴퓨터의 harness를 감지하고 harness의 전역 설정에 hook을 놓거나 지우고 지운 skill의 옛 사본을 지운다.
// core를 부르지 않는 local 명령이라 token이 없어도 돈다(Settings와 shell main이 exec로 부른다).
import { err, ok } from "../../base/mod.ts";
import { appSkills } from "../../protocol/apps/declaration/read.ts";
import { settingsList } from "../../protocol/config/mod.ts";
import type { HarnessId } from "../../protocol/coding-agent/harness-id.ts";
import {
  type HarnessAccountHarness,
  harnessAccountSync,
} from "../../protocol/coding-agent/harness-accounts.ts";
import {
  CODING_DEPLOYED_SKILLS_SETTING_KEY,
  deployedSkillsSchema,
} from "../../protocol/lophn-agent/skill-settings.ts";
import {
  harnessDetectInputSchema,
  harnessInstallInputSchema,
  harnessStatusInputSchema,
  harnessUninstallInputSchema,
} from "./harness-input.ts";
import {
  runHarnessDetect,
  runHarnessInstall,
  runHarnessStatus,
  runHarnessSyncSkills,
  runHarnessUninstall,
} from "./harness-run.ts";
import type { LocalCommand, LocalContext } from "./types.ts";

// 기본 폴더를 고친 뒤 등록한 Claude Code·Codex 계정 폴더도 맞춘다. core가 꺼져 있으면 띄우지 않고 건너뛴다: 다음 기동이 맞춘다.
// install·uninstall의 harness는 HarnessId(`claude`)이고 계정 표는 `claude-code`로 적는다.
async function syncAccountFolders(
  ctx: LocalContext,
  start: "ensure" | "running",
  harness?: HarnessId,
): Promise<void> {
  const account: HarnessAccountHarness | null | undefined =
    harness === undefined
      ? undefined
      : harness === "claude"
        ? "claude-code"
        : harness === "codex"
          ? "codex"
          : null;
  if (account === null) return;
  const connected = ctx.core(start);
  if (!connected.ok) return;
  await connected.value
    .read(harnessAccountSync, account === undefined ? {} : { harness: account })
    .catch(() => undefined);
}

async function detect(
  mode: "detect" | "refresh",
  input: Record<string, unknown>,
  ctx: LocalContext,
) {
  const checked = harnessDetectInputSchema.safeParse(input);
  if (!checked.success) {
    return err({
      code: "invalid_input",
      message: "adapters input is not valid",
    } as const);
  }
  return runHarnessDetect(mode, ctx, checked.data.adapters);
}

export const HARNESS_COMMANDS: readonly LocalCommand[] = [
  {
    name: "harness.detect",
    summary: "Find harness executables on this computer",
    description:
      "Looks for each supported harness executable without running it. Nothing is saved.",
    input: harnessDetectInputSchema,
    effect: "read",
    run: (input, ctx) => detect("detect", input, ctx),
  },
  {
    name: "harness.refresh",
    summary: "Find harnesses and check their versions",
    description:
      "Like detect, and also runs each harness once to read its version. Nothing is saved.",
    input: harnessDetectInputSchema,
    effect: "read",
    run: (input, ctx) => detect("refresh", input, ctx),
  },
  {
    name: "harness.install",
    summary: "Place the lophn hook and remove old skill copies",
    description:
      "Writes the lophn hook into a harness's global settings and removes copies of skills lophn no longer ships. With --dry-run nothing is written; the result says what is missing.",
    input: harnessInstallInputSchema,
    effect: "write",
    run: async (input, ctx) => {
      const checked = harnessInstallInputSchema.safeParse(input);
      if (!checked.success) {
        return err({
          code: "invalid_input",
          message: "harness, dry_run or command input is not valid",
        });
      }
      const done = await runHarnessInstall(checked.data, ctx.home, ctx.now());
      if (!done.ok) return done;
      if (checked.data.dry_run !== true) {
        await syncAccountFolders(ctx, "running", checked.data.harness);
      }
      return ok(done.value);
    },
  },
  {
    name: "harness.status",
    summary: "Check whether every harness has the hook placed",
    description:
      "Runs install --dry-run for every harness in one process and lists the results.",
    input: harnessStatusInputSchema,
    effect: "read",
    run: async (input, ctx) => {
      const checked = harnessStatusInputSchema.safeParse(input);
      if (!checked.success) {
        return err({
          code: "invalid_input",
          message: "command input is not valid",
        });
      }
      return await runHarnessStatus(checked.data, ctx.home, ctx.now());
    },
  },
  {
    name: "harness.sync_skills",
    summary: "Copy the app skills deployed to coding agents into harnesses",
    description:
      "Reads the app skills deployed to coding agents (lophn skill deploy --to harness) and copies those public skills into the skill folder of every harness whose lophn hook is installed. " +
      "Also copies the lophn-agent skill (how a harness agent replies to calls) into every harness skill folder, hook or not. " +
      "Only folders lophn wrote (they hold a .lophn-shared file) are overwritten or removed; a folder of yours with the same name is skipped. Needs lophn running.",
    input: harnessDetectInputSchema,
    effect: "write",
    run: async (input, ctx) => {
      const checked = harnessDetectInputSchema.safeParse(input);
      if (!checked.success) {
        return err({
          code: "invalid_input",
          message: "adapters input is not valid",
        });
      }
      const connected = ctx.core();
      if (!connected.ok) return connected;
      const core = connected.value;
      const setting = await core.read(settingsList, {
        keys: [CODING_DEPLOYED_SKILLS_SETTING_KEY],
      });
      if (!setting.ok) return setting;
      const entry = setting.value.settings.find(
        (one) => one.key === CODING_DEPLOYED_SKILLS_SETTING_KEY,
      );
      const parsed = deployedSkillsSchema.safeParse(
        entry?.chosen ?? entry?.default ?? [],
      );
      const deployed = parsed.success ? parsed.data : [];
      // route 입력의 상한이다(앱 id). 이 컴퓨터 앱과 다른 컴퓨터 앱(캐시)의 public skill을 함께 읽어 배포에 이름이 적힌 것만 둔다(runHarnessSyncSkills).
      const localApps = [
        ...new Set(
          deployed
            .filter((one) => one.machine === undefined)
            .map((one) => one.app),
        ),
      ].slice(0, 64);
      const remoteSeen = new Set<string>();
      const remoteApps: { machine: string; app: string }[] = [];
      for (const one of deployed) {
        if (one.machine === undefined) continue;
        const k = `${one.machine}\0${one.app}`;
        if (remoteSeen.has(k)) continue;
        remoteSeen.add(k);
        remoteApps.push({ machine: one.machine, app: one.app });
      }
      const read =
        localApps.length === 0 && remoteApps.length === 0
          ? { ok: true as const, value: { skills: [] } }
          : await core.read(appSkills, {
              apps: localApps,
              ...(remoteApps.length === 0
                ? {}
                : { remote: remoteApps.slice(0, 64) as never }),
            });
      if (!read.ok) return read;
      const done = await runHarnessSyncSkills(
        {
          skills: read.value.skills,
          deployed,
          adapters: checked.data.adapters,
        },
        ctx.home,
        ctx.now(),
      );
      if (done.ok) await syncAccountFolders(ctx, "ensure");
      return done;
    },
  },
  {
    name: "harness.uninstall",
    summary: "Remove the lophn hook from a harness's global settings",
    description:
      "Removes only lophn's own entries from the harness's global settings.",
    input: harnessUninstallInputSchema,
    effect: "write",
    run: async (input, ctx) => {
      const checked = harnessUninstallInputSchema.safeParse(input);
      if (!checked.success) {
        return err({
          code: "invalid_input",
          message: "harness input is not valid",
        });
      }
      const done = await runHarnessUninstall(checked.data, ctx.home);
      if (done.ok)
        await syncAccountFolders(ctx, "running", checked.data.harness);
      return done;
    },
  },
];
