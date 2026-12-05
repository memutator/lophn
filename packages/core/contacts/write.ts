// 위치 하나에 연락처 file을 쓴다. lophn 표시가 없는 같은 이름의 file은 사람의 것이라 덮지 않고, 같은 bytes면 쓰지 않는다.
// 쓰기는 temp에 쓴 뒤 rename이다.
import {
  CONTACTS_DIR,
  CONTACTS_IGNORE_PATH,
  CONTACTS_IGNORE_TEXT,
  CONTACTS_PATH,
  isContactsText,
  LEGACY_CONTACTS_PATH,
} from "../../protocol/projects/lophn-files.ts";

// file system은 인자로 받는다. 없는 file 읽기는 null이다.
export type ContactsFs = {
  read(path: string): Promise<string | null>;
  isDirectory(path: string): Promise<boolean>;
  mkdir(path: string, recursive?: boolean): Promise<void>;
  create(path: string, text: string): Promise<void>;
  write(path: string, text: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  isUntrackedOrIgnored(root: string, path: string): Promise<boolean>;
  remove(path: string): Promise<void>;
};

export type ContactsWrite = "written" | "same" | "foreign" | "missing";

export async function writeContacts(
  fs: ContactsFs,
  root: string,
  text: string,
): Promise<ContactsWrite> {
  // 사라진 위치에는 쓰지 않는다. root를 만들지도 않는다.
  if (!(await fs.isDirectory(root))) return "missing";
  await fs.mkdir(`${root}/.lophn`);
  await fs.mkdir(`${root}/${CONTACTS_DIR}`);
  const path = `${root}/${CONTACTS_PATH}`;
  const current = await fs.read(path);
  if (current !== null && !isContactsText(current)) return "foreign";
  const ignorePath = `${root}/${CONTACTS_IGNORE_PATH}`;
  if ((await fs.read(ignorePath)) === null)
    await fs.create(ignorePath, CONTACTS_IGNORE_TEXT);
  if (current !== text) {
    const temp = `${path}.tmp`;
    await fs.write(temp, text);
    await fs.rename(temp, path);
  }
  const legacy = `${root}/${LEGACY_CONTACTS_PATH}`;
  const old = await fs.read(legacy);
  if (
    old !== null &&
    isContactsText(old) &&
    (await fs.isUntrackedOrIgnored(root, LEGACY_CONTACTS_PATH)) &&
    (await fs.read(legacy)) === old
  ) {
    await fs.remove(legacy);
  }
  return current === text ? "same" : "written";
}
