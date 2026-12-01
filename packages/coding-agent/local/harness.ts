// `lophn harness`: 이 컴퓨터의 harness를 감지하고 harness의 전역 설정에 hook을 놓거나 지우고 지운 skill의 옛 사본을 지운다.
// core를 부르지 않는 local 명령이라 token이 없어도 돈다(Settings와 shell main이 exec로 부른다).
import { err, ok } from "../../base/mod.ts";
import { appSkills } from "../../protocol/apps/declaration/read.ts";
import {
  codingAgentsBuiltinSkills,
  codingAgentsSkillPlaces,
} from "../../protocol/coding-agent/coding-agents.ts";
import {
  type HarnessAccountHarness,
  harnessAccountSync,
} from "../../protocol/coding-agent/harness-accounts.ts";
import type { HarnessId } from "../../protocol/coding-agent/harness-id.ts";
import { settingsList } from "../../protocol/config/mod.ts";
import {
  CODING_DEPLOYED_SKILLS_SETTING_KEY,
  harnessDeployedSkillsSchema,
  INITIAL_HARNESS_SKILLS,
} from "../../protocol/lophn-agent/skill-settings.ts";
import type { SharedSkill } from "../harnesses/mod.ts";
import { LOPHN_AGENT_SKILL } from "../skills/lophn-agent.ts";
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
    summary: "Copy the skills deployed to coding agents into harnesses",
    description:
      "Reads the skills deployed to coding agents (lophn skill deploy --to harness:<id>) and copies each into the skill folder of its harness: the person's home (user scope), the project folders and lophn worktrees (project scope), and the lophn account folders of Claude Code (account). " +
      "Only harnesses whose lophn hook is installed receive copies; the lophn-agent-protocol and lophn-team skills are deployed to every harness when its hook is first placed. " +
      "Only folders lophn wrote (they hold a .lophn-shared file) are overwritten or removed; a folder of yours with the same name is skipped. With no deployment list saved yet nothing is removed. Needs lophn running.",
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
      // 저장한 목록이 없는 것(새 settings)은 비운 것이 아니다. 아무것도 쓰지도 지우지도 않는다.
      if (entry?.chosen === undefined || entry.chosen === null) {
        await syncAccountFolders(ctx, "ensure");
        return ok([]);
      }
      const parsed = harnessDeployedSkillsSchema.safeParse(entry.chosen);
      if (!parsed.success) {
        return err({
          code: "invalid_input",
          message: `${CODING_DEPLOYED_SKILLS_SETTING_KEY} is not a valid deployment list; no skill folder was changed`,
        });
      }
      const deployed = parsed.data;
      // route 입력의 상한이다. 앱의 public skill과 내장 skill은 기록에 이름이 적힌 것만 읽는다(runHarnessSyncSkills).
      // 이 컴퓨터 앱과 다른 컴퓨터 앱(`<data>/remote-skills/` 캐시)을 함께 읽는다.
      const apps = [
        ...new Set(
          deployed.flatMap((one) =>
            one.source.kind === "app" && one.source.machine === undefined
              ? [one.source.app]
              : [],
          ),
        ),
      ].slice(0, 64);
      const remoteSeen = new Set<string>();
      const remoteApps: { machine: string; app: string }[] = [];
      for (const one of deployed) {
        if (one.source.kind !== "app" || one.source.machine === undefined) {
          continue;
        }
        const k = `${one.source.machine}\0${one.source.app}`;
        if (remoteSeen.has(k)) continue;
        remoteSeen.add(k);
        remoteApps.push({ machine: one.source.machine, app: one.source.app });
      }
      const builtin = [
        ...new Set(
          deployed.flatMap((one) =>
            one.source.kind === "lophn" ? [one.source.skill] : [],
          ),
        ),
      ].slice(0, 64);
      const appRead =
        apps.length === 0 && remoteApps.length === 0
          ? { ok: true as const, value: { skills: [] } }
          : await core.read(appSkills, {
              apps,
              ...(remoteApps.length === 0
                ? {}
                : { remote: remoteApps.slice(0, 64) as never }),
            });
      if (!appRead.ok) return appRead;
      const builtinRead =
        builtin.length === 0
          ? { ok: true as const, value: { skills: [] } }
          : await core.read(codingAgentsBuiltinSkills, { names: builtin });
      if (!builtinRead.ok) return builtinRead;
      const places = await core.read(codingAgentsSkillPlaces, {});
      if (!places.ok) return places;
      const skills: (SharedSkill & { machine_name?: string })[] = [
        ...appRead.value.skills.map((skill) => ({
          source: {
            kind: "app" as const,
            app: skill.app,
            skill: skill.name,
            ...(skill.machine === undefined ? {} : { machine: skill.machine }),
          },
          ...(skill.machine_name === undefined
            ? {}
            : { machine_name: skill.machine_name }),
          release: skill.release,
          name: skill.name,
          skill_md: skill.skill_md,
          files: skill.files,
        })),
        ...builtinRead.value.skills.map((skill) => ({
          source: { kind: "lophn" as const, skill: skill.name },
          release: skill.release,
          name: skill.name,
          skill_md: skill.skill_md,
          files: skill.files,
        })),
      ];
      // 두 skill 폴더가 서기 전에는 옛 `lophn-agent` 글을 그 이름으로 둔다.
      for (const name of INITIAL_HARNESS_SKILLS) {
        if (!builtin.includes(name)) continue;
        if (
          skills.some((one) => one.source.kind === "lophn" && one.name === name)
        )
          continue;
        skills.push({
          ...LOPHN_AGENT_SKILL,
          source: { kind: "lophn", skill: name },
          name,
          skill_md: LOPHN_AGENT_SKILL.skill_md.replace(
            /^name: lophn-agent$/m,
            `name: ${name}`,
          ),
        });
      }
      const done = await runHarnessSyncSkills(
        {
          deployed,
          skills,
          places: places.value,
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
