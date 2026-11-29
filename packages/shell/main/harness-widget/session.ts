// widget view의 partition도 artifact와 같은 방법으로 봉한다(권한 거절, download 취소, 죽은 proxy와 probe는 `artifact/session.ts`의 것).
// 다른 partition인 까닭: Tailwind URL 하나에 `https` 응답을 하려면 그 partition이 `https`를 받아야 하는데 artifact partition에 걸면
// 모든 artifact의 규칙이 바뀐다. 이 partition은 widget scheme과 `https`만 받고 `https`는 serve.ts가 URL 하나 말고 모두 거절한다.
import {
  type ArtifactSessionHandle,
  sealArtifactSession,
} from "../artifact/session.ts";
import { WIDGET_SCHEME } from "./serve.ts";

export async function sealWidgetSession(
  handle: ArtifactSessionHandle,
  serve: (request: Request) => Promise<Response>,
): Promise<void> {
  await sealArtifactSession(
    {
      ...handle,
      // artifact의 봉하기는 artifact scheme에 serve를 건다. widget partition에는 widget scheme에 건다(`https`는 handle이 함께 건다).
      handleProtocol: (_scheme, handler) =>
        handle.handleProtocol(WIDGET_SCHEME, handler),
    },
    serve,
  );
}
