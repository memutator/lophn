// A computer woke the phone with a hidden push (core `remote/phone-wake.ts`): carry once with that computer over a link
// opened only for this, then close it. Imported from index.ts so the task is defined before expo-task-manager runs it,
// also in a JS context started without the app (the app is closed).
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import { AppState } from "react-native";
import { connectOnce } from "../../data/phone.ts";
import { readRoster } from "../../pairing/saved.ts";
import { deviceKey, loadComputers, loadRosterText } from "../../pairing/store.ts";
import { carryRosterMachines } from "./carry.ts";
import { carrier, noteWoken } from "./native.ts";

const TASK = "lophn-carry-wake";
// Android gives a woken app little time. A computer that has not let the phone in by then waits for the next cue.
const CONNECT_MS = 15_000;

/** The computer (its host key) a hidden carry push names, or null for any other notification. */
export function wakeHost(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null || "actionIdentifier" in payload) return null;
  const fields = (payload as { data?: unknown }).data;
  if (typeof fields !== "object" || fields === null) return null;
  // Expo hands the push's data over as a JSON string; which field carries it differs between versions.
  const { dataString, body } = fields as { dataString?: unknown; body?: unknown };
  const text = typeof dataString === "string" ? dataString : typeof body === "string" ? body : null;
  let data: unknown = fields;
  if (text !== null) {
    try {
      data = JSON.parse(text);
    } catch {
      return null;
    }
  }
  const { kind, host } = (data ?? {}) as { kind?: unknown; host?: unknown };
  return kind === "carry" && typeof host === "string" ? host : null;
}

async function carryFor(host: string): Promise<boolean> {
  const saved = await loadComputers();
  const computer = saved.find((one) => one.key === host && one.disputed !== true);
  if (computer?.machine === undefined) return false;
  const link = await connectOnce(computer, await deviceKey(), CONNECT_MS);
  if (link === null) return false;
  try {
    await carrier().visit(
      computer.machine,
      link,
      carryRosterMachines(saved, readRoster(loadRosterText())),
    );
  } finally {
    link.close();
  }
  noteWoken(Date.now());
  return true;
}

TaskManager.defineTask<Notifications.NotificationTaskPayload>(TASK, async ({ data }) => {
  const host = wakeHost(data);
  // In front, the open links carry already.
  if (host === null || AppState.currentState === "active") {
    return Notifications.BackgroundNotificationTaskResult.NoData;
  }
  const carried = await carryFor(host).catch(() => false);
  return carried
    ? Notifications.BackgroundNotificationTaskResult.NewData
    : Notifications.BackgroundNotificationTaskResult.Failed;
});

void Notifications.registerTaskAsync(TASK).catch(() => {});
