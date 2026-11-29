import { t } from "@lophn/i18n";
import { scaleBand, scaleLinear } from "d3-scale";
import { Fragment, type ReactNode, useMemo, useState } from "react";
import { type LayoutChangeEvent, ScrollView, View } from "react-native";
import { Circle, Line, Path, Svg, Text as SvgText } from "react-native-svg";
import { barItems } from "../../components/data/chart/bar-layout.ts";
import {
  axisDate,
  axisNumber,
  type ChartLocale,
  exactNumber,
  tooltipDate,
} from "../../components/data/chart/format.ts";
import {
  axisGutter,
  type Box,
  barPath,
  GEOMETRY,
  largest,
  placeBottomLabels,
  plotBox,
  stackTotals,
  textWidth,
  tickIndexes,
  valueLabelsFit,
  valueScale,
} from "../../components/data/chart/geometry.ts";
import {
  type ColoredSeries,
  colorSeries,
  labelPolicy,
} from "../../components/data/chart/palette.ts";
import { seriesDrawable } from "../../components/data/chart/preflight.ts";
import type { Series, Slot } from "../../components/data/chart/types.ts";
import {
  checkBars,
  checkTimeSeries,
} from "../../components/data/chart/validate.ts";
import { tokens } from "../../tokens.ts";
import { Button } from "../primitives/button.tsx";
import { Text } from "../primitives/text.tsx";
import { type Theme, useTheme } from "../theme.tsx";
import { Table, type TableProps } from "./table.tsx";

// Axis text is drawn inside a box of fixed size and `textWidth` measures it at the caption size, so it does not follow
// the person's text size: a scaled font would run out of the svg.
const FONT = Number.parseFloat(tokens.type.caption.size);

function slotColor(theme: Theme, slot: Slot): string {
  return slot === "other"
    ? tokens.chart.other[theme.scheme]
    : theme.color.chart[slot];
}

// ---- frame: legend, table view, plot ----

function Legend({ items }: { items: readonly ColoredSeries[] }) {
  const theme = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        columnGap: 16,
        rowGap: 4,
      }}
    >
      {items.map((item, at) => (
        <View
          key={at}
          style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
        >
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: 2,
              backgroundColor: slotColor(theme, item.slot),
            }}
          />
          <Text variant="small" tone="secondary">
            {item.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

function Measured({ children }: { children: (width: number) => ReactNode }) {
  const [width, setWidth] = useState(0);
  return (
    <View
      style={{ height: GEOMETRY.height }}
      onLayout={(event: LayoutChangeEvent) =>
        setWidth(event.nativeEvent.layout.width)
      }
    >
      {width > 0 && children(width)}
    </View>
  );
}

// The phone has no hover tooltip, so the same values are always one press away as a table.
function Frame({
  unreadable,
  empty,
  legend,
  table,
  description,
  plot,
}: {
  unreadable: boolean;
  empty: boolean;
  legend: readonly ColoredSeries[];
  table: TableProps | undefined;
  description: string;
  plot: (width: number) => ReactNode;
}) {
  const [view, setView] = useState<"chart" | "table">("chart");
  if (unreadable) {
    return (
      <Text variant="detail" tone="muted">
        {t("common.chart.unreadable")}
      </Text>
    );
  }
  if (empty) {
    return (
      <Text variant="detail" tone="muted">
        {t("mobile.kit.label.chart-empty")}
      </Text>
    );
  }
  const showTable = view === "table" && table !== undefined;
  return (
    <View style={{ gap: 8 }}>
      {table !== undefined && (
        <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
          <Button
            size="sm"
            variant="ghost"
            onPress={() => setView(showTable ? "chart" : "table")}
          >
            {showTable
              ? t("common.button.show-chart")
              : t("common.button.show-table")}
          </Button>
        </View>
      )}
      {showTable ? (
        <ScrollView nestedScrollEnabled style={{ maxHeight: GEOMETRY.height }}>
          <Table columns={table.columns} rows={table.rows} />
        </ScrollView>
      ) : (
        <>
          <View
            accessible
            accessibilityRole="image"
            accessibilityLabel={description}
          >
            <Measured>{plot}</Measured>
          </View>
          {labelPolicy(legend.length).legend && <Legend items={legend} />}
        </>
      )}
    </View>
  );
}

function dataTable(
  firstHeader: string,
  labels: readonly string[],
  colored: readonly ColoredSeries[],
  format: ChartLocale,
): TableProps {
  return {
    columns: [
      { header: firstHeader },
      ...colored.map((item) => ({
        header: item.label,
        align: "right" as const,
      })),
    ],
    rows: labels.map((label, index) => [
      label,
      ...colored.map((item) => {
        const value = item.values[index];
        return value === null || value === undefined
          ? ""
          : exactNumber(value, format);
      }),
    ]),
  };
}

// ---- axis ----

function ValueGrid({
  ticks,
  box,
  zero,
}: {
  ticks: readonly { at: number; label: string }[];
  box: Box;
  zero: number;
}) {
  const theme = useTheme();
  const labeled = valueLabelsFit(
    ticks.map((tick) => tick.label),
    box.left,
  );
  return (
    <>
      {ticks.map((tick) => (
        <Fragment key={tick.at}>
          <Line
            x1={box.left}
            x2={box.right}
            y1={tick.at}
            y2={tick.at}
            stroke={
              tick.at === zero
                ? theme.color.border.base
                : theme.color.border.subtle
            }
            strokeWidth={1}
          />
          {labeled && (
            <SvgText
              x={box.left - GEOMETRY.pad}
              y={tick.at + FONT * 0.35}
              textAnchor="end"
              fontSize={FONT}
              fontFamily={theme.font.sans}
              fill={theme.color.text.muted}
            >
              {tick.label}
            </SvgText>
          )}
        </Fragment>
      ))}
    </>
  );
}

function BottomLabels({
  ticks,
  box,
  width,
}: {
  ticks: readonly { at: number; label: string }[];
  box: Box;
  width: number;
}) {
  const theme = useTheme();
  return (
    <>
      {placeBottomLabels(ticks, width).map((tick) => (
        <SvgText
          key={tick.at}
          x={tick.x}
          y={box.bottom + GEOMETRY.pad + GEOMETRY.caption / 2 + FONT * 0.35}
          textAnchor={tick.anchor}
          fontSize={FONT}
          fontFamily={theme.font.sans}
          fill={theme.color.text.muted}
        >
          {tick.label}
        </SvgText>
      ))}
    </>
  );
}

// ---- bar ----

function BarPlot({
  width,
  categories,
  series,
  stacked,
  format,
}: {
  width: number;
  categories: readonly string[];
  series: readonly ColoredSeries[];
  stacked: boolean;
  format: ChartLocale;
}) {
  const theme = useTheme();
  const values = stacked
    ? categories.flatMap((_, index) =>
        stackTotals(series.map((item) => item.values[index] ?? null)),
      )
    : series.flatMap((item) =>
        item.values.filter((value): value is number => value !== null),
      );
  const probe = valueScale(values, plotBox(width, 0, 0));
  const left = axisGutter(
    probe.ticks(4).map((tick) => axisNumber(tick, format)),
    width,
  );
  const box = plotBox(width, left, GEOMETRY.pad);
  const y = valueScale(values, box);
  const bands = scaleBand<number>()
    .domain(categories.map((_, index) => index))
    .range([box.left, box.right])
    .paddingInner(0.2)
    .paddingOuter(0.1);
  const band = (index: number) => ({
    start: bands(index) ?? box.left,
    width: bands.bandwidth(),
  });
  const items = barItems(categories.length, series, stacked, band, y);
  const ticks = tickIndexes(
    categories.length,
    box.right - box.left,
    largest(categories.map(textWidth)),
  ).map((index) => ({
    at: band(index).start + band(index).width / 2,
    label: categories[index] ?? "",
  }));
  return (
    <Svg width={width} height={GEOMETRY.height}>
      <ValueGrid
        ticks={y.ticks(4).map((tick) => ({
          at: y(tick),
          label: axisNumber(tick, format),
        }))}
        box={box}
        zero={y(0)}
      />
      <BottomLabels ticks={ticks} box={box} width={width} />
      {items.map((item) => (
        <Path
          key={`${item.category}-${item.series}`}
          d={barPath(
            item.x,
            item.width,
            item.base,
            item.end,
            item.rounded ? GEOMETRY.barRadius : 0,
          )}
          fill={slotColor(theme, item.slot)}
        />
      ))}
    </Svg>
  );
}

export interface BarChartProps {
  /** Category names. They do not repeat. */
  categories: readonly string[];
  series: readonly Series[];
  /** Every entity that may appear, in a stable order: the same domain after a filter keeps the colors. */
  domain?: readonly string[];
  /** Stacks the series in one bar: positive up, negative down. */
  stacked?: boolean;
  /** The head of the first column of the table view. */
  xLabel: string;
  locale?: string;
  timeZone?: string;
}

// Compare values across categories, as bars side by side or stacked; the table view shows the same values as text.
export function BarChart({
  categories,
  series,
  domain,
  stacked = false,
  xLabel,
  locale = "en",
  timeZone,
}: BarChartProps) {
  const format: ChartLocale = { locale, timeZone };
  const check = useMemo(
    () => checkBars({ categories, series, domain }),
    [categories, series, domain],
  );
  const colored = useMemo(
    () =>
      check.ok
        ? colorSeries(
            check.value.series,
            check.value.domain,
            t("common.label.other"),
          )
        : [],
    [check],
  );
  const ready = check.ok && seriesDrawable(colored, stacked);
  return (
    <Frame
      unreadable={!check.ok || !ready}
      empty={categories.length === 0 || series.length === 0}
      legend={colored}
      table={
        check.ok && ready
          ? dataTable(xLabel, check.value.categories, colored, format)
          : undefined
      }
      description={`${xLabel}: ${colored.map((item) => item.label).join(", ")}`}
      plot={(width) =>
        check.ok &&
        ready && (
          <BarPlot
            width={width}
            categories={check.value.categories}
            series={colored}
            stacked={stacked}
            format={format}
          />
        )
      }
    />
  );
}

// ---- line ----

// A value with no neighbour on either side makes no line, so it is drawn as a point.
function isolated(values: readonly (number | null)[], index: number) {
  return (
    values[index] !== null &&
    (values[index - 1] ?? null) === null &&
    (values[index + 1] ?? null) === null
  );
}

// `M…L…` that lifts the pen at a null.
function linePath(
  values: readonly (number | null)[],
  xs: readonly number[],
  y: (value: number) => number,
): string {
  let path = "";
  let down = false;
  values.forEach((value, index) => {
    if (value === null) {
      down = false;
      return;
    }
    path += `${down ? "L" : "M"}${xs[index]},${y(value)}`;
    down = true;
  });
  return path;
}

function LinePlot({
  width,
  x,
  series,
  format,
}: {
  width: number;
  x: readonly Date[];
  series: readonly ColoredSeries[];
  format: ChartLocale;
}) {
  const theme = useTheme();
  const values = series.flatMap((item) =>
    item.values.filter((value): value is number => value !== null),
  );
  const probe = valueScale(values, plotBox(width, 0, 0));
  const left = axisGutter(
    probe.ticks(4).map((tick) => axisNumber(tick, format)),
    width,
  );
  const box = plotBox(width, left, GEOMETRY.point + GEOMETRY.ring);
  const y = valueScale(values, box);
  const first = x[0]?.getTime() ?? 0;
  const time = scaleLinear()
    .domain([first, x[x.length - 1]?.getTime() ?? first])
    .range([box.left, box.right]);
  const xs =
    x.length === 1
      ? [(box.left + box.right) / 2]
      : x.map((date) => time(date.getTime()));
  const ticks = tickIndexes(
    x.length,
    box.right - box.left,
    textWidth(axisDate(x[0] ?? new Date(0), format)),
  ).map((index) => ({
    at: xs[index] ?? 0,
    label: axisDate(x[index] ?? new Date(0), format),
  }));
  return (
    <Svg width={width} height={GEOMETRY.height}>
      <ValueGrid
        ticks={y.ticks(4).map((tick) => ({
          at: y(tick),
          label: axisNumber(tick, format),
        }))}
        box={box}
        zero={y(0)}
      />
      <BottomLabels ticks={ticks} box={box} width={width} />
      {series.map((item, index) => {
        const color = slotColor(theme, item.slot);
        return (
          <Fragment key={index}>
            <Path
              d={linePath(item.values, xs, y)}
              fill="none"
              stroke={color}
              strokeWidth={GEOMETRY.line}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {item.values.map(
              (value, at) =>
                value !== null &&
                isolated(item.values, at) && (
                  <Circle
                    key={at}
                    cx={xs[at]}
                    cy={y(value)}
                    r={GEOMETRY.point}
                    fill={color}
                    stroke={theme.color.surface.base}
                    strokeWidth={GEOMETRY.ring}
                  />
                ),
            )}
          </Fragment>
        );
      })}
    </Svg>
  );
}

export interface LineChartProps {
  /** The shared time axis. It only goes forward. */
  x: readonly Date[];
  series: readonly Series[];
  /** Every entity that may appear, in a stable order: the same domain after a filter keeps the colors. */
  domain?: readonly string[];
  /** The head of the first column of the table view. */
  xLabel: string;
  locale?: string;
  timeZone?: string;
}

// Show how values change over time as lines; a gap (null) breaks the line. The table view shows the same values as text.
export function LineChart({
  x,
  series,
  domain,
  xLabel,
  locale = "en",
  timeZone,
}: LineChartProps) {
  const format: ChartLocale = { locale, timeZone };
  const check = useMemo(
    () => checkTimeSeries({ x, series, domain }),
    [x, series, domain],
  );
  const colored = useMemo(
    () =>
      check.ok
        ? colorSeries(
            check.value.series,
            check.value.domain,
            t("common.label.other"),
          )
        : [],
    [check],
  );
  const ready = check.ok && seriesDrawable(colored, false);
  return (
    <Frame
      unreadable={!check.ok || !ready}
      empty={x.length === 0 || series.length === 0}
      legend={colored}
      table={
        check.ok && ready
          ? dataTable(
              xLabel,
              check.value.x.map((date) => tooltipDate(date, format)),
              colored,
              format,
            )
          : undefined
      }
      description={`${xLabel}: ${colored.map((item) => item.label).join(", ")}`}
      plot={(width) =>
        check.ok &&
        ready && (
          <LinePlot
            width={width}
            x={check.value.x}
            series={colored}
            format={format}
          />
        )
      }
    />
  );
}
