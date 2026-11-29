// plugin viewer가 받는 `file`. 읽고 쓰는 길은 창이 file을 여는 길(`sessions.files`, shell main이 디스크를 직접 읽고 쓴다)이라
// 권한은 지금 그대로다: 읽기 전용으로 연 file에는 `write`가 없고, 쓰기는 마지막으로 읽은 hash를 base로 보내 디스크가 그 뒤에 바뀌었으면 `conflict`다.
import type {
  FileChanged,
  FileReply,
  FileText,
  FileWritten,
} from "../../../ipc/files.ts";
import type { EditorSessions } from "../sessions.ts";

export interface PluginFile {
  read(): Promise<FileReply<FileText>>;
  /** 읽기 전용으로 연 file에는 없다. */
  write?(text: string): Promise<FileReply<FileWritten>>;
  /** 밖에서 바뀌면 부른다. 해제는 반환 함수다. */
  watch(listener: (change: FileChanged) => void): () => void;
}

export function pluginFileAccess(input: {
  path: string;
  readOnly: boolean;
  sessions: Pick<EditorSessions, "files" | "watch">;
}): PluginFile {
  const { path, readOnly, sessions } = input;
  // null이면 새 file이다(이미 있으면 `conflict`). 읽기와 쓰기가 성공할 때마다 따라간다.
  let base: string | null = null;
  return {
    async read() {
      const reply = await sessions.files.read({ path });
      if (reply.ok) base = reply.value.hash;
      return reply;
    },
    ...(readOnly
      ? {}
      : {
          async write(text: string) {
            const reply = await sessions.files.write({
              path,
              base_hash: base,
              text,
            });
            if (reply.ok) base = reply.value.hash;
            return reply;
          },
        }),
    watch: (listener) => sessions.watch(path, listener),
  };
}
