// 위치(project 폴더, lophn worktree, 앱 source)마다 연락처 file을 쓴다(`core/contacts`). 기동 때 한 번 다 쓰고,
// agent·연락처·worktree와 원본 workspace 주소가 바뀌면 닿는 위치를 다시 쓴다.
// card는 machine 자격으로 읽는다(`a2a-lists`와 같은 읽기).
import {
  lstat,
  mkdir,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { err, ok, type Result } from "../../../../base/mod.ts";
import {
  type ContactDirectory,
  type ContactTarget,
  type ContactWorkspace,
  contactsChange,
  contactsRead,
  contactWorkspaceKey,
} from "../../../../protocol/lophn-agent/contacts.ts";
import {
  type AgentCard,
  agentCards,
  isLophn,
  type Workspace,
} from "../../../../protocol/lophn-agent/mod.ts";
import type {
  AuthenticatedContext,
  Sql,
} from "../../../../protocol/server/mod.ts";
import { workspaceDataFolder } from "../../../agent-workspaces/workspace/data-folder.ts";
import { loadApps } from "../../../apps/registration/store.ts";
import { codingAgentsSetting } from "../../../config/mod.ts";
import {
  agentContactsSetting,
  changeContactBook,
} from "../../../contacts/book.ts";
import {
  type ContactsFs,
  type ContactsLocation,
  createContacts,
} from "../../../contacts/mod.ts";
import {
  projectFolderPaths,
  projectIds,
  projectStatusOf,
} from "../../../projects/lookups.ts";
import { loadProjects } from "../../../projects/registry/store.ts";
import { runGit } from "../../../projects/worktrees/git.ts";
import { loadProjectWorktrees } from "../../../projects/worktrees/store.ts";
import {
  type LedgerConnection,
  openConnection,
} from "../../../storage/ledger/mod.ts";
import { routeKey } from "./app-principal.ts";
import type { WiringFactory } from "./context.ts";
import { agentDirectory } from "./lophn-agent-team.ts";

const CONTACTS_PRINCIPAL = "machine:contacts";
const CONTACTS_CONTEXT: AuthenticatedContext = {
  principal: CONTACTS_PRINCIPAL,
  actor: "machine",
  scope: { operations: [agentCards.name], targets: {} },
  conditions: {},
  credential_ref: CONTACTS_PRINCIPAL,
};

// 변경이 몰려 오면 한 번에 쓴다.
const COLLECT_MS = 300;
// agent 정의가 바뀌거나 coding agent 목록이 바뀌면 모든 위치의 내용이 달라질 수 있다.
const EVERYWHERE = new Set([
  "agents",
  "harness_catalog",
  "plugins",
  "projects",
  "apps",
]);
// id가 workspace(prj, app)인 변경은 그 workspace의 위치만 다시 쓴다. worktrees의 id도 project다.
const PER_WORKSPACE = new Set(["worktrees"]);

function missingFile(cause: NodeJS.ErrnoException): null {
  if (cause.code === "ENOENT") return null;
  throw cause;
}

async function readRegularFile(path: string): Promise<string | null> {
  const info = await lstat(path).catch(missingFile);
  if (info === null) return null;
  if (!info.isFile()) throw new Error(`Not a regular file: ${path}`);
  return await readFile(path, "utf8").catch(missingFile);
}

const nodeFs: ContactsFs = {
  read: readRegularFile,
  isDirectory: async (path) =>
    await stat(path).then(
      (info) => info.isDirectory(),
      () => false,
    ),
  mkdir: async (path, recursive = false) => {
    await mkdir(path, { recursive }).catch((cause: NodeJS.ErrnoException) => {
      if (cause.code !== "EEXIST") throw cause;
    });
    if (!(await lstat(path)).isDirectory())
      throw new Error(`Not a regular directory: ${path}`);
  },
  create: async (path, text) => {
    await writeFile(path, text, { flag: "wx" }).catch(
      (cause: NodeJS.ErrnoException) => {
        if (cause.code !== "EEXIST") throw cause;
      },
    );
  },
  write: async (path, text) => {
    await readRegularFile(path);
    await writeFile(path, text);
  },
  async isUntrackedOrIgnored(root, path) {
    const git = await runGit(root, [
      "--no-optional-locks",
      "status",
      "--porcelain=v1",
      "--untracked-files=all",
      "--ignored",
      "-z",
      "--",
      path,
    ]);
    // A staged removal can also have an untracked copy at the same path.
    return git.code === 0 && /^(\?\?|!!) [^\0]+\0$/.test(git.stdout);
  },
  async remove(path) {
    await unlink(path).catch(missingFile);
  },
  rename,
};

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

type Change = { name: string; id: string | null };

export const contactsWiring: WiringFactory = () => {
  let connection: LedgerConnection | undefined;
  let off: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> = Promise.resolve();
  return {
    name: "contacts",
    records: () => [CONTACTS_CONTEXT],
    build(ctx) {
      const withDirectory = <T>(
        use: (directory: ContactDirectory) => Result<T>,
      ): Result<T> => {
        const opened = openConnection(ctx.ledgerPath);
        if (!opened.ok) return opened;
        try {
          const read = directoryOf(
            opened.value.sql,
            ctx.settings.get(agentContactsSetting) ?? {},
          );
          return read.ok ? use(read.value) : read;
        } finally {
          opened.value.close();
        }
      };
      return ok({
        memory: [
          [
            routeKey(contactsRead),
            (_who, _input) => Promise.resolve(withDirectory(ok)),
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
                withDirectory((directory) => {
                  const changed = changeContactBook(
                    directory,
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
    async afterReady(ctx) {
      const opened = openConnection(ctx.ledgerPath);
      if (!opened.ok) {
        ctx.telemetry.logger.warn({
          component: "contacts",
          event: "contacts_problem",
          message: `contacts are off: ${opened.error.message}`,
        });
        return;
      }
      connection = opened.value;
      const { sql } = opened.value;
      const contacts = createContacts({
        fs: nodeFs,
        log: (message) =>
          ctx.telemetry.logger.warn({
            component: "contacts",
            event: "contacts_problem",
            message,
          }),
        locations() {
          const found: ContactsLocation[] = [
            {
              path: workspaceDataFolder(ctx.root.path, null),
              workspace: null,
              managed: true,
            },
          ];
          for (const id of projectIds(sql)) {
            if (projectStatusOf(sql, id) !== "active") continue;
            const workspace = { kind: "project", id } as Workspace;
            const folders = projectFolderPaths(sql, id);
            if (folders.length === 0) {
              found.push({
                path: workspaceDataFolder(ctx.root.path, workspace),
                workspace,
                managed: true,
              });
            }
            for (const path of folders) {
              found.push({ path, workspace });
            }
            const worktrees = loadProjectWorktrees(sql, id);
            if (!worktrees.ok) continue;
            for (const row of worktrees.value) {
              if (row.status === "ready") {
                found.push({ path: row.path, workspace });
              }
            }
          }
          const apps = loadApps(sql, "active");
          if (apps.ok) {
            for (const app of apps.value) {
              const workspace = { kind: "app" as const, id: app.id };
              found.push({
                path:
                  app.source_path ??
                  workspaceDataFolder(ctx.root.path, workspace),
                workspace,
                managed: app.source_path === null,
              });
            }
          }
          return found;
        },
        imported(workspace) {
          const book = ctx.settings.get(agentContactsSetting) ?? {};
          const contacts = book[contactWorkspaceKey(workspace)] ?? [];
          if (contacts.length === 0) return [];
          const directory = directoryOf(sql, book);
          if (!directory.ok) return [];
          const targets = new Map(
            directory.value.targets.map((one) => [one.agent, one]),
          );
          const workspaces = new Map(
            directory.value.workspaces.map((one) => [
              contactWorkspaceKey(one.workspace),
              one,
            ]),
          );
          return contacts.flatMap((contact) => {
            const target = targets.get(contact.agent);
            if (target === undefined) return [];
            const origin = workspaces.get(
              contactWorkspaceKey(target.workspace),
            );
            return origin === undefined
              ? []
              : [{ contact, target, workspace: origin }];
          });
        },
        async cards(workspace) {
          const read = await ctx.runtime.readers.read(
            agentCards,
            CONTACTS_CONTEXT,
            { workspace },
          );
          return read.ok
            ? ok((read.value as { cards: AgentCard[] }).cards)
            : read;
        },
      });

      const collected: Change[] = [];
      const flush = () => {
        timer = undefined;
        const changes = collected.splice(0);
        const everywhere = changes.some(
          (change) =>
            EVERYWHERE.has(change.name) ||
            change.name === "settings" ||
            change.id === null,
        );
        const ids = new Set(changes.map((change) => change.id));
        running = contacts.write(
          everywhere
            ? undefined
            : (workspace) => ids.has(workspace?.id ?? null),
        );
      };
      off = ctx.bus.subscribe([{ types: ["StateChanged"] }], {
        send(event) {
          const changes = (event.payload as { changes: Change[] }).changes;
          const relevant = changes.filter(
            (change) =>
              EVERYWHERE.has(change.name) ||
              PER_WORKSPACE.has(change.name) ||
              (change.name === "settings" &&
                (change.id === null ||
                  change.id === codingAgentsSetting.key ||
                  change.id === agentContactsSetting.key)),
          );
          if (relevant.length === 0) return;
          collected.push(...relevant);
          timer ??= setTimeout(flush, COLLECT_MS);
        },
        close: () => undefined,
      });
      running = contacts.write();
    },
    closeIntake() {
      off?.();
      off = undefined;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    },
    async closeWork() {
      await running;
      connection?.close();
      connection = undefined;
    },
  };
};
