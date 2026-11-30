import { type File, FileMode } from "expo-file-system";
import { createContext, useContext } from "react";
import { AppState } from "react-native";
import type { Clock } from "../../../base/mod.ts";
import type { RemoteDiagnostics } from "../../../remote-client/mod.ts";

const FILE_BYTES = 128 * 1024;
const BATCH_LINES = 128;

export type RemoteLog = RemoteDiagnostics & {
  flush(): void;
  read(): Promise<string>;
};

export function createRemoteLog(deps: {
  clock: Clock;
  now(): number;
  file(name: string): File;
  schedule(run: () => void): () => void;
}): RemoteLog {
  const pending: string[] = [];
  let cancel: (() => void) | undefined;
  let writing = Promise.resolve();

  async function append() {
    if (pending.length === 0) return;
    const bytes = new TextEncoder().encode(pending.splice(0).join(""));
    const file = deps.file("remote.jsonl");
    if (file.exists && (file.size ?? 0) + bytes.length > FILE_BYTES) {
      const previous = deps.file("remote.previous.jsonl");
      if (previous.exists) previous.delete();
      file.move(previous);
    }
    const current = deps.file("remote.jsonl");
    if (!current.exists) current.create();
    const handle = current.open(FileMode.ReadWrite);
    try {
      handle.offset = handle.size ?? 0;
      await handle.writeBytes(bytes);
    } finally {
      handle.close();
    }
  }

  function flush() {
    cancel?.();
    cancel = undefined;
    writing = writing.then(append).catch(() => {
      console.warn("Could not write the remote diagnostics log");
    });
  }

  return {
    now: deps.now,
    record(event, fields) {
      const entry = {
        timestamp: deps.clock.now(),
        event,
        app_state: AppState.currentState,
        ...fields,
      };
      pending.push(`${JSON.stringify(entry)}\n`);
      if (pending.length > BATCH_LINES) pending.shift();
      cancel ??= deps.schedule(flush);
    },
    flush,
    read() {
      flush();
      const read = writing.then(async () => {
        const previous = deps.file("remote.previous.jsonl");
        const current = deps.file("remote.jsonl");
        const files = await Promise.all(
          [previous, current].map((file) => (file.exists ? file.text() : "")),
        );
        return files.join("");
      });
      writing = read.then(() => {}, () => {});
      return read;
    },
  };
}

export const RemoteLogContext = createContext<RemoteLog | null>(null);

export function useRemoteLog() {
  return useContext(RemoteLogContext);
}
