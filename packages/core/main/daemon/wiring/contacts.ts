// 위치(project 폴더, lophn worktree, 앱 source)마다 `.lophn/contacts.md`를 쓴다(`core/contacts`). 기동 때 한 번 다 쓰고,
// agent·즐겨찾기 coding agent·plugin harness가 바뀌면 전부, project·worktree·앱이 바뀌면 걸린 workspace만 다시 쓴다.
// card는 machine 자격으로 읽는다(`a2a-lists`와 같은 읽기).
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { ok } from "../../../../base/mod.ts";
import {
  type AgentCard,
  agentCards,
  type Workspace,
} from "../../../../protocol/lophn-agent/mod.ts";
import type { AuthenticatedContext } from "../../../../protocol/server/mod.ts";
import { codingAgentsSetting } from "../../../config/mod.ts";
import { type ContactsFs, createContacts } from "../../../contacts/mod.ts";
import { loadApps } from "../../../apps/registration/store.ts";
import {
  projectFolderPaths,
  projectIds,
  projectStatusOf,
} from "../../../projects/lookups.ts";
import { loadProjectWorktrees } from "../../../projects/worktrees/store.ts";
import {
  type LedgerConnection,
  openConnection,
} from "../../../storage/ledger/mod.ts";
import type { WiringFactory } from "./context.ts";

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
const EVERYWHERE = new Set(["agents", "harness_catalog", "plugins"]);
// id가 workspace(prj, app)인 변경은 그 workspace의 위치만 다시 쓴다. worktrees의 id도 project다.
const PER_WORKSPACE = new Set(["projects", "worktrees", "apps"]);

const nodeFs: ContactsFs = {
  read: async (path) =>
    await readFile(path, "utf8").catch((cause: NodeJS.ErrnoException) => {
      if (cause.code === "ENOENT" || cause.code === "EISDIR") return null;
      throw cause;
    }),
  isDirectory: async (path) =>
    await stat(path).then(
      (info) => info.isDirectory(),
      () => false,
    ),
  mkdir: async (path) => {
    await mkdir(path, { recursive: true });
  },
  write: (path, text) => writeFile(path, text),
  rename,
};

type Change = { name: string; id: string | null };

export const contactsWiring: WiringFactory = () => {
  let connection: LedgerConnection | undefined;
  let off: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> = Promise.resolve();
  return {
    name: "contacts",
    records: () => [CONTACTS_CONTEXT],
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
          const found: { path: string; workspace: Workspace }[] = [];
          for (const id of projectIds(sql)) {
            if (projectStatusOf(sql, id) !== "active") continue;
            const workspace = { kind: "project", id } as Workspace;
            for (const path of projectFolderPaths(sql, id)) {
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
              if (app.source_path === null) continue;
              found.push({
                path: app.source_path,
                workspace: { kind: "app", id: app.id },
              });
            }
          }
          return found;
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
          (change) => EVERYWHERE.has(change.name) || change.id === null,
        );
        const ids = new Set(changes.map((change) => change.id));
        running = contacts.write(
          everywhere ? undefined : (workspace) => ids.has(workspace.id),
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
                (change.id === null || change.id === codingAgentsSetting.key)),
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
