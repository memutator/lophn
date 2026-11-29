# @lophn/ui-native 0.5.0

Previous: 0.4.0
Breaking: no. Move together with `@lophn/app-ui-native` 1.12.3 if the app uses it.

Adds `Table`, `BarChart`, `LineChart`, `Slider`, `DateTimeInput` and `Image` to `@lophn/ui-native` (each with its `<Name>Props` type), so a phone screen can show rows and columns, bar and line charts, pick a number or a date and time, and draw a picture. The package now depends on `d3-scale` 4.0.2 (the chart scales); the install brings it, so an app adds nothing.

- `Table`: rows and columns of short text. Cells share the width and the table scrolls sideways at a minimum cell width.
- `BarChart` / `LineChart`: bars (side by side or stacked) and lines from the same props as the desktop `@lophn/ui/data` charts; both have a Show table switch with the same values as text.
- `Slider`: pick a number in a range by dragging a handle.
- `DateTimeInput`: a date (`"YYYY-MM-DD"`), a time (`"HH:mm"`) or both (`"YYYY-MM-DDTHH:mm"`) in a sheet. Pass the current time as `now`; the kit does not read the clock.
- `Input` gains `multiline` for a note (a taller box that grows with the text).
- `Image`: one picture from a `data:` URI or an address `useAppFile` gave, at a size named by its role; with `uri={null}` it shows the description in the same box.

```tsx
import {
  BarChart,
  DateTimeInput,
  Image,
  LineChart,
  Slider,
  Table,
} from "@lophn/ui-native";

<Table
  columns={[{ header: "Item" }, { header: "Count", align: "right" }]}
  rows={[["Open", "12"], ["Done", "30"]]}
/>;
<BarChart
  categories={["Mon", "Tue"]}
  series={[{ key: "a", label: "Orders", values: [3, 5] }]}
  xLabel="Day"
/>;
<LineChart
  x={[new Date("2026-11-01"), new Date("2026-11-02")]}
  series={[{ key: "a", label: "Orders", values: [3, null] }]}
  xLabel="Day"
/>;
<Slider value={volume} min={0} max={10} step={1} onValueChange={setVolume} />;
<DateTimeInput value={when} mode="datetime" now={new Date()} onValueChange={setWhen} />;
<Image uri={dataUri} description="Receipt" variant="largeFeature" />;
```

```json
// package.json, before
"@lophn/ui-native": "file:.lophn/sdk/ui-native/0.4.0",
// package.json, after
"@lophn/ui-native": "file:.lophn/sdk/ui-native/0.5.0",
```

Change the same version in `lophn.ts` (`sdk_dependencies`). Nothing is required of an existing app; a screen built with 0.5.0 requires a lophn phone app carrying `@lophn/ui-native` 0.5.0 or newer.

## Instruction diff

`@lophn/ui-native`'s `guide.md` now lists `Image`, `Slider`, `DateTimeInput` and a new `data` group (`Table`, `BarChart`, `LineChart`), says `Input` takes `multiline`, names `d3-scale` in the dependency table, says `Image` draws `data:` URIs and addresses from `useAppFile`, and pins `0.5.0`. Before drawing a table, chart, slider, date input or picture yourself, use these.

```diff
# @lophn/ui-native guide.md
@@ -36,2 +36,3 @@ import { Screen, Row, Text, Button } from "@lophn/ui-native";
 - `Button`: A labelled action: primary, secondary, ghost or danger, in sm, md or lg.
+- `Image`: One picture at a size named by its role (icon, avatar, feature, header); with no picture it shows its description in the same box.
 
@@ -63,3 +64,3 @@ import { Screen, Row, Text, Button } from "@lophn/ui-native";
 - `Field`: A label over one control, with a hint under it.
-- `Input`: A one-line text box; soft for search.
+- `Input`: A text box, one line by default (`multiline` for a note); soft for search.
 - `Switch`: Turns one setting on or off right away.
@@ -73,2 +74,9 @@ import { Screen, Row, Text, Button } from "@lophn/ui-native";
 - `MachineSelector`: Picks a computer (or all machines) to scope a view: a sheet trigger by default, or horizontal pills.
+- `Slider`: Picks a number in a range by dragging a handle; the value is written beside it.
+- `DateTimeInput`: Takes a date, a time or both ("YYYY-MM-DD", "HH:mm", "YYYY-MM-DDTHH:mm") from a month and a list of times in a sheet; the app passes `now`.
+
+### data
+- `Table`: Rows and columns of short text to compare several things; a Markdown table is drawn by it too. Not for a long text (Markdown).
+- `BarChart`: Compares values across categories as bars side by side or stacked; for change over time use LineChart. Has a Show table switch.
+- `LineChart`: Shows how values change over time as lines; for comparing categories use BarChart. Has a Show table switch.
 
@@ -137,2 +145,3 @@ release 준비가 거절한다.
 | `@lophn/i18n`                     | 1.0.0 (이 package가 의존으로 가져온다) |
+| `d3-scale`                        | 4.0.2 (이 package가 의존으로 가져온다) |
 
@@ -147,3 +156,3 @@ build가 쓴다. 폰 화면이 있는 앱의 `devDependencies`에 같이 둔다.
 "devDependencies": {
-  "@lophn/ui-native": "file:.lophn/sdk/ui-native/0.4.0",
+  "@lophn/ui-native": "file:.lophn/sdk/ui-native/0.5.0",
   "@types/react": "19.3.0",
@@ -160,3 +169,3 @@ build가 쓴다. 폰 화면이 있는 앱의 `devDependencies`에 같이 둔다.
 
-앱 `lophn.ts`의 `sdk_dependencies`에도 같은 판을 적는다: `{ name: "@lophn/ui-native", version: "0.4.0" }`.
+앱 `lophn.ts`의 `sdk_dependencies`에도 같은 판을 적는다: `{ name: "@lophn/ui-native", version: "0.5.0" }`.
 두 곳의 판은 같아야 한다. operation을 부르는 `@lophn/app-ui-native`도 같은 방식으로 둔다(그 guide).
@@ -188,4 +197,4 @@ build가 쓴다. 폰 화면이 있는 앱의 `devDependencies`에 같이 둔다.
   operation 호출과 event)로만 받는다.
-- **이미지는 kit의 icon(`Icon`에 `lucide-react-native`의 icon)과 `data:` URI뿐이다.** 원격 URL의 `Image`는
-  뜨지 않는다.
+- **이미지는 kit의 icon(`Icon`에 `lucide-react-native`의 icon)과 `data:` URI, `useAppFile`이 준 주소뿐이다.**
+  kit의 `Image`가 `data:` URI와 `useAppFile`이 준 주소를 그린다. 원격 URL의 `Image`는 뜨지 않는다.
 
```
