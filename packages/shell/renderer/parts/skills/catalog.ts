import { useEffect, useState } from "react";
import { appList } from "../../../../protocol/apps/apps.ts";
import { appSkills } from "../../../../protocol/apps/declaration/read.ts";
import type {
  HarnessSkillSource,
  SkillDeployment,
} from "../../../../protocol/lophn-agent/skill-settings.ts";
import type { CoreSource } from "../../desktop/connection/connection.ts";
import {
  followRead,
  type Read,
  readRoute,
} from "../../desktop/connection/core-read.ts";
import { useOptionalEventClient } from "../../desktop/connection/events/hooks.tsx";
import { shortId } from "../../desktop/connection/waiting/model.ts";
import { useMachinesView } from "../../desktop/machines/context.tsx";
import {
  useMachineHub,
  useScopeMachine,
} from "../../desktop/machines/scope.tsx";

type AppSkillSource = Extract<HarnessSkillSource, { kind: "app" }>;
type AppSkillRef = Pick<SkillDeployment, "app" | "skill" | "machine">;

export interface SkillChoice {
  readonly source: HarnessSkillSource;
  readonly label: string;
  readonly description: string;
}

export function appSkillKey(source: AppSkillRef): string {
  return `${appKey(source)}/${source.skill}`;
}

export function skillKey(source: HarnessSkillSource): string {
  return source.kind === "lophn"
    ? `lophn/${source.skill}`
    : appSkillKey(source);
}

function appKey(source: Pick<AppSkillRef, "machine" | "app">): string {
  return source.machine === undefined
    ? source.app
    : `${source.machine}/${source.app}`;
}

export type SkillCatalog = {
  readonly choices: readonly SkillChoice[];
  readonly appNames: ReadonlyMap<string, string>;
  readonly machineNames: ReadonlyMap<string, string>;
  readonly loaded: boolean;
};

export function appSkillName(
  catalog: SkillCatalog,
  source: Pick<AppSkillRef, "machine" | "app">,
): string | undefined {
  return catalog.appNames.get(appKey(source));
}

export function skillMachineName(
  catalog: SkillCatalog,
  source: Pick<AppSkillRef, "machine">,
): string | undefined {
  return source.machine === undefined
    ? undefined
    : catalog.machineNames.get(source.machine) || shortId(source.machine);
}

type MachineApps = {
  readonly apps: ReadonlyMap<AppSkillSource["app"], string>;
  readonly skills: readonly {
    app: AppSkillSource["app"];
    skill: string;
    description: string;
  }[];
};

async function readMachineApps(core: CoreSource): Read<MachineApps> {
  const listed = await readRoute(core, appList, {
    limit: Number.MAX_SAFE_INTEGER,
  });
  if (!listed.ok) return listed;
  const apps = listed.value.apps;
  const active = apps.filter((app) => app.status === "active");
  const skills: MachineApps["skills"][number][] = [];
  for (let at = 0; at < active.length; at += 64) {
    const read = await readRoute(core, appSkills, {
      apps: active.slice(at, at + 64).map((app) => app.id),
    });
    if (!read.ok) return read;
    for (const skill of read.value.skills) {
      skills.push({
        app: skill.app,
        skill: skill.name,
        description: skill.description,
      });
    }
  }
  return {
    ok: true,
    value: { apps: new Map(apps.map((app) => [app.id, app.name])), skills },
  };
}

export function useSkillCatalog(): SkillCatalog {
  const client = useOptionalEventClient();
  const hub = useMachineHub();
  const scope = useScopeMachine();
  const view = useMachinesView();
  const connected = (view?.machines ?? [])
    .filter((machine) => machine.id !== scope && machine.status === "connected")
    .map((machine) => machine.id)
    .join(",");
  const [local, setLocal] = useState<{
    client: typeof client;
    catalog: MachineApps;
  } | null>(null);
  const [remote, setRemote] = useState<ReadonlyMap<string, MachineApps>>(
    new Map(),
  );

  useEffect(() => {
    if (client === null) return;
    const follow = followRead(
      client,
      readMachineApps,
      ["apps", "releases"],
      (loaded) => {
        if (loaded.state === "ready")
          setLocal({ client, catalog: loaded.value });
      },
      () => new Date(),
    );
    return follow.stop;
  }, [client]);

  useEffect(() => {
    if (hub === null || connected === "") return;
    const followers = connected.split(",").map((machine) =>
      followRead(
        hub.get(machine).events,
        readMachineApps,
        ["apps", "releases"],
        (loaded) => {
          if (loaded.state === "ready") {
            setRemote((previous) =>
              new Map(previous).set(machine, loaded.value),
            );
          }
        },
        () => new Date(),
      ),
    );
    return () => {
      for (const follower of followers) follower.stop();
    };
  }, [hub, connected]);

  const current = local?.client === client ? local.catalog : null;
  const machineNames = new Map(
    (view?.machines ?? []).map((item) => [item.id, item.name]),
  );
  const appNames = new Map<string, string>();
  const choices: SkillChoice[] = [];
  const addApps = (
    catalog: MachineApps,
    available: boolean,
    machine?: AppSkillSource["machine"],
  ) => {
    for (const [app, name] of catalog.apps) {
      appNames.set(appKey({ app, machine }), name);
    }
    if (!available) return;
    for (const skill of catalog.skills) {
      const source: AppSkillSource = {
        kind: "app",
        app: skill.app,
        skill: skill.skill,
        ...(machine === undefined ? {} : { machine }),
      };
      const name = appNames.get(appKey(source)) ?? skill.app;
      const group =
        machine === undefined
          ? name
          : `${name} · ${machineNames.get(machine) || shortId(machine)}`;
      choices.push({
        source,
        label: `${group} / ${skill.skill}`,
        description: skill.description,
      });
    }
  };
  if (current !== null) addApps(current, true);
  const online = new Set(connected.split(","));
  for (const [machine, catalog] of remote) {
    if (machine !== scope) addApps(catalog, online.has(machine), machine);
  }
  return { choices, appNames, machineNames, loaded: current !== null };
}
