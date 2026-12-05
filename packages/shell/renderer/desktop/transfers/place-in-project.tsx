import { t } from "@lophn/i18n";
import { Checkbox, Field, Input, Select } from "@lophn/ui/input";
import { Button } from "@lophn/ui/primitives";
import { useState } from "react";
import type { z } from "zod";

import type {
  TransferRecord,
  transfersPlace,
} from "../../../../protocol/folder/transfers.ts";
import { actionIcons } from "../../icons/mod.ts";
import type { CoreSource } from "../connection/connection.ts";
import type { ProjectItem } from "../workspaces/projects/source.ts";
import styles from "./transfers.module.css";

// 보낸 쪽의 target_project는 id·identity·title 중 무엇으로 왔을지 모른다.
function suggestedProjectId(
  transfer: TransferRecord,
  projects: readonly ProjectItem[],
): string {
  const hint = transfer.target_project;
  const match = hint
    ? projects.find(
        (p) => p.id === hint || p.identity === hint || p.title === hint,
      )
    : undefined;
  return match?.id ?? projects[0]?.id ?? "";
}

export function PlaceInProjectInline({
  core,
  transfer,
  projects,
  onPlaced,
}: {
  core: CoreSource;
  transfer: TransferRecord;
  projects: readonly ProjectItem[];
  onPlaced?: () => void;
}) {
  const [projectId, setProjectId] = useState(() =>
    suggestedProjectId(transfer, projects),
  );
  const [subdir, setSubdir] = useState(transfer.suggested_path ?? "");
  const [overwrite, setOverwrite] = useState(false);
  const [move, setMove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    readonly error: boolean;
    readonly text: string;
  } | null>(null);

  const chosen =
    projectId !== "" ? projectId : suggestedProjectId(transfer, projects);

  const submitPlace = async () => {
    if (!chosen || busy) return;
    setBusy(true);
    setFeedback(null);
    const reply = await core.call({
      kind: "memory",
      resource: "transfers",
      method: "place",
      body: {
        transfer: transfer.id,
        project: chosen,
        ...(subdir.trim() === "" ? {} : { subdir: subdir.trim() }),
        overwrite,
        move,
      },
    });
    setBusy(false);
    if (!reply.ok) {
      setFeedback({
        error: true,
        text:
          reply.error?.code === "conflict"
            ? t("transfers.place.conflict")
            : t("transfers.place.failed", {
                message: reply.error?.message ?? reply.error?.code ?? "failed",
              }),
      });
      return;
    }
    const out = reply.value as z.output<typeof transfersPlace.output>;
    setFeedback({
      error: false,
      text: t("transfers.place.done", {
        count: out.placed.length,
        dir: out.destination_dir,
      }),
    });
    onPlaced?.();
  };

  if (projects.length === 0) {
    return <p className={styles.note}>{t("home.empty.no-projects")}</p>;
  }

  return (
    <div className={styles.placeBox} data-transfer-place-box={transfer.id}>
      <div className={styles.placeFields}>
        <Field label={t("transfers.place.project")}>
          <Select
            value={chosen}
            disabled={busy}
            options={projects.map((p) => ({ value: p.id, label: p.title }))}
            onValueChange={setProjectId}
          />
        </Field>
        <Field label={t("transfers.place.subdir")}>
          <Input
            value={subdir}
            disabled={busy}
            placeholder={t("transfers.placeholder.suggested-path")}
            onChange={(e) => setSubdir(e.currentTarget.value)}
          />
        </Field>
      </div>
      <div className={styles.placeFoot}>
        <div className={styles.placeOptions}>
          <Checkbox
            label={t("transfers.place.overwrite")}
            checked={overwrite}
            disabled={busy}
            onCheckedChange={setOverwrite}
          />
          <Checkbox
            label={t("transfers.place.move")}
            checked={move}
            disabled={busy}
            onCheckedChange={setMove}
          />
        </div>
        <Button
          size="sm"
          variant="primary"
          icon={actionIcons.confirm}
          disabled={busy || !chosen}
          data-transfer-place-submit=""
          onClick={() => void submitPlace()}
        >
          {t("settings-sync.button.place-confirm")}
        </Button>
      </div>
      {feedback === null ? null : (
        <p
          className={feedback.error ? styles.error : styles.success}
          role={feedback.error ? "alert" : "status"}
        >
          {feedback.text}
        </p>
      )}
    </div>
  );
}
