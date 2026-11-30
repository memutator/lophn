import { ok, type Result } from "../../../base/mod.ts";
import { appCatalog, type Catalog } from "../../../protocol/a2ui/mod.ts";
import { type Id, idSchema } from "../../../protocol/base/ids.ts";
import type {
  AgentWorkspace,
  SkillDeployment,
} from "../../../protocol/lophn-agent/mod.ts";
import { appReached } from "../extensions/deployments.ts";

export function sessionAppCatalogs(input: {
  workspace: AgentWorkspace | null;
  apps: readonly {
    app: Id<"app">;
    components: Parameters<typeof appCatalog>[1];
  }[];
  reached(app: Id<"app">): boolean;
}): Catalog[] {
  const { workspace, apps, reached } = input;
  return apps
    .filter(
      ({ app, components }) =>
        components.length > 0 &&
        (workspace?.kind === "app" ? workspace.id === app : reached(app)),
    )
    .sort((a, b) => (a.app < b.app ? -1 : a.app > b.app ? 1 : 0))
    .map(({ app, components }) => appCatalog(app, components));
}

export async function readSessionAppCatalogs(
  workspace: AgentWorkspace | null,
  received: readonly SkillDeployment[],
  read: (app: Id<"app">) => Promise<
    Result<{
      public_skills?: readonly string[] | undefined;
      components?:
        | readonly (Omit<Parameters<typeof appCatalog>[1][number], "props"> & {
            props?: unknown;
          })[]
        | undefined;
    }>
  >,
): Promise<Result<Catalog[]>> {
  const candidates =
    workspace?.kind === "app"
      ? [workspace.id]
      : [...new Set(received.map(({ app }) => app))];
  const apps = [];
  const reached = new Set<Id<"app">>();
  for (const candidate of candidates) {
    const parsed = idSchema("app").safeParse(candidate);
    if (!parsed.success) continue;
    const app = parsed.data as Id<"app">;
    const found = await read(app);
    if (!found.ok) {
      if (found.error.code === "not_found") continue;
      return found;
    }
    if (appReached(received, app, found.value.public_skills ?? []))
      reached.add(app);
    // apps/tools reports schemas from the validated active declaration.
    apps.push({
      app,
      components: (found.value.components ?? []) as Parameters<
        typeof appCatalog
      >[1],
    });
  }
  return ok(
    sessionAppCatalogs({ workspace, apps, reached: (app) => reached.has(app) }),
  );
}
