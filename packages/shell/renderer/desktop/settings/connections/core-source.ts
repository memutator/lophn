// CodingConnectionsSource를 core route로 만든다. 제품마다 감지 결과와 다시 감지, 전역 hook 상태·놓기·지우기는
// `coding_agents/*`다. 연결 생성·회수·token은 이 통로에 없다.
import type { z } from "zod";

import type {
  CommandRoute,
  Route,
} from "../../../../../protocol/base/route.ts";
import {
  codingAgentsHookStatus,
  codingAgentsInstallHooks,
  codingAgentsList,
  codingAgentsRefresh,
  codingAgentsUninstallHooks,
} from "../../../../../protocol/coding-agent/coding-agents.ts";
import {
  harnessAccountSignIn,
  harnessAccountSignInCancel,
  harnessAccountSignInCode,
  harnessAccountSignInState,
  removeHarnessAccount,
  renameHarnessAccount,
  renameHarnessDefaultAccount,
  useHarnessAccount,
} from "../../../../../protocol/coding-agent/harness-accounts.ts";
import { CODING_DEPLOYED_SKILLS_SETTING_KEY } from "../../../../../protocol/lophn-agent/skill-settings.ts";
import type { OpenExternalApi } from "../../../../ipc/open-external.ts";
import { commandBody } from "../../../command-call.ts";
import { readDeployable } from "../../../workspace/agents/core-extensions.ts";
import { createLink } from "../../../workspace/agents/core-link.ts";
import type { CoreSource } from "../../connection/connection.ts";
import { followCoreRead } from "../../connection/core-read.ts";
import { windowLinkOpener } from "../core-call.ts";
import { chooseSetting } from "../declared.ts";
import type {
  CodingConnectionsSource,
  HarnessSignInResult,
  SourceResult,
} from "./source.ts";

async function call<R extends Route>(
  core: CoreSource,
  route: R,
  body: z.input<R["input"]>,
): Promise<SourceResult<z.output<R["output"]>>> {
  try {
    const reply = await core.call({
      kind: route.kind,
      resource: route.resource,
      method: route.method,
      body,
    });
    return reply.ok
      ? { ok: true, value: reply.value as z.output<R["output"]> }
      : { ok: false, code: reply.error?.code ?? "unavailable" };
  } catch {
    return { ok: false, code: "unavailable" };
  }
}

/** command 하나를 보낸다. 거절의 까닭(`details.reason`)이 있으면 그것이 code다(profile_in_use). */
async function send<R extends CommandRoute>(
  core: CoreSource,
  route: R,
  input: z.input<R["input"]>,
  key: string,
): Promise<SourceResult<null>> {
  const sent = await sendWithResult(core, route, input, key);
  return sent.ok ? { ok: true, value: null } : sent;
}

async function sendWithResult<R extends CommandRoute>(
  core: CoreSource,
  route: R,
  input: z.input<R["input"]>,
  key: string,
): Promise<SourceResult<z.output<R["output"]>>> {
  try {
    const reply = await core.call({
      kind: "command",
      resource: route.resource,
      method: route.method,
      body: commandBody(route, { input, compare: {} as never, key }),
    });
    if (reply.ok)
      return { ok: true, value: reply.value as z.output<R["output"]> };
    const reason = reply.error?.details?.["reason"];
    return {
      ok: false,
      code:
        typeof reason === "string"
          ? reason
          : (reply.error?.code ?? "unavailable"),
    };
  } catch {
    return { ok: false, code: "unavailable" };
  }
}

export function coreCodingConnectionsSource(
  core: CoreSource,
  deps: { openLink?: OpenExternalApi["openExternal"] } = {},
): CodingConnectionsSource {
  const random = () => crypto.randomUUID().slice(0, 8);
  const link = createLink(core, random);
  const openLink = "openLink" in deps ? deps.openLink : windowLinkOpener();

  return {
    async deployable() {
      const read = await readDeployable(link);
      return read.ok ? read : { ok: false, code: read.message };
    },

    async lophnSkills() {
      const read = await link.read<{
        skills: { name: string; description: string; source: string }[];
      }>("skills", "read", {});
      return read.ok
        ? {
            ok: true,
            value: read.value.skills
              .filter((one) => one.source === "builtin")
              .map((one) => ({
                skill: one.name,
                description: one.description,
              })),
          }
        : { ok: false, code: read.message };
    },

    setDeployed: (next) =>
      chooseSetting(core, CODING_DEPLOYED_SKILLS_SETTING_KEY, next),

    async harnesses() {
      const read = await call(core, codingAgentsList, {});
      return read.ok ? { ok: true, value: read.value.harnesses } : read;
    },

    async refresh() {
      const read = await call(core, codingAgentsRefresh, {});
      return read.ok ? { ok: true, value: read.value.harnesses } : read;
    },

    async hookStatus() {
      const read = await call(core, codingAgentsHookStatus, {});
      return read.ok ? { ok: true, value: read.value.hooks } : read;
    },

    async installHooks(harness) {
      const read = await call(core, codingAgentsInstallHooks, { harness });
      return read.ok ? { ok: true, value: read.value.hook } : read;
    },

    async uninstallHooks(harness) {
      const read = await call(core, codingAgentsUninstallHooks, { harness });
      return read.ok ? { ok: true, value: read.value.hook } : read;
    },

    useAccount: (harness, account) =>
      send(
        core,
        useHarnessAccount,
        { harness, account },
        `harness-account-use-${random()}`,
      ),

    renameAccount: (account, label) =>
      send(
        core,
        renameHarnessAccount,
        // 빈 글은 schema가 이름 없음으로 바꾼다.
        { account, label: label ?? "" },
        `harness-account-rename-${random()}`,
      ),

    renameDefaultAccount: (harness, label) =>
      send(
        core,
        renameHarnessDefaultAccount,
        { harness, label: label ?? "" },
        `harness-account-rename-default-${random()}`,
      ),

    async removeAccount(account, cleanUp) {
      const sent = await sendWithResult(
        core,
        removeHarnessAccount,
        { account, clean_up: cleanUp },
        `harness-account-remove-${random()}`,
      );
      return sent.ok
        ? {
            ok: true,
            value: { handoffSession: sent.value.handoff_session ?? null },
          }
        : sent;
    },

    async signInAccount(target, progress) {
      const { events, signal } = progress;
      if (events === null) return { ok: false, code: "unavailable" };
      const begun = await call(
        core,
        harnessAccountSignIn,
        "account" in target
          ? { account: target.account }
          : {
              harness: target.harness,
              ...(target.label === null ? {} : { label: target.label }),
              activate: target.activate,
            },
      );
      if (!begun.ok) return begun;
      const { login } = begun.value;
      const submitCode = async (code: string): Promise<SourceResult<null>> => {
        const sent = await call(core, harnessAccountSignInCode, {
          login,
          code,
        });
        return sent.ok ? { ok: true, value: null } : sent;
      };
      // core는 browser를 열지 않고 링크만 잡아 준다. 처음 온 링크를 한 번 열고, 다른 계정은 사람이 링크를 복사해 연다.
      let opened = false;
      const outcome = await new Promise<HarnessSignInResult | "stop">(
        (resolve) => {
          let done = false;
          let follow: { stop(): void } | null = null;
          const finish = (result: HarnessSignInResult | "stop") => {
            if (done) return;
            done = true;
            follow?.stop();
            signal.removeEventListener("abort", abort);
            resolve(result);
          };
          const abort = () => finish("stop");
          signal.addEventListener("abort", abort, { once: true });
          if (signal.aborted) abort();
          follow = followCoreRead<
            z.output<typeof harnessAccountSignInState.output>
          >(
            events,
            harnessAccountSignInState,
            { login },
            (loaded) => {
              if (loaded.state === "loading" || done) return;
              // 상태를 읽지 못하면 따라갈 수 없다. 기다리는 로그인은 닫는다.
              if (loaded.state === "failed") return finish("stop");
              const state = loaded.value;
              if (state.state === "waiting") {
                if (state.url !== null && !opened) {
                  opened = true;
                  void openLink?.(state.url).catch(() => {});
                }
                progress.waiting({
                  flow: state.flow,
                  url: state.url,
                  userCode: state.user_code,
                  submitCode,
                });
              } else if (state.state === "connected") {
                finish({
                  ok: true,
                  value: { outcome: state.outcome, account: state.account },
                });
              } else if (state.state === "failed") {
                finish({
                  ok: false,
                  code: state.code,
                  reason: state.reason,
                  message: state.message,
                  account:
                    state.account === null
                      ? null
                      : {
                          email: state.account.email,
                          organizationName: state.account.organization_name,
                        },
                });
              } else finish({ ok: false, code: "cancelled" });
            },
            () => new Date(),
          );
          if (done) follow.stop();
        },
      );
      if (outcome !== "stop") return outcome;
      await call(core, harnessAccountSignInCancel, { login });
      return {
        ok: false,
        code: signal.aborted ? "cancelled" : "unavailable",
      };
    },
  };
}
