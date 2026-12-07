// Claude Code·Codex 추가 계정의 등록·지우기 처리기와 띄울 때의 계정 폴더다. 로그인은 그 CLI process를 띄우므로 ledger transaction
// 밖(writer 앞 처리기·memory route)에서 돈다. 계정 폴더는 data root 안에만 만들고 사람의 기본 폴더(`~/.claude`·`~/.codex`)는 바꾸지 않는다.
import { spawn } from "node:child_process";
import { lstat, readFile, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { createIdSource, err, ok, type Result } from "../../../../base/mod.ts";
import {
  type HarnessAccount,
  type HarnessAccountHarness,
  harnessAccountList,
  harnessAccountSignIn,
  harnessAccountSignInCancel,
  harnessAccountSignInCode,
  harnessAccountSignInState,
  harnessAccountSync,
} from "../../../../protocol/coding-agent/harness-accounts.ts";
import { publishStateChanged } from "../../../../protocol/events/changes.ts";
import type { AuthenticatedContext } from "../../../../protocol/server/mod.ts";
import {
  accountEnvOf,
  folderInUse,
  loginEnv,
  readIdentity,
  spawnLogin,
} from "../../../harness-accounts/cli-login.ts";
import type { HarnessAccountLaunch } from "../../../harness-accounts/launch.ts";
import {
  accountFolder,
  claudeKeychainServices,
  codexOAuthBlocked,
  discardCodexReauth,
  prepareAccountFolder,
  prepareCodexReauth,
  promoteCodexAuth,
  removeAccountFolder,
  restoreClaudeCredentials,
  snapshotClaudeCredentials,
  syncAccountFolder,
} from "../../../harness-accounts/layout.ts";
import {
  type AccountLayout,
  withHarnessAccounts,
} from "../../../harness-accounts/sign-in.ts";
import { accountSkillsFolderStep } from "../../../harness-accounts/skills-folder-step.ts";
import {
  accountHarnessOf,
  activeHarnessAccount,
  listHarnessAccounts,
  loadHarnessAccount,
  resolveHarnessAccountRef,
} from "../../../harness-accounts/store.ts";
import { ledgerSnapshot } from "../../../lophn-agent/session/rewind/files.ts";
import type { MemoryHandler } from "../../../server/mod.ts";
import { createCliProcesses } from "../../../supervision/responsiveness/cli-processes.ts";
import { cliEnv } from "../../../terminal-agents/spawner.ts";
import type { WiringFactory } from "./context.ts";

// 사람의 기본 폴더다. 사람이 env로 다른 곳을 정했으면 그곳이다. 읽기만 한다.
export function defaultHarnessFolder(harness: HarnessAccountHarness): string {
  return harness === "claude-code"
    ? (process.env["CLAUDE_CONFIG_DIR"] ?? join(homedir(), ".claude"))
    : (process.env["CODEX_HOME"] ?? join(homedir(), ".codex"));
}

const key = (route: { resource: string; method: string }) =>
  `${route.resource}/${route.method}`;

export const harnessAccountsWiring: WiringFactory = () => {
  const loginProcesses = createCliProcesses((env) => env ?? {});
  let ending: (() => void) | undefined;
  return {
    name: "harness-accounts",
    dataSteps: [accountSkillsFolderStep],
    build(ctx) {
      const ids = createIdSource({ clock: ctx.clock, random: ctx.random });
      const dataRoot = ctx.root.path;
      const platform = process.platform;
      const folderOf = (harness: HarnessAccountHarness, id: string) =>
        accountFolder(dataRoot, harness, id);
      const input = (harness: HarnessAccountHarness, id: string) => ({
        harness,
        id,
        folder: folderOf(harness, id),
        defaultFolder: defaultHarnessFolder(harness),
        home: homedir(),
        now: ctx.clock.now(),
        platform,
      });
      const snapshot = <T>(read: Parameters<typeof ledgerSnapshot<T>>[1]) =>
        ledgerSnapshot(ctx.ledgerPath, read);

      const terminals = new Map<
        string,
        { runtime: string; account: string | null }
      >();
      const launch: HarnessAccountLaunch = {
        bindTerminal(terminal, runtime, account) {
          terminals.set(terminal, { runtime, account });
        },
        terminalAccount: (terminal) => terminals.get(terminal) ?? null,
        active(runtime) {
          const found = snapshot((lookup) =>
            activeHarnessAccount(lookup.sql, runtime),
          );
          return found.ok ? found.value : null;
        },
        resolve(runtime, ref) {
          const found = snapshot((lookup) =>
            resolveHarnessAccountRef(lookup.sql, runtime, ref),
          );
          return found.ok ? found.value : found;
        },
        known(runtime, account) {
          if (account === null) return true;
          const found = snapshot((lookup) =>
            loadHarnessAccount(lookup.sql, account),
          );
          // ledger를 읽지 못한 것은 계정이 지워졌다는 뜻이 아니라서 turn을 막지 않는다.
          if (!found.ok) return true;
          return (
            found.value !== undefined &&
            found.value.harness === accountHarnessOf(runtime)
          );
        },
        envOf(runtime, account) {
          const harness = accountHarnessOf(runtime);
          if (harness === null || account === null) return {};
          return accountEnvOf(harness, folderOf(harness, account));
        },
        async prepare(runtime, account) {
          const harness = accountHarnessOf(runtime);
          if (harness === null || account === null) return;
          await syncOne(harness, account);
        },
      };
      async function syncOne(
        harness: HarnessAccountHarness,
        account: string,
      ): Promise<boolean> {
        const done = await syncAccountFolder(input(harness, account));
        if (!done.ok) {
          ctx.telemetry.logger.warn({
            component: "harness-accounts",
            event: "sync_failed",
            fields: { account, code: done.error.code },
          });
        }
        return done.ok;
      }
      ctx.provide("harnessAccounts", launch);

      // 지운 계정의 macOS Keychain 항목도 지운다(Claude는 폴더 경로 hash로 항목을 나눈다). 없는 항목은 오류가 아니다.
      const dropKeychain = async (folder: string) => {
        if (platform !== "darwin") return;
        const real = await realpath(folder).catch(() => folder);
        for (const service of claudeKeychainServices(folder, homedir(), real)) {
          await new Promise<void>((resolve) => {
            const child = spawn(
              "security",
              ["delete-generic-password", "-s", service],
              { stdio: "ignore" },
            );
            child.on("error", () => resolve());
            child.on("exit", () => resolve());
          });
        }
      };

      const layout: AccountLayout = {
        folderOf,
        prepare: (harness, id) => prepareAccountFolder(input(harness, id)),
        async remove(harness, id) {
          const folder = folderOf(harness, id);
          const removed = await removeAccountFolder({ folder, harness, id });
          if (removed.ok && harness === "claude-code") {
            await dropKeychain(folder);
          }
          return removed;
        },
        identity: (harness, folder) => readIdentity(harness, folder),
        async reauth(harness, id) {
          const folder = folderOf(harness, id);
          if (harness === "codex") {
            const staging = await prepareCodexReauth(folder);
            if (!staging.ok) return staging;
            return ok({
              folder: staging.value,
              commit: () => promoteCodexAuth(folder),
              undo: async () => {
                await discardCodexReauth(folder);
              },
            });
          }
          const saved = await snapshotClaudeCredentials(folder);
          if (!saved.ok) return saved;
          return ok({
            folder,
            commit: () => Promise.resolve(ok(undefined)),
            undo: async () => {
              await restoreClaudeCredentials(folder, saved.value);
            },
          });
        },
        async blocked(harness) {
          if (harness !== "codex") return null;
          const provider = await codexOAuthBlocked(
            defaultHarnessFolder(harness),
          );
          return provider === null
            ? null
            : `Codex is set to the "${provider}" model provider in its config.toml, which does not use a ChatGPT sign-in; another ChatGPT account would not be used.`;
        },
        async loginEnv(harness, folder) {
          const prepared = await loginEnv(harness, folder, platform);
          return {
            ...prepared,
            env: cliEnv({
              base: await ctx.personEnv.env(),
              dataRoot,
              given: prepared.env,
            }),
          };
        },
        readText: (path) => readFile(path, "utf8").catch(() => null),
        inUse: (harness, id) =>
          folderInUse(harness, folderOf(harness, id), platform),
      };

      // 계정 폴더와 Keychain을 지운다. writer 앞 처리기(`sign-in.ts` remove)가 폴더를 행보다 먼저 지우고, 같은 일을 commit 뒤 정리로도
      // 등록해 선언에 보이게 한다(두 번째는 이미 없는 폴더라 아무것도 하지 않는다). 행이 지워진 뒤라 harness를 모르므로 두 자리 모두 본다:
      // 소유 표시가 다른 폴더는 `removeAccountFolder`가 손대지 않는다.
      const HARNESSES: HarnessAccountHarness[] = ["claude-code", "codex"];
      const removeAccountFiles = async (id: string): Promise<Result<void>> => {
        for (const harness of HARNESSES) {
          const removed = await layout.remove(harness, id);
          if (!removed.ok) return removed;
        }
        return ok(undefined);
      };
      ctx.objects.cleanup({
        kind: "harness_account",
        name: "harness-accounts.folder",
        on: "removed",
        run: removeAccountFiles,
        async preview(id) {
          for (const harness of HARNESSES) {
            const found = await lstat(folderOf(harness, id)).then(
              () => true,
              () => false,
            );
            if (found) return { label: "account folder", count: 1 };
          }
          return null;
        },
      });

      const accounts = async (
        who: AuthenticatedContext,
      ): Promise<Result<HarnessAccount[]>> => {
        const read = await ctx.runtime.readers.read(
          harnessAccountList,
          who,
          {},
        );
        return read.ok
          ? ok((read.value as { accounts: HarnessAccount[] }).accounts)
          : read;
      };
      let handler: ReturnType<typeof withHarnessAccounts> | undefined;
      const unready = (): Result<never> =>
        err({ code: "unavailable", message: "harness accounts are not ready" });
      return ok({
        writer: (inner) => {
          handler = withHarnessAccounts(inner, {
            layout,
            spawn: (harness, env, headless) =>
              spawnLogin(loginProcesses.spawn, harness, env, headless),
            accounts,
            newId: () => ids.newId("hac"),
            newKey: () => ids.newId("idk"),
            changed: () =>
              publishStateChanged(ctx.bus, ctx.clock.now(), [
                { name: "harness_accounts", id: null },
              ]),
          });
          ending = handler.endAll;
          return handler;
        },
        memory: [
          [
            key(harnessAccountSignIn),
            ((who, raw) =>
              handler?.signIn(who, raw) ?? unready()) satisfies MemoryHandler,
          ],
          [
            key(harnessAccountSignInState),
            ((_who, raw) =>
              handler?.signInState(raw) ?? unready()) satisfies MemoryHandler,
          ],
          [
            key(harnessAccountSignInCode),
            ((_who, raw) =>
              handler?.signInCode(raw) ?? unready()) satisfies MemoryHandler,
          ],
          [
            key(harnessAccountSync),
            (async (_who, raw) => {
              const body = harnessAccountSync.input.parse(raw);
              const listed = snapshot((lookup) =>
                listHarnessAccounts(lookup.sql, body.harness),
              );
              if (!listed.ok) return listed;
              let synced = 0;
              for (const account of listed.value) {
                if (await syncOne(account.harness, account.id)) synced++;
              }
              return ok({ synced });
            }) satisfies MemoryHandler,
          ],
          [
            key(harnessAccountSignInCancel),
            ((_who, raw) =>
              handler?.signInCancel(raw) ?? unready()) satisfies MemoryHandler,
          ],
        ],
      });
    },
    async closeIntake() {
      ending?.();
      await loginProcesses.stopAll();
    },
  };
};
