import type { ArtifactWorkspace } from "../../../protocol/projects/artifact.ts";
import type { ObjectDeclarations } from "../../object-graph/declare.ts";

// artifact에는 바뀌지 않는 id가 없고 신원이 `{project | app, name}`이다. object id는 `<그릇 id>/<name>`이고 그릇 id의 접두사가
// 그릇 종류를 가른다. 이름 바꾸기가 없어 따로 id를 주지 않는다.
export function artifactObjectId(
  workspace: ArtifactWorkspace,
  name: string,
): string {
  return `${workspace.id}/${name}`;
}

export function artifactOfObjectId(
  id: string,
): { workspace: ArtifactWorkspace; name: string } | null {
  const slash = id.indexOf("/");
  const container = id.slice(0, slash);
  const name = id.slice(slash + 1);
  if (slash < 1 || name === "") return null;
  if (container.startsWith("prj_")) {
    return { workspace: { kind: "project", id: container }, name };
  }
  if (container.startsWith("app_")) {
    return { workspace: { kind: "app", id: container }, name };
  }
  return null;
}

// artifact는 폴더라 `erase`가 없다: route(`artifacts/delete`)가 폴더를 지운 뒤 `objects.remove`로 그래프를 지난다.
// 있는지는 route가 지우기 앞에 이미 보므로 `label`은 폴더를 읽지 않고 id 꼴만 본다.
export const ARTIFACT_OBJECTS: ObjectDeclarations = {
  kinds: [
    {
      kind: "artifact",
      lives: "file",
      lifecycle: ["delete"],
      viaObjectsRemove: true,
      label: (_q, id) => artifactOfObjectId(id)?.name ?? null,
    },
  ],
};
