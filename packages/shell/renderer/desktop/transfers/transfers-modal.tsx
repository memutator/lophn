// Transfers 모달: Send(보내기) · Received(받아서 할 일) · Sent(보낸 것의 상태) 세 탭이 각각 한 가지 일만 한다.
// 앱 전체의 Inbox(알림·물음)와 헷갈리지 않게 받은 쪽 탭은 Received라 부른다.
import { t } from "@lophn/i18n";
import { Tab, TabList, Tabs } from "@lophn/ui/navigation";
import { Dialog, Toast } from "@lophn/ui/overlay";
import { Button, Icon } from "@lophn/ui/primitives";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { StagedSettingsBatch } from "../../../../protocol/folder/settings-export.ts";
import type { TransferRecord } from "../../../../protocol/folder/transfers.ts";
import { settingsIcons } from "../../icons/mod.ts";
import { useStateChanged } from "../connection/core-read.ts";
import { useOptionalEventClient } from "../connection/events/hooks.tsx";
import { useMachinesView, useScopeMachine } from "../machines/context.tsx";
import { coreSyncSource } from "../settings/sync/core-source.ts";
import { readProjects } from "../workspaces/projects/core-source.ts";
import type { ProjectItem } from "../workspaces/projects/source.ts";
import { type Notice, SendPanel, type TargetMachine } from "./send-panel.tsx";
import { ReceivedPanel, SentPanel } from "./transfer-lists.tsx";
import styles from "./transfers.module.css";
import {
  closeTransfersModal,
  openTransfersModal,
  setTransfersModalTab,
  type TransfersModalTab,
  useTransfersModalState,
} from "./transfers-store.ts";

function usePairedComputers(): {
  readonly targets: readonly TargetMachine[];
  readonly nameOf: (id: string) => string;
} {
  const scopeMachine = useScopeMachine();
  const view = useMachinesView();
  return useMemo(() => {
    if (view === null) return { targets: [], nameOf: (id) => id };
    const targets: TargetMachine[] = [];
    if (scopeMachine !== null && view.thisComputer !== null) {
      targets.push({
        id: view.thisComputer.id,
        name: view.thisComputer.name,
        connected: true,
      });
    }
    for (const m of view.machines) {
      if (m.id === scopeMachine) continue;
      targets.push({
        id: m.id,
        name: m.name,
        connected: m.status === "connected",
      });
    }
    const names = new Map<string, string>();
    if (view.thisComputer !== null) {
      names.set(view.thisComputer.id, view.thisComputer.name);
    }
    for (const m of view.machines) names.set(m.id, m.name);
    return { targets, nameOf: (id: string) => names.get(id) ?? id };
  }, [scopeMachine, view]);
}

// sidebar와 Settings › My computers가 모두 모달을 심는다. 둘이 같이 떠 있어도 하나만 그린다.
let activeModalHostSymbol: symbol | null = null;

export function TransfersModal() {
  const hostSymbolRef = useRef<symbol | null>(null);
  if (hostSymbolRef.current === null) {
    hostSymbolRef.current = Symbol("transfers-modal-host");
  }
  const [isPrimaryHost, setIsPrimaryHost] = useState(false);
  useEffect(() => {
    const sym = hostSymbolRef.current!;
    if (activeModalHostSymbol === null) {
      activeModalHostSymbol = sym;
      setIsPrimaryHost(true);
    }
    return () => {
      if (activeModalHostSymbol === sym) activeModalHostSymbol = null;
    };
  }, []);

  const modal = useTransfersModalState();
  const client = useOptionalEventClient();
  const core = client?.core ?? null;
  const sync = useMemo(() => (core ? coreSyncSource(core) : null), [core]);
  const { targets, nameOf } = usePairedComputers();

  const [projects, setProjects] = useState<readonly ProjectItem[]>([]);
  const [transfers, setTransfers] = useState<readonly TransferRecord[]>([]);
  const [staged, setStaged] = useState<readonly StagedSettingsBatch[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [sendBusy, setSendBusy] = useState(false);

  const reloadData = useCallback(() => {
    if (!modal.open || core === null || sync === null) return;
    void readProjects(core, "active").then((res) => {
      if (res.ok) setProjects(res.value);
    });
    void sync.transfers().then((res) => {
      if (res.ok) setTransfers(res.value);
    });
    void sync.stagedSettings().then((res) => {
      if (res.ok) setStaged(res.value);
    });
  }, [core, modal.open, sync]);

  useEffect(() => {
    reloadData();
  }, [reloadData]);

  useStateChanged(
    ["carry_files", "remote_devices", "settings", "projects"],
    reloadData,
  );

  useEffect(() => {
    if (!modal.open) setNotice(null);
  }, [modal.open]);

  if (!isPrimaryHost || !modal.open || core === null || sync === null) {
    return null;
  }

  const incoming = transfers.filter((tr) => tr.direction === "incoming");
  const outgoing = transfers.filter((tr) => tr.direction === "outgoing");
  const receivedCount = incoming.length + staged.length;

  const goTab = (tab: TransfersModalTab) => {
    setNotice(null);
    setTransfersModalTab(tab);
  };

  const clearTransfer = async (id: string) => {
    const res = await sync.clearTransfer(id);
    if (res.ok) setTransfers((prev) => prev.filter((item) => item.id !== id));
  };

  return (
    <Dialog
      open={modal.open}
      onOpenChange={(open) => {
        if (!open && !sendBusy) closeTransfersModal();
      }}
      title={t("transfers.modal.title")}
      width="large"
      actions={
        <Button disabled={sendBusy} onClick={closeTransfersModal}>
          {t("common.button.close")}
        </Button>
      }
    >
      <div className={styles.modalBody} data-transfers-modal="">
        <Tabs
          value={modal.tab}
          onValueChange={(next) => goTab(next as TransfersModalTab)}
        >
          <TabList>
            <Tab value="send">{t("transfers.tab.send")}</Tab>
            <Tab value="received">
              {receivedCount === 0
                ? t("transfers.tab.received")
                : t("transfers.tab.received-count", { count: receivedCount })}
            </Tab>
            <Tab value="sent">{t("transfers.tab.sent")}</Tab>
          </TabList>
        </Tabs>

        <div className={styles.column}>
          {notice === null ? null : (
            <Toast
              title={notice.text}
              tone={notice.error ? "error" : "neutral"}
              onClose={() => setNotice(null)}
            />
          )}

          {modal.tab === "send" ? (
            <SendPanel
              core={core}
              projects={projects}
              targets={targets}
              onNotice={setNotice}
              onBusyChange={setSendBusy}
              onSentFiles={() => {
                reloadData();
                setTransfersModalTab("sent");
              }}
            />
          ) : modal.tab === "received" ? (
            <ReceivedPanel
              core={core}
              sync={sync}
              projects={projects}
              incoming={incoming}
              staged={staged}
              focusId={modal.focusTransferId}
              onClear={(id) => void clearTransfer(id)}
              onStagedDone={(id) =>
                setStaged((prev) => prev.filter((b) => b.id !== id))
              }
              onReload={reloadData}
              onGoSend={() => goTab("send")}
            />
          ) : (
            <SentPanel
              outgoing={outgoing}
              nameOf={nameOf}
              focusId={modal.focusTransferId}
              onClear={(id) => void clearTransfer(id)}
              onGoSend={() => goTab("send")}
            />
          )}
        </div>
      </div>
    </Dialog>
  );
}

/** LeftSidebar 상단 줄: 받아서 할 일(받은 file·대기 중인 설정)의 수를 달고 Transfers 모달을 연다. */
export function TransfersSidebarEntry({
  navRowClass,
  rowLabelClass,
  badgeClass,
}: {
  navRowClass: string;
  rowLabelClass: string;
  badgeClass: string;
}) {
  const client = useOptionalEventClient();
  const core = client?.core ?? null;
  const [incomingCount, setIncomingCount] = useState(0);

  const loadCounts = useCallback(() => {
    if (core === null) return;
    void Promise.all([
      core.call({
        kind: "memory",
        resource: "transfers",
        method: "list",
        body: { direction: "incoming", limit: 50 },
      }),
      core.call({
        kind: "memory",
        resource: "settings_export",
        method: "staged",
        body: { state: "pending" },
      }),
    ]).then(([trRes, stgRes]) => {
      const trCount = trRes.ok
        ? ((trRes.value as { transfers?: unknown[] }).transfers?.length ?? 0)
        : 0;
      const stgCount = stgRes.ok
        ? ((stgRes.value as { batches?: unknown[] }).batches?.length ?? 0)
        : 0;
      setIncomingCount(trCount + stgCount);
    });
  }, [core]);

  useEffect(() => {
    loadCounts();
  }, [loadCounts]);

  useStateChanged(["carry_files", "remote_devices", "settings"], loadCounts);

  if (core === null) return null;

  return (
    <>
      <button
        type="button"
        className={navRowClass}
        data-nav="transfers"
        onClick={() =>
          openTransfersModal({ tab: incomingCount > 0 ? "received" : "send" })
        }
      >
        <Icon icon={settingsIcons.sync} pixels={16} />
        <span className={rowLabelClass}>{t("transfers.nav.button")}</span>
        {incomingCount === 0 ? null : (
          <span className={badgeClass}>{incomingCount}</span>
        )}
      </button>
      <TransfersModal />
    </>
  );
}
