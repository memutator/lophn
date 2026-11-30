// mock 모드의 앱 공간 통로. 운영 패널(app-detail)은 화면 테스트의 가짜 통로이고, 앱
// 화면은 main의 view 대신 창의 <webview> 그릇이 그린다. mock 창에는 앱 page가 없으므로 state의 src는
// about:blank이고, webviewTag가 없는 환경에서는 그릇이 빈 자리(div)를 그린다.

import type {
  AppFrameViewState,
  LophnShellViewsApi,
} from "../../../ipc/app-frame.ts";
import { fakeDetail } from "../../app-frame/app-detail/testdata/fake-source.ts";
import type { AppViewsDeps } from "../../app-frame/app-views.tsx";
import { APP_BUDGET, APP_PLANNER } from "./ids.ts";

/** 앱 상세. 화면이 읽는 route의 답(answers)은 mock event 연결이 받는다. */
export function mockAppDetail(): ReturnType<typeof fakeDetail> {
  return fakeDetail({
    names: { [APP_PLANNER]: "Meal planner", [APP_BUDGET]: "Grocery budget" },
  });
}

/** 가짜 앱 view. 열면 running으로 답하고 state를 민다. 앱 프로세스는 없고 아무 core·파일에도 닿지 않는다. */
export function mockViews(): LophnShellViewsApi {
  let serial = 0;
  return {
    openApp(input) {
      serial += 1;
      const session = `mock-view-${serial}`;
      const state: AppFrameViewState = {
        view_session: session,
        app: input.app,
        release: input.release ?? null,
        mode: input.mode,
        screen: input.screen ?? "home",
        place: input.place,
        src: "about:blank",
        connectionState: "running" as const,
      };
      return Promise.resolve(state);
    },
    // 앱 화면은 <webview> 그릇이 그리므로 bounds·숨기기는 쓰지 않는다.
    setViewBounds: () => Promise.resolve({ generation: 1 }),
    setViewsHidden: () => Promise.resolve({ generation: 1 }),
    closeView: () => Promise.resolve(),
    reopenView: () => Promise.reject(new Error("conflict")),
    subscribeViewState: () => () => {},
  };
}

const MOCK_APP_ICON = `data:image/svg+xml;base64,${btoa(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="#e0742f"/><circle cx="8" cy="8" r="3.5" fill="#fff"/></svg>',
)}`;

/** 프로젝트 탭의 앱 패널 고르기와 view 크롬이 읽는 앱 사실. */
export function mockAppViews(views: LophnShellViewsApi): AppViewsDeps {
  const apps = {
    [APP_BUDGET]: "Grocery budget",
    [APP_PLANNER]: "Meal planner",
  } as const;
  return {
    views,
    app: (app) => {
      const name = (apps as Record<string, string>)[app];
      return Promise.resolve(
        name === undefined
          ? { ok: false, code: "not_found" as const }
          : {
              ok: true as const,
              value: {
                name,
                release: "rel_01h455vb4pex5v6nkc6gd5fd01",
                archived: false,
              },
            },
      );
    },
    enableRun: () => Promise.resolve({ ok: true }),
    // 한 앱만 icon을 선언한 것으로 둔다. 나머지는 기본 모양이다.
    icon: (app) =>
      Promise.resolve(app === APP_PLANNER ? MOCK_APP_ICON : undefined),
    screens: () =>
      Promise.resolve({
        ok: true as const,
        value: Object.entries(apps).map(([app, name]) => ({
          app,
          name,
          release: "rel_01h455vb4pex5v6nkc6gd5fd01",
          hasDesktopScreen: true,
          screens: [
            {
              key: "home",
              label: "Home",
              places: ["tab", "panel", "card"] as const,
            },
            // Settings › Quick launch의 Sidebar panels·Tray 묶음이 비어 보이지 않게 한 앱에 둔다.
            ...(app === APP_PLANNER
              ? [
                  {
                    key: "week",
                    label: "This week",
                    places: ["sidebar"] as const,
                  },
                  {
                    key: "usage",
                    label: "Usage",
                    places: ["tray"] as const,
                  },
                ]
              : []),
          ],
        })),
      }),
  };
}
