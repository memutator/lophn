import { createSurfaceCommands } from "./commands.ts";

// writer·reader Worker가 싣는 팀 등록이다. 표는 wiring/ui-surfaces.ts의 schema step이 만든다.
export function createCoreRegistration() {
  const commands = createSurfaceCommands();
  return { commands: [commands.show, commands.update] };
}
