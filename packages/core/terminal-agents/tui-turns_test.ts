import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ok } from "../../base/mod.ts";
import { createCredentialFiles } from "./credential-file.ts";
import { createTuiTurns } from "./tui-turns.ts";

const settle = async () => {
  for (let i = 0; i < 6; i += 1) await new Promise((r) => setImmediate(r));
};

// TUI turn의 자격: hook이 turn 시작을 알리면 그 탭에 묶인 기록으로 자격을 내어 탭의 자격 file에 쓰고, 끝나면 file을 비우고 자격을 끝낸다.
// 자격이 turn 밖에 남으면 사람이 친 다음 명령이 agent로 돈다.
test("a TUI turn writes the tab's credential file when it starts and clears it and ends the credential when it ends", async () => {
  const root = mkdtempSync(join(tmpdir(), "lophn-tui-turns-"));
  try {
    const files = createCredentialFiles({
      root: join(root, "credentials"),
      fs: {
        mkdir: (path, mode) => void mkdirSync(path, { recursive: true, mode }),
        write: (path, text, mode) => writeFileSync(path, text, { mode }),
        remove: (path) => rmSync(path, { force: true }),
      },
    });
    // 탭을 열기 전에 정한 이름이 그 터미널의 file이다(shell env에 먼저 넣은 경로).
    const path = files.reserve("key-a");
    files.bind("key-a", "trm_a");
    const issued: string[] = [];
    const ended: string[] = [];
    let bound: string | null = "ses_1";
    let boundListener:
      | ((event: { terminal: string; session: string }) => void)
      | null = null;
    let gui = false;
    const turns = createTuiTurns({
      members: () => ({
        credential: async (session) => {
          issued.push(session);
          return ok({
            turn: `trn_${issued.length}`,
            token: `token-${session}`,
          });
        },
        end: (turn) => void ended.push(turn),
      }),
      files,
      records: {
        recordOf: () => bound,
        onBound: (listener) => {
          boundListener = listener;
          return () => {};
        },
      },
      guiOwns: () => gui,
      log: (message) => assert.fail(message),
    });

    turns.started("trm_a");
    await settle();
    assert.equal(readFileSync(path, "utf8"), "token-ses_1");
    turns.ended("trm_a");
    assert.equal(existsSync(path), false);
    assert.deepEqual(ended, ["trn_1"]);

    // 기록이 아직 없던 turn은 기록이 묶이면 낸다.
    bound = null;
    turns.started("trm_a");
    await settle();
    assert.equal(existsSync(path), false);
    boundListener!({ terminal: "trm_a", session: "ses_2" });
    await settle();
    assert.equal(readFileSync(path, "utf8"), "token-ses_2");
    turns.ended("trm_a");

    // GUI handle이 있는 탭은 GUI가 자격을 낸다.
    gui = true;
    turns.started("trm_a");
    await settle();
    assert.equal(existsSync(path), false);
    assert.equal(issued.length, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
