// core가 Expo Push에 보내는 글 하나. `mobile-attention-core`가 만들고 sender가 나른다.
// channelId는 폰이 시작할 때 만드는 channel id와 같은 계약이다.
export type PushMessage = {
  to: string;
  title: string;
  body?: string;
  data: {
    host: string;
    kind: "session" | "app" | "inbox";
    session?: string;
    app?: string;
  };
  channelId: "needs-you" | "finished" | "apps";
  priority: "high" | "default";
  ttl: number;
};

// 사람에게 보이지 않고 폰을 깨워 나르게 하는 글. 제목과 본문이 없어 Android에서 data만 실은 push로 가고, 폰의 background task가 받는다.
// 무엇을 나르는지는 싣지 않는다(`host`와 `kind`뿐).
export type WakeMessage = {
  to: string;
  data: { host: string; kind: "carry" };
  priority: "high";
  ttl: number;
};
