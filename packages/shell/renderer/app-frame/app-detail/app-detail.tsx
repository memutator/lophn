// app-detail: 앱 workspace의 App details 탭 본문이다. 머리 줄에 앱 표식·이름과 실행 허용 토글이 있고, 그 아래 탭 줄 하나가
// General(이름, icon, 폴더, 기계, 보관)·Version·Access·Activity로 나눈다. 이전 release로 돌아가기, 바깥 자원 거두기,
// 앱 data rewind를 여기서 한다. 사람은 release를 고르거나 쓰기 시작하지 않는다. 결정은 확인 창 없이 이 탭에서 바로 한다.
import { Tab, TabList, TabPanel, Tabs } from "@lophn/ui/navigation";
import { t } from "@lophn/i18n";

import { AccessTab } from "./access/access-tab.tsx";
import { ActivityTab } from "./activity/activity-tab.tsx";
import { AppHead } from "./app-head.tsx";
import { GeneralTab } from "./general-tab.tsx";
import { ReadOnlyProvider } from "./read-only.ts";
import type { AppDetailSource } from "./source.ts";
import { VersionsTab } from "./versions/versions-tab.tsx";
import styles from "./app-detail.module.css";

interface AppDetailProps {
  app: string;
  /** 사람이 지은 앱 이름. */
  name: string;
  source: AppDetailSource;
  /** 호출 기록의 agent session을 연다. 없으면 session 이름만 보인다. */
  onOpenSession?: (session: string) => void;
  /** 이름을 바꿨다. 창의 crumb과 탭 제목이 새 이름을 쓴다. */
  onRenamed?: (name: string) => void;
  /** 보관했다. 들어와 있는 앱 workspace를 떠난다. */
  onArchived?: () => void;
  now?: () => Date;
}

const systemNow = () => new Date();

export function AppDetail({
  app,
  name,
  source,
  onOpenSession,
  onRenamed,
  onArchived,
  now = systemNow,
}: AppDetailProps) {
  const readOnly = source.readOnly === true;
  return (
    <ReadOnlyProvider value={readOnly}>
      <div className={styles.root} data-app-detail={app}>
        <AppHead app={app} name={name} source={source} now={now} />
        {/* 톱니로 여는 탭이라 고치는 것(General)이 먼저 열린다. 실행 상태는 머리 줄이 어느 탭에서나 보인다. */}
        <Tabs defaultValue="general">
          <TabList>
            <Tab value="general">{t("app-detail.label.tab-general")}</Tab>
            <Tab value="version">{t("app-detail.label.tab-version")}</Tab>
            <Tab value="access">{t("app-detail.label.tab-access")}</Tab>
            <Tab value="activity">{t("app-detail.label.tab-activity")}</Tab>
          </TabList>
          <TabPanel value="general">
            <GeneralTab
              app={app}
              name={name}
              source={source}
              now={now}
              onRenamed={onRenamed}
              onArchived={onArchived}
            />
          </TabPanel>
          <TabPanel value="version">
            <VersionsTab app={app} source={source} now={now} />
          </TabPanel>
          <TabPanel value="access">
            <AccessTab app={app} source={source} now={now} />
          </TabPanel>
          <TabPanel value="activity">
            <ActivityTab
              app={app}
              name={name}
              source={source}
              now={now}
              onOpenSession={onOpenSession}
            />
          </TabPanel>
        </Tabs>
      </div>
    </ReadOnlyProvider>
  );
}
