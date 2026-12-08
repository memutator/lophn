// The Workflows tab of a project: its workflow definitions, and under each its runs. A run is the coordinator's session, so
// a run row is that session's row and opens its conversation. Starting one (the definition's inputs form) and writing a
// definition are done on the computer.
import { t } from "@lophn/i18n";
import { Divider, Icon, Row } from "@lophn/ui-native";
import { Workflow } from "lucide-react-native";
import { Fragment } from "react";
import { View } from "react-native";
import { useNav } from "../../app/nav.ts";
import {
  sessionIn,
  useSessionTarget,
  useWorkflows,
  useWorkspaces,
  type WorkflowRun,
} from "../../data/mod.ts";
import { ago, EmptyNote, Face, LOPHN, SessionDot } from "../../parts/mod.ts";
import { Failed } from "./common.tsx";
import { subOf } from "./sessions.tsx";

function RunRow({ run }: { run: WorkflowRun }) {
  const nav = useNav();
  const target = useSessionTarget(run.session);
  // The session list drops a session a week after it went quiet; such a run shows when it started and no state.
  const row = sessionIn(useWorkspaces(), run.session)?.row;
  return (
    <Row
      dim={row === undefined}
      lead={<Face look={row?.who?.avatar ?? LOPHN} size={24} />}
      title={row?.title ?? run.workflow}
      sub={row === undefined ? ago(run.started_at) : subOf(row)}
      end={row === undefined ? undefined : <SessionDot status={row.status} />}
      onPress={
        target === null
          ? undefined
          : () => nav.open({ name: "session", ...target })
      }
    />
  );
}

export function WorkflowsTab({ project }: { project: string }) {
  const flows = useWorkflows(project);
  if (flows.loaded.state === "loading") return null;
  if (flows.loaded.state === "failed") return <Failed onRetry={flows.reload} />;
  const { definitions, runs } = flows.loaded.value;
  if (definitions.length === 0) {
    return <EmptyNote>{t("workflow.empty.sidebar")}</EmptyNote>;
  }
  return (
    <>
      {definitions.map((entry, at) => (
        <Fragment key={entry.name}>
          {at > 0 && <Divider spacing={8} />}
          <Row
            strong
            lead={
              <View style={{ width: 24, alignItems: "center" }}>
                <Icon icon={Workflow} />
              </View>
            }
            title={entry.name}
            sub={entry.problem?.message ?? entry.coordinator ?? undefined}
          />
          {entry.id !== undefined &&
            runs
              .filter((run) => run.workflow_id === entry.id)
              .map((run) => <RunRow key={run.session} run={run} />)}
        </Fragment>
      ))}
    </>
  );
}
