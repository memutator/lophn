// Coding agents 화면이 읽고 쓰는 통로. core route 이름은 core-source.ts만 안다. 제품마다 감지 결과(`HarnessSettingsView`)와
// 전역 hook은 core의 `coding_agents/*`가 준다. 연결을 만들고 회수하는 길은 없다.
import type { CleanUpMode } from "../../../../../protocol/base/follow-ups.ts";
import type {
  HarnessHookView,
  HarnessSettingsView,
} from "../../../../../protocol/coding-agent/coding-agents.ts";
import type { HarnessId as HarnessName } from "../../../../../protocol/coding-agent/harness-id.ts";
import type { HarnessDeployment } from "../../../../../protocol/lophn-agent/skill-settings.ts";
import type { DeployableList } from "../../../workspace/agents/views.ts";
import type { EventClient } from "../../connection/events/client.ts";
import type { RemovedAccount } from "../providers/settings-source.ts";
import type { SignInAccount } from "../sign-in.ts";
import type { SourceResult } from "../source.ts";
import type {
  HarnessAccount,
  HarnessAccountHarness,
} from "./harness-accounts.ts";

export type { HarnessHookView, HarnessName, HarnessSettingsView, SourceResult };

/** 계정 로그인을 기다리는 동안 화면이 보일 것. */
export interface HarnessSignInWaiting {
  /** browser는 링크를 열고 돌아오기를 기다리고, code는 사람이 받은 code를 붙여 넣고, device는 device code다. */
  readonly flow: "browser" | "code" | "device";
  /** 공식 로그인 주소. CLI가 아직 내놓지 않았으면 null이다. */
  readonly url: string | null;
  readonly userCode: string | null;
  /** browser에서 받은 code를 기다리는 로그인에 건넨다(flow가 code일 때). */
  submitCode(code: string): Promise<SourceResult<null>>;
}

export interface HarnessSignInProgress {
  readonly signal: AbortSignal;
  /** 기다림의 상태가 바뀔 때마다 부른다. */
  waiting(info: HarnessSignInWaiting): void;
  /** 로그인 상태를 따라갈 창의 event 연결. */
  readonly events: EventClient | null;
}

/** 끝난 로그인. 실패의 reason은 같은 계정이 이미 있다(duplicate_account), 다른 계정으로 로그인했다(account_mismatch). */
export type HarnessSignInResult =
  | {
      readonly ok: true;
      readonly value: {
        readonly outcome: "added" | "updated";
        readonly account: HarnessAccount;
      };
    }
  | {
      readonly ok: false;
      readonly code: string;
      readonly reason?: "duplicate_account" | "account_mismatch" | null;
      /** core가 적은 까닭(중복·불일치면 그 계정이 들어 있다). */
      readonly message?: string;
      /** 중복이면 이미 있는 계정, 불일치면 로그인한 계정이다. */
      readonly account?: SignInAccount | null;
    };

/** 계정을 더하거나(harness) 계정 하나를 다시 로그인한다(account). */
export type HarnessSignInTarget =
  | {
      readonly harness: HarnessAccountHarness;
      readonly label: string | null;
      readonly activate: boolean;
    }
  | { readonly account: string };

/** 배포 기록(설정 `coding-agent.deployed_skills`)은 화면이 `settings/list`를 useCoreRead로 읽는다. */
export interface CodingConnectionsSource {
  /** 저장한 감지 결과. 화면이 열릴 때·다시 들어올 때 부른다. 다시 감지하지 않는다. */
  harnesses(): Promise<SourceResult<readonly HarnessSettingsView[]>>;
  /** 사람이 [Detect again]을 누를 때만 부른다. 다시 감지한 결과를 돌려준다. */
  refresh(): Promise<SourceResult<readonly HarnessSettingsView[]>>;
  /** 제품마다 전역 hook이 놓였는지. 아무것도 쓰지 않는다. */
  hookStatus(): Promise<SourceResult<readonly HarnessHookView[]>>;
  /** 사람이 [Install hooks]를 누를 때만 부른다. 제품의 전역 설정 file에 hook을 쓴다. */
  installHooks(harness: HarnessName): Promise<SourceResult<HarnessHookView>>;
  /** 사람이 [Uninstall hooks]를 누를 때만 부른다. 제품의 전역 설정 file에서 lophn 항목만 지운다. */
  uninstallHooks(harness: HarnessName): Promise<SourceResult<HarnessHookView>>;
  /** 배포할 수 있는 앱 skill 전부. */
  deployable(): Promise<SourceResult<DeployableList>>;
  /** 배포할 수 있는 lophn 내장 skill 전부(이름과 설명). */
  lophnSkills(): Promise<
    SourceResult<readonly { skill: string; description: string }[]>
  >;
  /** 그 harness의 새 session이 쓸 계정을 바꾼다. null이면 사람의 기본 로그인이다. 이미 열린 session은 그대로다. */
  useAccount(
    harness: HarnessAccountHarness,
    account: string | null,
  ): Promise<SourceResult<null>>;
  /** 계정의 이름을 바꾼다. null이면 이름을 지운다. */
  renameAccount(
    account: string,
    label: string | null,
  ): Promise<SourceResult<null>>;
  /** 기본 로그인(System default)의 표시 이름을 바꾼다. null이면 기본 문구로 돌아간다. */
  renameDefaultAccount(
    harness: HarnessAccountHarness,
    label: string | null,
  ): Promise<SourceResult<null>>;
  /**
   * 계정을 지운다. 그 계정으로 도는 session이 있으면 code "profile_in_use"이고 아무것도 지우지 않는다. 그 계정을 이름으로 가리키는
   * workflow의 후속 정리는 cleanUp을 따른다.
   */
  removeAccount(
    account: string,
    cleanUp: CleanUpMode,
  ): Promise<SourceResult<RemovedAccount | null>>;
  /**
   * 계정 로그인을 끝까지 돌린다. core가 그 CLI의 로그인 명령을 계정 폴더로 띄우고, 여기서는 주소를 열고 상태를 따라간다.
   * signal이 끊기면 로그인을 그만두고 code "cancelled"다.
   */
  signInAccount(
    target: HarnessSignInTarget,
    progress: HarnessSignInProgress,
  ): Promise<HarnessSignInResult>;
  /** 배포 기록을 통째로 바꾼다. 사본은 core가 설정 변경(`StateChanged`의 `settings`)을 듣고 다음 sync에서 맞춘다. */
  setDeployed(next: readonly HarnessDeployment[]): Promise<SourceResult<null>>;
}
