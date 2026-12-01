// 앱 workspace gallery(App details, preview 탭, Logs)가 core에서 읽는 route의 답. 화면이 `useCoreRead`로 읽으므로
// page는 MockDesktop의 events 연결을 이것으로 감싼다: 아래 route는 여기서 답하고 나머지는 원래 연결이 답한다.
// fake 쓰기가 바꾼 것은 `StateChanged`로 흘려 화면이 다시 읽게 한다.
import type { StateChange } from "../../../../packages/protocol/events/changes.ts";
import { previewsGet } from "../../../../packages/protocol/apps/previews.ts";
import { jobList } from "../../../../packages/protocol/jobs/jobs.ts";
import { runList } from "../../../../packages/protocol/runs/runs.ts";
import {
  type FakeAnswer,
  fakeAnswer,
  type StateChanges,
} from "../../../../packages/shell/renderer/desktop/connection/events/fake-source.ts";
import type { PreviewSource } from "../../../../packages/shell/renderer/workspace/app-preview-tab.tsx";
import { fixedRuns } from "../scenarios/orders-shop.ts";

const COMMON = { as_of_seq: "0", next_cursor: null } as const;

/** 앱 Logs의 run 기록과 그 run을 연 job 제목. empty면 기록이 없다. */
export function runAnswers(app: string, empty: boolean): FakeAnswer[] {
  const runs = empty ? [] : fixedRuns(app);
  return [
    fakeAnswer(runList, () => ({
      ...COMMON,
      runs: runs.map((run) => ({
        ...run,
        job: run.job?.id ?? null,
      })) as never,
    })),
    fakeAnswer(jobList, () => ({
      ...COMMON,
      jobs: runs.flatMap((run) =>
        run.job === null ? [] : [{ id: run.job.id, title: run.job.title }],
      ) as never,
    })),
  ];
}

/** 그 앱에 ready인 preview 하나(running이 false면 없음). [Stop]이 멈추고 app_runtime 변경을 낸다. */
export function fakePreview(
  running: boolean,
  release: string,
  initialDevices: Awaited<ReturnType<PreviewSource["devices"]>>,
) {
  let devices = [...initialDevices];
  const listeners = new Set<(changes: StateChange[]) => void>();
  const source: PreviewSource = {
    devices: () => Promise.resolve(devices),
    saveDevices: (next) => {
      devices = [...next];
      return Promise.resolve(true);
    },
    stop: (app) => {
      running = false;
      for (const listener of [...listeners]) {
        listener([{ name: "app_runtime", id: app }]);
      }
      return Promise.resolve();
    },
  };
  const answers = [
    fakeAnswer(previewsGet, ({ app }) => ({
      observation: running
        ? {
            app,
            release,
            bundle_hash: "0".repeat(64),
            mode: "preview" as const,
            process_nonce: "pv1",
            endpoint: null,
            ready: true,
            accepting: false as const,
          }
        : null,
      observed_at: null,
    })),
  ];
  const onChanged: StateChanges = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return { source, answers, onChanged };
}
