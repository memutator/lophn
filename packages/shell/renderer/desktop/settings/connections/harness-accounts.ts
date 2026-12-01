// lophn이 띄우는 Claude Code·Codex의 계정을 화면이 읽고 말하는 곳. Settings › Coding agents의 계정 묶음과 새 coding agent 탭의
// 계정 고르기가 같이 쓴다. 사람의 기본 로그인(System default)은 목록에 없고 id가 없다: active 행이 없으면 그것이 쓰인다.
import { useEffect, useState } from "react";
import { t } from "@lophn/i18n";
import type { z } from "zod";

import {
  type HarnessAccount,
  type HarnessAccountHarness,
  harnessAccountList,
} from "../../../../../protocol/coding-agent/harness-accounts.ts";
import type { HarnessId } from "../../../../../protocol/coding-agent/harness-id.ts";
import { followCoreRead } from "../../connection/core-read.ts";
import { useOptionalEventClient } from "../../connection/events/hooks.tsx";

export type { HarnessAccount, HarnessAccountHarness };

/** 계정을 따로 둘 수 있는 harness와 그 계정 레지스트리의 이름. */
export const ACCOUNT_HARNESS: Readonly<
  Partial<Record<HarnessId, HarnessAccountHarness>>
> = {
  claude: "claude-code",
  codex: "codex",
};

export type DefaultAccountLabels = Readonly<
  Partial<Record<HarnessAccountHarness, string>>
>;

export interface HarnessAccountCatalog {
  readonly accounts: readonly HarnessAccount[];
  readonly defaultLabels: DefaultAccountLabels;
}

/** `terminals/open`의 `harness_account.account`가 사람의 기본 로그인을 가리키는 값. */
export const SYSTEM_DEFAULT_ACCOUNT = "default";

/** 기본 로그인(System default)의 표시 이름. 사용자가 바꾼 이름이 있으면 그것을, 없으면 기본 문구를 쓴다. */
export function defaultAccountLabel(
  harness: HarnessAccountHarness | undefined,
  defaultLabels: DefaultAccountLabels = {},
): string {
  const custom = harness === undefined ? undefined : defaultLabels[harness];
  return custom ?? t("settings.label.coding-account-default");
}

/** 줄의 제목: 이름(Label), 없으면 이메일. */
export function accountTitle(account: HarnessAccount): string {
  return account.label ?? account.email;
}

/** 제목 아래 둘째 줄: 이름이 있으면 이메일(조직), 없으면 조직. 없으면 null이다. */
export function accountDetail(account: HarnessAccount): string | null {
  const organization = account.organization_name;
  if (account.label === null) return organization;
  return organization === null
    ? account.email
    : `${account.email} (${organization})`;
}

/**
 * 등록한 계정 전부(등록 순)와 기본 로그인(System default) 사용자 지정 이름.
 * 다른 창이나 agent가 바꿔도 다시 읽는다. event 연결이 없는 화면과 읽지 못한 동안은 비어 있다.
 */
export function useHarnessAccountCatalog(): HarnessAccountCatalog {
  const client = useOptionalEventClient();
  const [catalog, setCatalog] = useState<HarnessAccountCatalog>({
    accounts: [],
    defaultLabels: {},
  });
  useEffect(() => {
    if (client === null) {
      setCatalog({ accounts: [], defaultLabels: {} });
      return;
    }
    const follow = followCoreRead<z.output<typeof harnessAccountList.output>>(
      client,
      harnessAccountList,
      {},
      (loaded) => {
        if (loaded.state === "ready") {
          setCatalog({
            accounts: loaded.value.accounts,
            defaultLabels: loaded.value.default_labels ?? {},
          });
        }
      },
      () => new Date(),
    );
    return () => follow.stop();
  }, [client]);
  return catalog;
}

/**
 * 등록한 계정 전부(등록 순). 다른 창이나 agent가 바꿔도 다시 읽는다. event 연결이 없는 화면과 읽지 못한 동안은 비어 있어
 * 계정을 고르는 칸이 서지 않는다.
 */
export function useHarnessAccounts(): readonly HarnessAccount[] {
  return useHarnessAccountCatalog().accounts;
}
