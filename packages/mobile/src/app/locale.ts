import { getLocale, LOPHN_LOCALE, parseLocale, setLocale, type SupportedLocale } from "@lophn/i18n";
import { reloadAppAsync } from "expo";
import { getLocales } from "expo-localization";
import { useEffect } from "react";
import { AppState, Platform } from "react-native";

function preferredLocale(): SupportedLocale {
  for (const locale of getLocales()) {
    const language = locale.languageCode;
    if (language === "zh") {
      if (locale.languageScriptCode === "Hant") return "zh-TW";
      if (locale.languageScriptCode === "Hans") return "zh-CN";
      const region = locale.languageRegionCode;
      return region === "TW" || region === "HK" || region === "MO" ? "zh-TW" : "zh-CN";
    }
    if (language === "pt") return "pt-BR";
    const supported = parseLocale(language);
    if (supported !== null) return supported;
  }
  return LOPHN_LOCALE;
}

// Headless widget refresh and the first screen both use the catalog before App mounts.
setLocale(preferredLocale());

export function usePhoneLocale() {
  useEffect(() => {
    if (Platform.OS !== "android") return;

    // Reload only when the catalog changes so mounted screens and module-level labels agree.
    const check = () => {
      if (preferredLocale() !== getLocale()) {
        void reloadAppAsync("Display language changed").catch((error) => {
          console.warn("Could not reload after a display language change", error);
        });
      }
    };
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    check();
    return () => subscription.remove();
  }, []);
}
