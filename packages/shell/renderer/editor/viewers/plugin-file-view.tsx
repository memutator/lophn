// plugin(또는 앱)이 낸 viewer 탭. 머리에는 viewer 고르기만 있고 Info·Delete·저장 상태는 없다: `FileFrame`이 내장 편집기의 저장 session에 묶여 있다.
// 본문은 등록의 component를 registry의 boundary(`SlotItem`) 안에서 받는 값 `{path, readOnly, file, settings}`로 그린다.
// 던지면 registry가 그 등록을 빼고 `render_threw`를 남기므로 `DocumentView`가 내장 viewer로 다시 그린다.
import { useMemo } from "react";

import type { SlotRegistration } from "../../../../protocol/plugins/mod.ts";
import { useCardHead } from "../../parts/card-head/card-head.tsx";
import { ViewBar } from "../../parts/view-bar/view-bar.tsx";
import { SlotItem } from "../../plugins/slot.tsx";
import type { EditorSessions } from "../sessions.ts";
import { ViewerChoice } from "../view-bar.tsx";
import { pluginFileAccess } from "./plugin-file.ts";
import styles from "./plugin-file-view.module.css";

export function PluginFileView({
  registration,
  path,
  readOnly,
  sessions,
}: {
  registration: SlotRegistration;
  path: string;
  readOnly: boolean;
  sessions: EditorSessions;
}) {
  // card 안이면 `ViewerChoiceScope`가 머리 줄에 고르기를 붙인다.
  const inCard = useCardHead({}, []);
  const file = useMemo(
    () => pluginFileAccess({ path, readOnly, sessions }),
    [path, readOnly, sessions],
  );
  return (
    <div className={styles.tab} data-file-tab="plugin">
      {inCard ? null : (
        <ViewBar lead={null}>
          <ViewerChoice />
        </ViewBar>
      )}
      <div className={styles.body}>
        <SlotItem
          registration={registration}
          props={{ path, readOnly, file }}
        />
      </div>
    </div>
  );
}
