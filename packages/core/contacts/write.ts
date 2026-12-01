// 위치 하나에 연락처 file을 쓴다. lophn 표시가 없는 같은 이름의 file은 사람의 것이라 덮지 않고, 같은 bytes면 쓰지 않는다.
// 쓰기는 temp에 쓴 뒤 rename이다.
import {
  CONTACTS_PATH,
  isContactsText,
} from "../../protocol/projects/lophn-files.ts";

// file system은 인자로 받는다. 없는 file 읽기는 null이다.
export type ContactsFs = {
  read(path: string): Promise<string | null>;
  isDirectory(path: string): Promise<boolean>;
  mkdir(path: string): Promise<void>;
  write(path: string, text: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
};

export type ContactsWrite = "written" | "same" | "foreign" | "missing";

export async function writeContacts(
  fs: ContactsFs,
  root: string,
  text: string,
): Promise<ContactsWrite> {
  // 사라진 위치에는 쓰지 않는다. root를 만들지도 않는다.
  if (!(await fs.isDirectory(root))) return "missing";
  const path = `${root}/${CONTACTS_PATH}`;
  const current = await fs.read(path);
  if (current !== null && !isContactsText(current)) return "foreign";
  if (current === text) return "same";
  await fs.mkdir(`${root}/.lophn`);
  const temp = `${path}.tmp`;
  await fs.write(temp, text);
  await fs.rename(temp, path);
  return "written";
}
