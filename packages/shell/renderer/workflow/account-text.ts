// task의 session이 쓰는 계정을 Run 화면이 말하는 곳. workflow가 적은 값(id, id 앞머리, 이름, 이메일)을 이 기계에 등록한 계정에서
// 찾아 이름이나 이메일로 보인다. 찾지 못하면(다른 컴퓨터의 계정, 지운 계정) 적힌 값 그대로다.
import { useEffect, useState } from "react";
import { t } from "@lophn/i18n";
import type { z } from "zod";

import { providerList } from "../../../protocol/lophn-agent/providers.ts";
import { followCoreRead } from "../desktop/connection/core-read.ts";
import { useOptionalEventClient } from "../desktop/connection/events/hooks.tsx";
import {
  accountTitle,
  SYSTEM_DEFAULT_ACCOUNT,
  useHarnessAccounts,
} from "../desktop/settings/connections/harness-accounts.ts";

/** task가 지정한 계정: lophn session의 provider 계정이거나 Claude Code·Codex 계정이다. */
export interface TaskAccount {
  readonly kind: "provider" | "harness";
  /** workflow가 적은 값. */
  readonly ref: string;
}

type Provider = z.output<typeof providerList.output>["providers"][number];
type Credential = Provider["credentials"][number];

function matches(
  ref: string,
  prefix: string,
  item: { id: string; label: string | null; email: string | null },
): boolean {
  return (
    item.id === ref ||
    (ref.startsWith(prefix) && item.id.startsWith(ref)) ||
    item.label === ref ||
    (item.email !== null && item.email.toLowerCase() === ref.toLowerCase())
  );
}

function credentialText(credential: Credential): string | null {
  const email = credential.account?.email ?? null;
  const organization = credential.account?.organization_name ?? null;
  return (
    credential.label ??
    (email === null
      ? (organization ?? credential.key_hint)
      : organization === null
        ? email
        : `${email} (${organization})`)
  );
}

/** 계정을 화면 글로 바꾸는 함수. event 연결이 없는 화면에서는 적힌 값 그대로다. */
export function useAccountText(): (account: TaskAccount) => string {
  const client = useOptionalEventClient();
  const harnessAccounts = useHarnessAccounts();
  const [providers, setProviders] = useState<readonly Provider[]>([]);
  useEffect(() => {
    if (client === null) return;
    const follow = followCoreRead<z.output<typeof providerList.output>>(
      client,
      providerList,
      {},
      (loaded) => {
        if (loaded.state === "ready") setProviders(loaded.value.providers);
      },
      () => new Date(),
    );
    return () => follow.stop();
  }, [client]);

  return ({ kind, ref }) => {
    if (kind === "harness") {
      if (ref === SYSTEM_DEFAULT_ACCOUNT) {
        return t("settings.label.coding-account-default");
      }
      const found = harnessAccounts.find((account) =>
        matches(ref, "hac_", account),
      );
      return found === undefined ? ref : accountTitle(found);
    }
    const found = providers
      .flatMap((provider) => provider.credentials)
      .find((credential) =>
        matches(ref, "crd_", {
          id: credential.id,
          label: credential.label,
          email: credential.account?.email ?? null,
        }),
      );
    return (found === undefined ? null : credentialText(found)) ?? ref;
  };
}
