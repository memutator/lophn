// Settings › Plugins의 gallery page 둘. 화면은 renderer의 PluginsPanel이고 data는 fake core의 plugin 여섯이다.
import { click } from "../../mock/drive.ts";
import { SettingsFrame } from "./settings-frame.tsx";

/** Settings › Plugins: 상태마다 plugin 하나(켜짐, 넘어져 내장으로 돌아감, 꺼짐, 믿지 않음, 내용이 바뀜, 검사에 걸림). */
export const SettingsPlugins = () => <SettingsFrame pane="plugins" />;

/** Settings › Plugins: 설정을 선언한 plugin의 줄을 눌러 form을 편 상태. */
export const SettingsPluginsForm = () => (
  <SettingsFrame
    pane="plugins"
    steps={[
      () => click('[data-plugin="review-notes"] [data-action="expand-plugin"]'),
    ]}
  />
);
