// 사람이 고른 viewer는 설정 `shell.file_viewers`(이 컴퓨터)에 확장자(없으면 file 이름)마다 둔다. 기억한 id가 지금 후보에 없어도 값은 지우지 않는다.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { CoreSource } from "../../desktop/connection/connection.ts";
import { useStateChanged } from "../../desktop/connection/core-read.ts";
import { useMachineEventClient } from "../../desktop/machines/scope.tsx";

const KEY = "shell.file_viewers";

interface SettingsList {
  settings: { key: string; default?: unknown; chosen?: unknown }[];
}

export interface ViewerChoiceStore {
  /** key(확장자나 file 이름)마다 고른 viewer id. */
  readonly chosen: Readonly<Record<string, string>>;
  choose(key: string, id: string): void;
}

export function useViewerChoice(
  core: CoreSource | undefined,
): ViewerChoiceStore {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const latest = useRef(chosen);
  latest.current = chosen;
  const load = useCallback(() => {
    if (core === undefined) return;
    void core
      .call({
        kind: "memory",
        resource: "settings",
        method: "list",
        body: { keys: [KEY] },
      })
      .then((reply) => {
        if (!reply.ok) return;
        const found = (reply.value as SettingsList).settings.find(
          (one) => one.key === KEY,
        );
        setChosen(
          (found?.chosen ?? found?.default ?? {}) as Record<string, string>,
        );
      });
  }, [core]);
  useEffect(load, [load]);
  // 이 컴퓨터의 설정이라 원격 workspace의 file 탭도 이 컴퓨터의 settings 변경을 듣는다.
  useStateChanged(["settings"], load, useMachineEventClient(null));
  const choose = useCallback(
    (key: string, id: string) => {
      const next = { ...latest.current, [key]: id };
      latest.current = next;
      setChosen(next);
      void core?.call({
        kind: "memory",
        resource: "settings",
        method: "update",
        body: { changes: [{ key: KEY, action: "set", value: next }] },
      });
    },
    [core],
  );
  return useMemo(() => ({ chosen, choose }), [chosen, choose]);
}
