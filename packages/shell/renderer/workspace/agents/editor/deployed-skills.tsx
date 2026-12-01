// 배포한 앱 skill 목록. 이 컴퓨터와 다른 컴퓨터의 앱 public skill 하나를 이 층(전역, workspace, agent, coding agents)에
// 배포하거나 거둔다. 층마다 이 목록 하나를 쓴다: 이 컴퓨터 앱은 기록만 두고, 다른 컴퓨터 앱은 core가 사본을 캐시한다.

import { t } from "@lophn/i18n";
import { Menu, Tooltip } from "@lophn/ui/overlay";
import { Button } from "@lophn/ui/primitives";
import { useEffect, useState } from "react";

import type { SkillDeployment } from "../../../../../protocol/lophn-agent/skill-settings.ts";
import { shortId } from "../../../desktop/connection/waiting/model.ts";
import {
  machineItemOf,
  useMachinesView,
} from "../../../desktop/machines/context.tsx";
import { useMachineHub } from "../../../desktop/machines/scope.tsx";
import { actionIcons } from "../../../icons/mod.ts";
import { readDeployable } from "../core-extensions.ts";
import { createLink } from "../core-link.ts";
import type { DeployableList, DeployableSkill } from "../views.ts";
import styles from "./agent-editor.module.css";

interface DeployedSkillsProps {
  /** 이 층에 배포한 skill. */
  readonly entries: readonly SkillDeployment[];
  /** 배포할 수 있는 skill 전부(이 컴퓨터). 읽는 중이거나 읽지 못했으면 null이다. */
  readonly deployable: DeployableList | null;
  /** 바꾼 새 목록. 저장은 부르는 쪽이 한다. */
  readonly onChange: (next: readonly SkillDeployment[]) => void;
}

const same = (
  a: Pick<SkillDeployment, "app" | "skill" | "machine">,
  b: Pick<SkillDeployment, "app" | "skill" | "machine">,
): boolean =>
  (a.machine ?? "") === (b.machine ?? "") &&
  a.app === b.app &&
  a.skill === b.skill;

const keyOf = (
  entry: Pick<SkillDeployment, "app" | "skill" | "machine">,
): string =>
  entry.machine === undefined
    ? `${entry.app}/${entry.skill}`
    : `${entry.machine}/${entry.app}/${entry.skill}`;

/** 연결된 다른 컴퓨터의 public 앱 skill까지 합쳐 배포 목록으로 낸다. hub가 없거나 연결된 컴퓨터가 없으면 이 컴퓨터 목록 그대로다. */
function useDeployableWithRemote(
  local: DeployableList | null,
): DeployableList | null {
  const hub = useMachineHub();
  const view = useMachinesView();
  const [remote, setRemote] = useState<readonly DeployableSkill[]>([]);
  const [remoteAppNames, setRemoteAppNames] = useState<
    ReadonlyMap<string, string>
  >(new Map());
  const connected = (view?.machines ?? [])
    .filter((one) => one.status === "connected")
    .map((one) => one.id)
    .join(",");

  useEffect(() => {
    if (hub === null || connected === "") {
      setRemote([]);
      setRemoteAppNames(new Map());
      return;
    }
    let live = true;
    const ids = connected.split(",");
    void Promise.all(
      ids.map(async (machine) => {
        const result = await readDeployable(
          createLink(hub.get(machine).core, () => ""),
        );
        return [machine, result.ok ? result.value : null] as const;
      }),
    ).then((found) => {
      if (!live) return;
      const skills: DeployableSkill[] = [];
      const names = new Map<string, string>();
      for (const [machine, list] of found) {
        if (list === null) continue;
        const machineName =
          machineItemOf(view, machine).name || shortId(machine);
        for (const [appId, appName] of list.appNames ?? []) {
          names.set(`${machine}/${appId}`, appName);
        }
        for (const one of list) {
          skills.push({ ...one, machine, machineName });
        }
      }
      setRemote(skills);
      setRemoteAppNames(names);
    });
    return () => {
      live = false;
    };
  }, [hub, connected, view]);

  if (local === null) return null;
  const machineNames = new Map<string, string>(local.machineNames);
  for (const one of view?.machines ?? []) {
    if (one.name !== "") machineNames.set(one.id, one.name);
  }
  const appNames = new Map<string, string>(local.appNames);
  for (const [k, v] of remoteAppNames) appNames.set(k, v);
  return Object.assign([...local, ...remote], { appNames, machineNames });
}

/** [Deploy skill] 단추. 더할 skill이 없으면 눌리지 않고 왜 없는지 말한다. 목록과 떨어져 제목 줄에 놓을 수 있다. */
export function DeploySkillMenu({
  entries,
  deployable: localDeployable,
  onChange,
}: DeployedSkillsProps) {
  const deployable = useDeployableWithRemote(localDeployable);
  const open = (deployable ?? []).filter(
    (one) => !entries.some((entry) => same(entry, one)),
  );
  const why =
    open.length > 0 || deployable === null
      ? undefined
      : deployable.length === 0
        ? t("agents.notice.deploy-none")
        : t("agents.notice.deploy-all");
  const menu = (
    <Menu
      trigger={
        <Button
          size="sm"
          icon={actionIcons.add}
          disabled={open.length === 0}
          data-action="deploy-skill"
        >
          {t("agents.button.deploy-skill")}
        </Button>
      }
      items={open.map((one) => ({
        id: keyOf(one),
        label:
          one.machineName === undefined
            ? `${one.appName}: ${one.skill}`
            : `${one.appName}: ${one.skill} (${one.machineName})`,
      }))}
      onSelect={(id) => {
        const picked = open.find((one) => keyOf(one) === id);
        if (picked === undefined) return;
        onChange([
          ...entries,
          {
            app: picked.app,
            skill: picked.skill,
            ...(picked.machine === undefined
              ? {}
              : { machine: picked.machine as `mch_${string}` }),
          },
        ]);
      }}
    />
  );
  // 눌리지 않는 단추는 왜 그런지 말한다.
  return why === undefined ? (
    menu
  ) : (
    <Tooltip content={why}>
      <span data-deploy-menu="">{menu}</span>
    </Tooltip>
  );
}

/** 목록과 단추를 함께 그린다(단추는 목록 아래 오른쪽 끝, MCP server 추가와 같은 자리). */
export function DeployedSkills(props: DeployedSkillsProps) {
  return (
    <div data-deployed-skills="">
      <DeployedList {...props} />
      <div className={styles.rightEnd}>
        <DeploySkillMenu {...props} />
      </div>
    </div>
  );
}

export function DeployedList({
  entries,
  deployable: localDeployable,
  onChange,
}: DeployedSkillsProps) {
  const deployable = useDeployableWithRemote(localDeployable);
  return (
    <div data-deployed-list="">
      {entries.length === 0 ? (
        <p className={styles.note}>{t("agents.empty.deployed-skills")}</p>
      ) : (
        <ul className={styles.toggleList}>
          {entries.map((entry) => {
            const known = deployable?.find((one) => same(entry, one));
            const appName =
              known?.appName ??
              (entry.machine === undefined
                ? deployable?.appNames?.get(entry.app)
                : deployable?.appNames?.get(`${entry.machine}/${entry.app}`));
            const machineName =
              entry.machine === undefined
                ? undefined
                : (known?.machineName ??
                  deployable?.machineNames?.get(entry.machine) ??
                  shortId(entry.machine));
            const chip =
              machineName === undefined
                ? appName
                : appName === undefined
                  ? machineName
                  : `${appName} · ${machineName}`;
            return (
              <li
                key={keyOf(entry)}
                className={styles.deployedRow}
                data-deployed={keyOf(entry)}
                data-gone={
                  known === undefined &&
                  deployable !== null &&
                  entry.machine === undefined
                    ? ""
                    : undefined
                }
              >
                <span className={styles.toggleMain}>
                  <span className={styles.toggleName}>{entry.skill}</span>
                  <span className={styles.toggleDetail}>
                    {known !== undefined
                      ? known.description
                      : deployable === null || entry.machine !== undefined
                        ? ""
                        : t("agents.label.deployed-gone")}
                  </span>
                </span>
                {chip === undefined ? null : (
                  <span className={styles.chip}>{chip}</span>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  icon={actionIcons.remove}
                  onClick={() =>
                    onChange(entries.filter((one) => !same(one, entry)))
                  }
                >
                  {t("agents.button.undeploy-skill")}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
