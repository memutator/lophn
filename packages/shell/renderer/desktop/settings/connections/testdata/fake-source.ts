// Coding agents 화면의 가짜 통로. main을 부르지 않고 부른 것을 기록한다. 배포 목록은 가짜 core의 설정에 둔다.
// 계정 목록은 가짜 core의 `harness-accounts/list` 답이라 바꾸면 화면이 다시 읽는다.
import { harnessAccountList } from "../../../../../../protocol/coding-agent/harness-accounts.ts";
import type { HarnessDeployment } from "../../../../../../protocol/lophn-agent/skill-settings.ts";
import { CODING_DEPLOYED_SKILLS_SETTING_KEY } from "../../../../../../protocol/lophn-agent/skill-settings.ts";
import { DEPLOYABLE } from "../../../../workspace/agents/fake-data.ts";
import { fakeAnswer } from "../../../connection/events/fake-source.ts";
import { type FakeCore, fakeCore } from "../../testdata/fake-core.ts";
import type {
  HarnessAccount,
  HarnessAccountHarness,
} from "../harness-accounts.ts";
import type {
  CodingConnectionsSource,
  HarnessHookView,
  HarnessName,
  HarnessSettingsView,
  SourceResult,
} from "../source.ts";

const LABELS: Record<HarnessName, string> = {
  claude: "Claude Code",
  codex: "Codex",
  opencode: "OpenCode",
  pi: "pi",
  omp: "Oh My Pi",
  cursor: "Cursor",
  copilot: "GitHub Copilot CLI",
  kimi: "Kimi Code",
  kiro: "Kiro CLI",
  antigravity: "Antigravity",
  grok: "Grok",
  droid: "Droid",
  amp: "Amp",
  devin: "Devin",
  qwen: "Qwen Code",
  qoder: "Qoder CLI",
  hermes: "Hermes",
  muse: "Muse",
  codebuddy: "CodeBuddy Code",
  "command-code": "Command Code",
  "prime-agent": "Prime Agent",
  mimocode: "MiMo Code",
  cline: "Cline",
  letta: "Letta Code",
  kilo: "Kilo Code CLI",
};

function harness(
  id: HarnessName,
  over: Partial<HarnessSettingsView> = {},
): HarnessSettingsView {
  const found = over.discovery === undefined || over.discovery === "detected";
  return {
    harness_id: id,
    label: LABELS[id],
    owner: { kind: "builtin" },
    icon_svg: null,
    commands: [id],
    session_prompt: null,
    gui: null,
    runtime: null,
    discovery: "detected",
    version: found ? "1.2.3" : null,
    version_result: found ? "verified" : "unknown",
    can_deliver_messages: found,
    ...over,
  };
}

/** 화면 확인용 대표 감지 결과: 로그인 안 함, turn 끝 신호 없음, 못 찾음이 한 번씩 있다. */
const HARNESSES: readonly HarnessSettingsView[] = [
  harness("claude", { version: "2.1.4" }),
  harness("codex", { version: "0.58.0" }),
  harness("antigravity", {
    version: "0.9.2",
    can_deliver_messages: false,
  }),
  harness("opencode", { version: "1.4.0" }),
  harness("pi", {
    version: "0.7.1",
    can_deliver_messages: false,
  }),
  harness("hermes", { discovery: "absent" }),
];

/** 화면 확인용 hook 상태: 놓임, 안 놓임, 못 읽음, hook 없는 제품이 한 번씩 있다. */
const HOOKS: readonly HarnessHookView[] = [
  { harness_id: "claude", status: "installed", files: [] },
  { harness_id: "codex", status: "missing", files: ["~/.codex/hooks.json"] },
  { harness_id: "antigravity", status: "failed", files: [] },
  { harness_id: "opencode", status: "missing", files: [] },
  { harness_id: "pi", status: "unsupported", files: [] },
  { harness_id: "hermes", status: "unsupported", files: [] },
];

/** 화면 확인용 계정: Claude Code에 이름 붙인 회사 계정(지금 쓰는 계정)과 개인 계정, Codex는 사람의 기본 로그인만. */
const ACCOUNTS: readonly HarnessAccount[] = [
  {
    id: "hac_01h455vb4pex5v6nkc6gd5fd21",
    harness: "claude-code",
    label: "Work",
    email: "user@acme.example",
    organization_id: "org_acme",
    organization_name: "Acme",
    active: true,
    created_at: "2026-11-20T09:00:00.000Z",
    revision: 1,
  },
  {
    id: "hac_01h455vb4pex5v6nkc6gd5fd22",
    harness: "claude-code",
    label: null,
    email: "user@example.com",
    organization_id: null,
    organization_name: null,
    active: false,
    created_at: "2026-11-21T09:00:00.000Z",
    revision: 1,
  },
];

interface FakeConnectionsOptions {
  /** 등록한 Claude Code·Codex 계정. 없으면 대표 계정 둘이다. */
  accounts?: readonly HarnessAccount[];
  /** 계정 로그인을 시작하면 이 모양으로 기다림을 보이고 그만둘 때까지 끝나지 않는다(gallery가 기다림 화면을 고정한다). */
  signInWaits?: {
    flow: "browser" | "code" | "device";
    userCode: string | null;
  };
  deployed?: readonly HarnessDeployment[];
  hooks?: SourceResult<readonly HarnessHookView[]>;
  harnesses?: SourceResult<readonly HarnessSettingsView[]>;
  refresh?: SourceResult<readonly HarnessSettingsView[]>;
  /** 배포 목록을 둘 가짜 core. 없으면 새로 만든다. */
  core?: FakeCore;
}

interface FakeConnections {
  readonly source: CodingConnectionsSource;
  readonly core: FakeCore;
  readonly calls: {
    harnesses: number;
    refresh: number;
    hookStatus: number;
    installed: HarnessName[];
    uninstalled: HarnessName[];
    deployed: (readonly HarnessDeployment[])[];
    accounts: (readonly unknown[])[];
  };
}

export function fakeConnections(
  options: FakeConnectionsOptions = {},
): FakeConnections {
  const calls: FakeConnections["calls"] = {
    harnesses: 0,
    refresh: 0,
    hookStatus: 0,
    installed: [],
    uninstalled: [],
    deployed: [],
    accounts: [],
  };
  const core = options.core ?? fakeCore();
  let accounts = [...(options.accounts ?? ACCOUNTS)];
  let defaultLabels: Partial<Record<HarnessAccountHarness, string>> = {};
  let created = 0;
  core.answers.push(
    fakeAnswer(harnessAccountList, (input) => ({
      as_of_seq: "0",
      next_cursor: null,
      accounts: accounts.filter(
        (account) =>
          input.harness === undefined || account.harness === input.harness,
      ),
      default_labels:
        input.harness === undefined
          ? { ...defaultLabels }
          : defaultLabels[input.harness] === undefined
            ? {}
            : { [input.harness]: defaultLabels[input.harness]! },
    })),
  );
  const setAccounts = (next: HarnessAccount[]) => {
    accounts = next;
    core.changed("harness_accounts");
  };
  const activate = (harness: HarnessAccountHarness, id: string | null) =>
    accounts.map((account) =>
      account.harness === harness
        ? { ...account, active: account.id === id }
        : account,
    );
  core.set(CODING_DEPLOYED_SKILLS_SETTING_KEY, [
    ...(options.deployed ?? [
      {
        source: { kind: "lophn", skill: "lophn-agent-protocol" },
        harness: "claude",
        scope: "user",
        account: "all",
      },
      {
        source: {
          kind: "app",
          app: DEPLOYABLE[0]!.app,
          skill: DEPLOYABLE[0]!.skill,
        },
        harness: "codex",
        scope: "user",
        account: "all",
      },
    ]),
  ] as HarnessDeployment[]);
  let hooks =
    options.hooks?.ok === false ? [] : [...(options.hooks?.value ?? HOOKS)];
  const source: CodingConnectionsSource = {
    harnesses() {
      calls.harnesses += 1;
      return Promise.resolve(
        options.harnesses ?? { ok: true, value: HARNESSES },
      );
    },
    refresh() {
      calls.refresh += 1;
      return Promise.resolve(options.refresh ?? { ok: true, value: HARNESSES });
    },
    hookStatus() {
      calls.hookStatus += 1;
      return Promise.resolve(
        options.hooks?.ok === false
          ? options.hooks
          : { ok: true, value: hooks },
      );
    },
    deployable() {
      return Promise.resolve({ ok: true, value: DEPLOYABLE });
    },
    lophnSkills() {
      return Promise.resolve({
        ok: true,
        value: [
          {
            skill: "lophn-agent-protocol",
            description: "How a coding agent works with other lophn agents.",
          },
          {
            skill: "lophn-team",
            description: "How a coding agent works in a team of lophn agents.",
          },
        ],
      });
    },
    setDeployed(next) {
      calls.deployed.push(next);
      core.set(CODING_DEPLOYED_SKILLS_SETTING_KEY, [...next]);
      core.changed("settings");
      return Promise.resolve({ ok: true, value: null });
    },
    useAccount(harness, account) {
      calls.accounts.push(["use", harness, account]);
      setAccounts(activate(harness, account));
      return Promise.resolve({ ok: true, value: null });
    },
    renameAccount(account, label) {
      calls.accounts.push(["rename", account, label]);
      setAccounts(
        accounts.map((item) =>
          item.id === account ? { ...item, label } : item,
        ),
      );
      return Promise.resolve({ ok: true, value: null });
    },
    renameDefaultAccount(harness, label) {
      calls.accounts.push(["rename-default", harness, label]);
      const next = { ...defaultLabels };
      if (label === null || label.trim() === "") {
        delete next[harness];
      } else {
        next[harness] = label.trim();
      }
      defaultLabels = next;
      core.changed("harness_accounts");
      return Promise.resolve({ ok: true, value: null });
    },
    removeAccount(account) {
      calls.accounts.push(["remove", account]);
      setAccounts(accounts.filter((item) => item.id !== account));
      return Promise.resolve({ ok: true, value: null });
    },
    signInAccount(target, progress) {
      calls.accounts.push(["sign-in", target]);
      const waits = options.signInWaits;
      if (waits !== undefined) {
        progress.waiting({
          ...waits,
          url: "https://auth.example.com/authorize?state=fake",
          submitCode: () =>
            Promise.resolve({ ok: false, code: "invalid_input" }),
        });
        return new Promise((resolve) =>
          progress.signal.addEventListener(
            "abort",
            () => resolve({ ok: false, code: "cancelled" }),
            { once: true },
          ),
        );
      }
      if ("account" in target) {
        const found = accounts.find((item) => item.id === target.account);
        return Promise.resolve(
          found === undefined
            ? { ok: false, code: "not_found" }
            : { ok: true, value: { outcome: "updated", account: found } },
        );
      }
      created += 1;
      const account: HarnessAccount = {
        id: `hac_fake_${created}` as HarnessAccount["id"],
        harness: target.harness,
        label: target.label,
        email: `user${created}@example.com`,
        organization_id: null,
        organization_name: null,
        active: target.activate,
        created_at: new Date().toISOString(),
        revision: 1,
      };
      setAccounts([
        ...(target.activate ? activate(target.harness, null) : accounts),
        account,
      ]);
      return Promise.resolve({
        ok: true,
        value: { outcome: "added", account },
      });
    },
    installHooks(id) {
      calls.installed.push(id);
      const done: HarnessHookView = {
        harness_id: id,
        status: "installed",
        files: [],
      };
      hooks = hooks.map((hook) => (hook.harness_id === id ? done : hook));
      return Promise.resolve({ ok: true, value: done });
    },
    uninstallHooks(id) {
      calls.uninstalled.push(id);
      const done: HarnessHookView = {
        harness_id: id,
        status: "missing",
        files: [],
      };
      hooks = hooks.map((hook) => (hook.harness_id === id ? done : hook));
      return Promise.resolve({ ok: true, value: done });
    },
  };
  return { source, calls, core };
}
