import { UiProvider } from "@lophn/ui-native";
import { File, Paths } from "expo-file-system";
import { useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { systemClock } from "../base/mod.ts";
import { AppearanceProvider } from "./src/app/appearance.tsx";
import { usePhoneLocale } from "./src/app/locale.ts";
import { Root } from "./src/app/root.tsx";
import { createPhoneComputers, DataProvider } from "./src/data/mod.ts";
import { createRemoteLog } from "./src/data/remote-log.ts";
import { Gallery } from "./src/gallery/gallery.tsx";
import { PushProvider } from "./src/push/provider.tsx";
import { ShortcutSync } from "./src/shortcuts/sync.ts";
import { useWidgetRefresh } from "./src/widgets/store.ts";

// Dev only: start Metro with EXPO_PUBLIC_LOPHN_GALLERY=1 to open straight into the kit gallery.
const GALLERY = __DEV__ && process.env.EXPO_PUBLIC_LOPHN_GALLERY === "1";

export default function App() {
  usePhoneLocale();
  const [remoteLog] = useState(() => createRemoteLog({
    clock: systemClock,
    now: () => performance.now(),
    file: (name) => new File(Paths.document, name),
    schedule: (run) => {
      const timer = setTimeout(run, 250);
      return () => clearTimeout(timer);
    },
  }));
  const [computers] = useState(() => createPhoneComputers(remoteLog));
  const [gallery, setGallery] = useState(GALLERY);
  useWidgetRefresh(computers);
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AppearanceProvider>
        {(appearance) => (
          <UiProvider
            scheme={appearance.theme === "system" ? undefined : appearance.theme}
            textSize={appearance.textSize}
          >
            <ShortcutSync computers={computers} />
            {gallery ? (
              <Gallery onExit={() => setGallery(false)} />
            ) : (
              <DataProvider computers={computers} remoteLog={remoteLog}>
                <PushProvider computers={computers}>
                  <Root />
                </PushProvider>
              </DataProvider>
            )}
          </UiProvider>
        )}
      </AppearanceProvider>
    </GestureHandlerRootView>
  );
}
