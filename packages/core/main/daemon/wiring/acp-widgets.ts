// agy 대화가 답에 낸 widget(`acp/widget_read`). 화면이 아무 path나 물어 읽지 못하게, 읽는 file은 그 대화 handle의 상태에
// 있는 `widgets`의 path이고 realpath가 그 agy 대화의 artifact 폴더 안인 일반 file뿐이다.
import { constants } from "node:fs";
import { open, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { sep } from "node:path";
import { err, ok, type Result } from "../../../../base/mod.ts";
import type { AcpState } from "../../../../protocol/acp/mod.ts";
import { acpWidgetRead } from "../../../../protocol/acp/routes.ts";
import { brainFolder, insideBrain } from "../../../harness-gui/agent-embed.ts";
import { bytesFileStream } from "../../../server/mod.ts";
import type { WiringFactory } from "./context.ts";

// artifact scheme(`artifact.md` 지키는 것 5)과 같은 상한이다.
const WIDGET_MAX_BYTES = 4 * 1024 * 1024;

const notFound = () =>
  err({ code: "not_found" as const, message: "No such widget in this chat." });

export async function readWidget(
  deps: {
    snapshot(terminal: string): Result<AcpState> | undefined;
    home: string;
  },
  terminal: string,
  path: string,
): Promise<Result<Uint8Array>> {
  const snapshot = deps.snapshot(terminal);
  if (snapshot === undefined) return notFound();
  if (!snapshot.ok) return snapshot;
  const { items, session: meta } = snapshot.value;
  const conversation = meta?.cli_session ?? null;
  if (conversation === null) return notFound();
  const listed = items.some(
    (item) =>
      item.kind === "message" &&
      (item.widgets ?? []).some((widget) => widget.path === path),
  );
  const folder = brainFolder(deps.home, conversation);
  if (!listed || folder === null || !insideBrain(folder, path)) {
    return notFound();
  }
  let file;
  try {
    const real = await realpath(path);
    if (!real.startsWith((await realpath(folder)) + sep)) return notFound();
    // FIFO나 device를 열면 읽을 상대가 없어 thread가 영영 막힌다. 열기 전에 일반 file인지 본다.
    if (!(await stat(real)).isFile()) return notFound();
    file = await open(
      real,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
  } catch {
    return notFound();
  }
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > WIDGET_MAX_BYTES) return notFound();
    return ok(new Uint8Array(await file.readFile()));
  } finally {
    await file.close();
  }
}

export const acpWidgetsWiring: WiringFactory = () => ({
  name: "acp-widgets",
  build(ctx) {
    return ok({
      fileStreams: [
        [
          `${acpWidgetRead.resource}/${acpWidgetRead.method}`,
          async (_who, input) => {
            const { terminal, path } = acpWidgetRead.input.parse(input) as {
              terminal?: string;
              path: string;
            };
            if (terminal === undefined) return notFound();
            const read = await readWidget(
              {
                snapshot: (one) =>
                  ctx.peek.terminalAgents?.coding.snapshot(one),
                home: homedir(),
              },
              terminal,
              path,
            );
            return read.ok
              ? ok(bytesFileStream(read.value, "text/html"))
              : read;
          },
        ],
      ],
    });
  },
});
