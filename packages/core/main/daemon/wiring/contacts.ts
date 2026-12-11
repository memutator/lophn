// 사람의 연락처 설정과 세션에서 읽는 현재 workspace의 연락처를 연결한다.
import { err, ok, type Result } from "../../../../base/mod.ts";
import {
  type ContactDirectory,
  type ContactTarget,
  type ContactWorkspace,
  contactsCallable,
  contactsChange,
  contactsRead,
  contactWorkspaceKey,
} from "../../../../protocol/lophn-agent/contacts.ts";
import { isLophn } from "../../../../protocol/lophn-agent/mod.ts";
import type { Sql } from "../../../../protocol/server/mod.ts";
import { loadApps } from "../../../apps/registration/store.ts";
import {
  agentContactsSetting,
  changeContactBook,
} from "../../../contacts/book.ts";
import {
  loadLocalSession,
  workspaceOf,
} from "../../../lophn-agent/session/model.ts";
import { loadProjects } from "../../../projects/registry/store.ts";
import { openConnection } from "../../../storage/ledger/mod.ts";
import { routeKey } from "./app-principal.ts";
import type { Built, WiringFactory } from "./context.ts";
import { agentDirectory } from "./lophn-agent-team.ts";

function directoryOf(
  sql: Pick<Sql, "get" | "all">,
  book: ContactDirectory["book"],
): Result<ContactDirectory> {
  const projects = loadProjects(sql);
  if (!projects.ok) return projects;
  const apps = loadApps(sql, "active");
  if (!apps.ok) return apps;
  const workspaces: ContactWorkspace[] = [
    { workspace: null, name: "Home", address: { home: true } },
  ];
  for (const project of projects.value) {
    if (project.status !== "active") continue;
    workspaces.push({
      workspace: { kind: "project", id: project.id },
      name: project.title,
      address: { project: project.name },
    });
  }
  for (const app of apps.value) {
    workspaces.push({
      workspace: { kind: "app", id: app.id },
      name: app.name,
      address: { app: app.slug },
    });
  }
  const active = new Set(
    workspaces.map((one) => contactWorkspaceKey(one.workspace)),
  );
  const targets: ContactTarget[] = agentDirectory(sql)
    .agents()
    .flatMap((info) => {
      if (info.workspace === null && !isLophn(info.id)) return [];
      if (!active.has(contactWorkspaceKey(info.workspace))) return [];
      return [
        {
          agent: info.id,
          workspace: info.workspace,
          name: info.name,
          handle: info.handle,
          ...(info.description === undefined
            ? {}
            : { description: info.description }),
        },
      ];
    });
  return ok({ book, workspaces, targets });
}

export const contactsWiring: WiringFactory = () => ({
  name: "contacts",
  build(ctx) {
    const withSql = <T>(
      use: (sql: Pick<Sql, "get" | "all">) => Result<T>,
    ): Result<T> => {
      const opened = openConnection(ctx.ledgerPath);
      if (!opened.ok) return opened;
      try {
        return use(opened.value.sql);
      } finally {
        opened.value.close();
      }
    };
    const book = () => ctx.settings.get(agentContactsSetting) ?? {};
    return ok<Built>({
      memory: [
        [
          routeKey(contactsRead),
          () => Promise.resolve(withSql((sql) => directoryOf(sql, book()))),
        ],
        [
          routeKey(contactsCallable),
          (who) =>
            Promise.resolve(
              withSql((sql) => {
                const session = who.conditions.session;
                if (session === undefined)
                  return err({
                    code: "forbidden",
                    message: "agent session required",
                  });
                const row = loadLocalSession({ sql }, session);
                if (row === undefined)
                  return err({
                    code: "not_found",
                    message: "session not found",
                  });
                const saved = book();
                const scope = contactWorkspaceKey(workspaceOf(row));
                const contacts = saved[scope];
                if (contacts === undefined || contacts.length === 0)
                  return ok({ contacts: [] });
                const read = directoryOf(sql, saved);
                if (!read.ok) return read;
                const directory = read.value;
                const targets = new Map(
                  directory.targets.map((target) => [target.agent, target]),
                );
                const workspaces = new Map(
                  directory.workspaces.map((workspace) => [
                    contactWorkspaceKey(workspace.workspace),
                    workspace.address,
                  ]),
                );
                if (!workspaces.has(scope)) return ok({ contacts: [] });
                return ok({
                  contacts: contacts.flatMap(({ agent, ...entry }) => {
                    const target = targets.get(agent);
                    if (target === undefined) return [];
                    const workspace = workspaces.get(
                      contactWorkspaceKey(target.workspace),
                    );
                    if (workspace === undefined) return [];
                    const { handle, name, description } = target;
                    return [{ ...entry, handle, name, description, workspace }];
                  }),
                });
              }),
            ),
        ],
        [
          routeKey(contactsChange),
          (_who, input) => {
            const parsed = contactsChange.input.safeParse(input);
            if (!parsed.success)
              return Promise.resolve(
                err({
                  code: "invalid_input",
                  message: "invalid contact change",
                }),
              );
            return Promise.resolve(
              withSql((sql) => {
                const read = directoryOf(sql, book());
                if (!read.ok) return read;
                const changed = changeContactBook(
                  read.value,
                  parsed.data.workspace,
                  parsed.data.change,
                );
                if (!changed.ok) return changed;
                const saved = ctx.settingsUpdate([
                  {
                    key: agentContactsSetting.key,
                    action: "set",
                    value: changed.value,
                  },
                ]);
                if (!saved.ok) return saved;
                if (saved.value.rejected.length > 0)
                  return err({
                    code: "conflict",
                    message: "contact settings were rejected",
                  });
                return ok({ book: changed.value });
              }),
            );
          },
        ],
      ],
    });
  },
});
