import { t } from "@lophn/i18n";
import { Dialog } from "@lophn/ui/overlay";

import type { CleanUpMode } from "../../../../protocol/base/follow-ups.ts";
import {
  CascadeDeleteActions,
  CascadeImpactDetails,
  useImpact,
} from "../../shell/cascade-delete-confirm.tsx";

export function DeleteAgentDialog({
  agentId,
  name,
  busy = false,
  failed = false,
  onCancel,
  onConfirm,
}: {
  agentId: string;
  name: string;
  busy?: boolean;
  failed?: boolean;
  onCancel: () => void;
  onConfirm: (cleanUp: CleanUpMode) => void;
}) {
  const impact = useImpact({ kind: "agent", agent: agentId });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onCancel();
      }}
      title={t("project-workspace.heading.agent-editor-delete-title", { name })}
      actions={
        <CascadeDeleteActions
          report={impact.report}
          loading={impact.loading}
          busy={busy}
          confirmLabel={t(
            "project-workspace.button.agent-editor-delete-confirm",
          )}
          confirmAction="confirm-delete-agent"
          onCancel={onCancel}
          onConfirm={onConfirm}
        />
      }
    >
      <p>{t("project-workspace.notice.agent-editor-delete-body")}</p>
      <CascadeImpactDetails report={impact.report} loading={impact.loading} />
      {failed ? (
        <p role="alert">{t("project-workspace.notice.agents-delete-failed")}</p>
      ) : null}
    </Dialog>
  );
}
