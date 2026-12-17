import "./src/app/intl.ts";
import "./src/app/locale.ts";
import { registerRootComponent } from "expo";
import { AppRegistry } from "react-native";
import App from "./App.tsx";
import "./src/apps/carry/background.ts";
import { refreshWidgetsInBackground } from "./src/widgets/store.ts";

AppRegistry.registerHeadlessTask("LophnWidgetRefresh", () => refreshWidgetsInBackground);
registerRootComponent(App);
