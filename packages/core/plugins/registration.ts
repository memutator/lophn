// plugin의 core 등록. core가 memory route를 가져가고 handler는 wiring이 route 이름으로 붙인다.
import {
  pluginsAction,
  pluginsDelete,
  pluginsHook,
  pluginsReload,
  pluginsReport,
  pluginsSetEnabled,
  pluginsSetValue,
  pluginsTrust,
  pluginsUntrust,
} from "../../protocol/plugins/mod.ts";

export function createCoreRegistration() {
  return {
    memoryRoutes: [
      pluginsTrust,
      pluginsUntrust,
      pluginsDelete,
      pluginsSetEnabled,
      pluginsReload,
      pluginsAction,
      pluginsSetValue,
      pluginsReport,
      pluginsHook,
    ],
  };
}
