// 어디서든(LeftSidebar, Settings › My computers, 대화의 Transfer 카드) 통합 Transfers & Share 모달을 여는 상태와
// custodian 진행 문구 계산.
import { t } from "@lophn/i18n";
import { useSyncExternalStore } from "react";

import type { TransferRecord } from "../../../../protocol/folder/transfers.ts";

export type TransfersModalTab = "send" | "activity";
export type TransfersSendMode = "files" | "setup";

export interface TransfersModalState {
  readonly open: boolean;
  readonly tab: TransfersModalTab;
  readonly mode: TransfersSendMode;
  readonly focusTransferId: string | null;
}

const INITIAL_STATE: TransfersModalState = {
  open: false,
  tab: "send",
  mode: "files",
  focusTransferId: null,
};

let currentState: TransfersModalState = INITIAL_STATE;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function openTransfersModal(options?: {
  tab?: TransfersModalTab;
  mode?: TransfersSendMode;
  transferId?: string | null;
}): void {
  currentState = {
    open: true,
    tab: options?.tab ?? (options?.transferId ? "activity" : "send"),
    mode: options?.mode ?? currentState.mode,
    focusTransferId: options?.transferId ?? null,
  };
  emit();
}

export function closeTransfersModal(): void {
  if (!currentState.open) return;
  currentState = { ...currentState, open: false, focusTransferId: null };
  emit();
}

export function setTransfersModalTab(tab: TransfersModalTab): void {
  currentState = { ...currentState, tab };
  emit();
}

export function setTransfersSendMode(mode: TransfersSendMode): void {
  currentState = { ...currentState, mode };
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useTransfersModalState(): TransfersModalState {
  return useSyncExternalStore(
    subscribe,
    () => currentState,
    () => INITIAL_STATE,
  );
}

/** transfer 하나에 대해 tone과 통합 custodian 상태 문구를 계산한다. */
export function describeTransferState(
  transfer: TransferRecord,
  machineName: (id: string) => string,
): {
  readonly tone: "good" | "warning" | "critical" | "neutral";
  readonly label: string;
  readonly safeToTurnOff: boolean;
} {
  if (transfer.state === "delivered") {
    return {
      tone: "good",
      label: t("settings-sync.state.transfer-delivered"),
      safeToTurnOff: true,
    };
  }
  if (transfer.state === "expired") {
    return {
      tone: "critical",
      label: t("settings-sync.state.transfer-expired"),
      safeToTurnOff: false,
    };
  }
  if (transfer.state === "failed") {
    return {
      tone: "critical",
      label: t("settings-sync.state.transfer-failed"),
      safeToTurnOff: false,
    };
  }

  const custodian = transfer.at_custodian;
  if (custodian !== undefined && custodian.held > 0) {
    const ready = custodian.held >= custodian.total;
    const tone = ready ? "good" : "warning";
    if (custodian.kind === "hub") {
      const name = machineName(custodian.id);
      return {
        tone,
        label: t(
          ready
            ? "settings-sync.state.custodian-ready-hub"
            : "settings-sync.state.custodian-partial-hub",
          { name, held: custodian.held, total: custodian.total },
        ),
        safeToTurnOff: ready,
      };
    }
    if (custodian.kind === "phone") {
      return {
        tone,
        label: t(
          ready
            ? "settings-sync.state.custodian-ready-phone"
            : "settings-sync.state.custodian-partial-phone",
          {
            name: custodian.name,
            held: custodian.held,
            total: custodian.total,
          },
        ),
        safeToTurnOff: ready,
      };
    }
    return {
      tone,
      label: t(
        ready
          ? "settings-sync.state.custodian-ready-folder"
          : "settings-sync.state.custodian-partial-folder",
        { name: custodian.name, held: custodian.held, total: custodian.total },
      ),
      safeToTurnOff: ready,
    };
  }

  const hubName =
    transfer.held_by !== undefined && transfer.held_by.length > 0
      ? machineName(transfer.held_by[0]!)
      : null;
  const atHub = transfer.at_hub;
  if (transfer.state === "held_at_hub") {
    if (atHub !== undefined && hubName !== null) {
      const ready = atHub.held >= atHub.total;
      return {
        tone: ready ? "good" : "warning",
        label: t(
          ready
            ? "settings-sync.state.transfer-at-hub-all"
            : "settings-sync.state.transfer-at-hub-partial",
          { hub: hubName, held: atHub.held, total: atHub.total },
        ),
        safeToTurnOff: ready,
      };
    }
    return {
      tone: "warning",
      label:
        hubName !== null
          ? t("settings-sync.state.transfer-held", { hub: hubName })
          : t("settings-sync.state.transfer-held-generic"),
      safeToTurnOff: false,
    };
  }

  return {
    tone: "neutral",
    label: t("settings-sync.state.transfer-queued"),
    safeToTurnOff: false,
  };
}
