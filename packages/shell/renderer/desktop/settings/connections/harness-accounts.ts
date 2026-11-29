// lophn이 띄우는 Claude Code·Codex의 계정을 화면이 읽고 말하는 곳. Settings › Coding agents의 계정 묶음과 새 coding agent 탭의
// 계정 고르기가 같이 쓴다. 사람의 기본 로그인(System default)은 목록에 없고 id가 없다: active 행이 없으면 그것이 쓰인다.
import { useEffect, useState } from "react";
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

/** `terminals/open`의 `harness_account.account`가 사람의 기본 로그인을 가리키는 값. */
export const SYSTEM_DEFAULT_ACCOUNT = "default";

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
 * 등록한 계정 전부(등록 순). 다른 창이나 agent가 바꿔도 다시 읽는다. event 연결이 없는 화면과 읽지 못한 동안은 비어 있어
 * 계정을 고르는 칸이 서지 않는다.
 */
export function useHarnessAccounts(): readonly HarnessAccount[] {
  const client = useOptionalEventClient();
  const [accounts, setAccounts] = useState<readonly HarnessAccount[]>([]);
  useEffect(() => {
    if (client === null) {
      setAccounts([]);
      return;
    }
    const follow = followCoreRead<z.output<typeof harnessAccountList.output>>(
      client,
      harnessAccountList,
      {},
      (loaded) => {
        if (loaded.state === "ready") setAccounts(loaded.value.accounts);
      },
      () => new Date(),
    );
    return () => follow.stop();
  }, [client]);
  return accounts;
}
