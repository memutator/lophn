// agent가 `lophn send`를 실행했을 때 대화 줄에 그리는 실시간 Transfer 상태 카드.
import { t } from "@lophn/i18n";
import { StatusMark } from "@lophn/ui/feedback";
import { Button, Icon } from "@lophn/ui/primitives";
import {
  type ReactElement,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { z } from "zod";

import type {
  TransferRecord,
  transfersStatus,
} from "../../../../protocol/folder/transfers.ts";
import { useStateChanged } from "../../desktop/connection/core-read.ts";
import { useOptionalEventClient } from "../../desktop/connection/events/hooks.tsx";
import { useMachinesView } from "../../desktop/machines/context.tsx";
import {
  describeTransferState,
  openTransfersModal,
} from "../../desktop/transfers/transfers-store.ts";
import { actionIcons, settingsIcons } from "../../icons/mod.ts";
import type { SourceResult, ToolCallBodyView } from "../agent-tab-source.ts";
import styles from "./activity.module.css";
import type { ToolCallView } from "./model.ts";
import { inputText, outputText } from "./tool-body-text.ts";

const TRF_ID_RE = /\b(trf_[0-9a-hjkmnp-tv-z]{26})\b/i;

interface ParsedTransferCall {
  readonly transferId: string | null;
  readonly computer: string | null;
  readonly fileCount: number | null;
}

function parseTransferBodies(
  title: string,
  inRaw: string | null,
  outRaw: string | null,
): ParsedTransferCall {
  let transferId: string | null = null;
  let computer: string | null = null;
  let fileCount: number | null = null;

  if (outRaw !== null) {
    const idMatch = TRF_ID_RE.exec(outRaw);
    if (idMatch?.[1]) transferId = idMatch[1].toLowerCase();
    try {
      const json = JSON.parse(outRaw) as {
        transfer?: unknown;
        to_name?: unknown;
        files?: unknown[];
        content?: {
          transfer?: unknown;
          to_name?: unknown;
          files?: unknown[];
        };
      };
      const payload = json.content ?? json;
      if (typeof payload.transfer === "string") {
        transferId = payload.transfer;
      }
      if (typeof payload.to_name === "string") {
        computer = payload.to_name;
      }
      if (Array.isArray(payload.files)) {
        fileCount = payload.files.length;
      }
    } catch {
      const toLine = /^to:\s*(.+?)\s*\(mch_/m.exec(outRaw);
      if (toLine?.[1]) computer = toLine[1].trim();
      const filesLine = /^files\s*\((\d+)\):/m.exec(outRaw);
      if (filesLine?.[1]) fileCount = Number(filesLine[1]);
    }
  }

  if (inRaw !== null && (computer === null || fileCount === null)) {
    try {
      const json = JSON.parse(inRaw) as {
        on?: unknown;
        to?: unknown;
        paths?: unknown[];
      };
      if (computer === null) {
        if (typeof json.on === "string") computer = json.on;
        else if (typeof json.to === "string") computer = json.to;
      }
      if (fileCount === null && Array.isArray(json.paths)) {
        fileCount = json.paths.length;
      }
    } catch {
      // shell 문자열일 수 있다.
    }
  }

  if (computer === null) {
    const onFlag = /--on(?:=|\s+)(?:"([^"]+)"|'([^']+)'|(\S+))/.exec(
      inRaw ?? title,
    );
    const val = onFlag?.[1] ?? onFlag?.[2] ?? onFlag?.[3];
    if (val) computer = val;
  }

  return { transferId, computer, fileCount };
}

export function TransferToolCard({
  call,
  readBody,
}: {
  call: ToolCallView;
  readBody: (
    toolCall: string,
    part: "input" | "output",
  ) => Promise<SourceResult<ToolCallBodyView>>;
}): ReactElement {
  const client = useOptionalEventClient();
  const core = client?.core ?? null;
  const view = useMachinesView();
  const [inText, setInText] = useState<string | null>(
    call.item.body?.input ?? null,
  );
  const [outText, setOutText] = useState<string | null>(
    call.item.body?.output ?? null,
  );
  const [liveRecord, setLiveRecord] = useState<TransferRecord | null>(null);

  useEffect(() => {
    let live = true;
    void Promise.all([
      readBody(call.id, "input"),
      readBody(call.id, "output"),
    ]).then(([inp, out]) => {
      if (!live) return;
      if (inp.ok) setInText(inputText(call, inp.value));
      if (out.ok) setOutText(outputText(call, out.value));
    });
    return () => {
      live = false;
    };
  }, [call, call.id, call.state, readBody]);

  const parsed = useMemo(
    () => parseTransferBodies(call.title, inText, outText),
    [call.title, inText, outText],
  );

  const loadLive = useCallback(() => {
    if (core === null || parsed.transferId === null) return;
    void core
      .call({
        kind: "memory",
        resource: "transfers",
        method: "status",
        body: { transfer: parsed.transferId },
      })
      .then((res) => {
        if (res.ok) {
          setLiveRecord(
            (res.value as z.output<typeof transfersStatus.output>).transfer,
          );
        }
      });
  }, [core, parsed.transferId]);

  useEffect(() => {
    loadLive();
  }, [loadLive]);

  useStateChanged(["carry_files", "remote_devices"], loadLive);

  const nameOf = useCallback(
    (id: string) =>
      view?.machines.find((m) => m.id === id)?.name ??
      (view?.thisComputer?.id === id ? view.thisComputer.name : id),
    [view],
  );

  const computerLabel = liveRecord?.to_name ?? parsed.computer ?? call.title;
  const count = liveRecord?.files.length ?? parsed.fileCount;
  const status =
    liveRecord !== null
      ? describeTransferState(liveRecord, nameOf)
      : call.state === "running"
        ? {
            tone: "neutral" as const,
            label: t("transfers.card.sending"),
          }
        : call.state === "error" ||
            call.state === "denied" ||
            call.state === "cancelled"
          ? {
              tone: "critical" as const,
              label: t("settings-sync.state.transfer-failed"),
            }
          : {
              tone: "neutral" as const,
              label: t("settings-sync.state.transfer-queued"),
            };

  return (
    <div
      className={styles.transferCard}
      data-transfer-tool-card={parsed.transferId ?? call.id}
    >
      <div className={styles.transferCardHead}>
        <div className={styles.transferCardTitle}>
          <Icon icon={settingsIcons.sync} pixels={15} />
          <span>
            {t("transfers.card.heading", { computer: computerLabel })}
          </span>
          {count === null ? null : (
            <span className={styles.transferCardCount}>
              {t("settings-sync.label.staged-files", { count })}
            </span>
          )}
        </div>
        <Button
          size="sm"
          variant="ghost"
          icon={actionIcons.open}
          onClick={() =>
            openTransfersModal({
              tab: "activity",
              transferId: parsed.transferId,
            })
          }
        >
          {t("transfers.card.open-modal")}
        </Button>
      </div>
      <StatusMark tone={status.tone} label={status.label} />
      {liveRecord && liveRecord.files.length > 0 ? (
        <div className={styles.transferCardFiles}>
          {liveRecord.files.map((f) => (
            <span key={f.rel_path}>{f.name}</span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
