// 위치(project 폴더, lophn worktree, 앱 source)마다 연락처 file을 쓴다. 위치 목록과 card 읽기는 인자로 받는다.
// 지운 위치의 file은 지우러 가지 않는다(남은 file은 사람 것일 수 있다).
import type { Result } from "../../base/mod.ts";
import { contactWorkspaceKey } from "../../protocol/lophn-agent/contacts.ts";
import type { AgentCard, Workspace } from "../../protocol/lophn-agent/mod.ts";
import { CONTACTS_PATH } from "../../protocol/projects/lophn-files.ts";
import { contactsText, type ImportedContact } from "./format.ts";
import { type ContactsFs, writeContacts } from "./write.ts";

export { contactsText, type ImportedContact } from "./format.ts";
export type { ContactsFs } from "./write.ts";

export type ContactsLocation = {
  path: string;
  workspace: Workspace | null;
  managed?: boolean;
};

export type ContactsDeps = {
  fs: ContactsFs;
  locations(): ContactsLocation[];
  cards(workspace: Workspace | null): Promise<Result<AgentCard[]>>;
  imported?(workspace: Workspace | null): readonly ImportedContact[];
  log(message: string): void;
};

export function createContacts(deps: ContactsDeps) {
  // 표시 없는 file을 건너뛴 위치. 같은 줄을 갱신마다 되풀이하지 않는다.
  const warned = new Set<string>();
  // 한 번에 하나만 돈다. 겹친 요청은 앞이 끝난 뒤에 이어진다.
  let chain: Promise<void> = Promise.resolve();

  async function run(
    only: (workspace: Workspace | null) => boolean,
  ): Promise<void> {
    const seen = new Set<string>();
    const texts = new Map<string, { text: string; imports: number } | null>();
    for (const location of deps.locations()) {
      if (seen.has(location.path) || !only(location.workspace)) continue;
      seen.add(location.path);
      const key = contactWorkspaceKey(location.workspace);
      if (!texts.has(key)) {
        const cards = await deps.cards(location.workspace);
        const imported = cards.ok
          ? (deps.imported?.(location.workspace) ?? [])
          : [];
        texts.set(
          key,
          cards.ok
            ? {
                text: contactsText(cards.value, imported),
                imports: imported.length,
              }
            : null,
        );
        if (!cards.ok)
          deps.log(`cannot read agent cards: ${cards.error.message}`);
      }
      const result = texts.get(key);
      if (result == null) continue;
      try {
        if (location.managed && result.imports > 0)
          await deps.fs.mkdir(location.path, true);
        const done = await writeContacts(deps.fs, location.path, result.text);
        if (done === "foreign" && !warned.has(location.path)) {
          warned.add(location.path);
          deps.log(
            `skipped ${location.path}/${CONTACTS_PATH}: it is not made by lophn`,
          );
        }
      } catch (cause) {
        deps.log(`cannot write contacts in ${location.path}: ${String(cause)}`);
      }
    }
  }

  return {
    // `only`가 거른 workspace의 위치만 다시 쓴다. 없으면 전부다.
    write(
      only: (workspace: Workspace | null) => boolean = () => true,
    ): Promise<void> {
      chain = chain.then(() => run(only));
      return chain;
    },
  };
}
