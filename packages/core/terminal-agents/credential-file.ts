// GUI 탭의 CLI가 `lophn`을 부를 turn 자격 file. CLI는 오래 살아 env가 띄울 때 정해지므로 env에는 이 경로만 두고(secret이 아니다),
// core가 turn이 열릴 때 그 turn의 자격을 쓰고 끝나면 지운다. 자격의 규칙(그 session·그 turn에만, turn 끝에 끝남)은 그대로다.
// 탭(터미널)마다 file 하나이고 per-run 폴더 안 0700 폴더에 0600으로 둔다. core가 끝나면 per-run 폴더와 함께 사라진다.
// 탭 shell의 env는 터미널 참조(PTY host가 열면서 정한다)를 알기 전에 정해져서 file 이름을 먼저 `reserve`하고 열린 뒤 `bind`로 잇는다.
// TUI turn(shell이 띄운 CLI)과 GUI turn(core가 띄운 CLI)이 같은 file을 쓴다.
import { join } from "node:path";

export type CredentialFiles = {
  /** 그 탭의 CLI env에 넣을 경로. */
  pathOf(terminalRef: string): string;
  /** 탭을 열기 전에 그 탭의 file 이름을 정하고 경로를 준다(shell env에 먼저 넣는다). 열린 뒤 `bind`로 그 터미널의 file이 된다. */
  reserve(name: string): string;
  bind(name: string, terminalRef: string): void;
  write(terminalRef: string, token: string): void;
  remove(terminalRef: string): void;
};

export function createCredentialFiles(deps: {
  root: string;
  fs: {
    mkdir(path: string, mode: number): void;
    write(path: string, text: string, mode: number): void;
    // 없으면 아무것도 하지 않는다.
    remove(path: string): void;
  };
}): CredentialFiles {
  // terminal ref(`trm_<ULID>`)는 core가 만든 id라 그대로 file 이름이다. 미리 정한 이름이 있으면 그것이다.
  const names = new Map<string, string>();
  const pathOf = (terminalRef: string) =>
    join(deps.root, names.get(terminalRef) ?? terminalRef);
  return {
    pathOf,
    reserve: (name) => join(deps.root, name),
    bind(name, terminalRef) {
      names.set(terminalRef, name);
    },
    write(terminalRef, token) {
      deps.fs.mkdir(deps.root, 0o700);
      deps.fs.write(pathOf(terminalRef), token, 0o600);
    },
    remove(terminalRef) {
      deps.fs.remove(pathOf(terminalRef));
    },
  };
}
