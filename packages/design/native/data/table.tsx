import { type ReactNode, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import { Text } from "../primitives/text.tsx";
import { useTheme } from "../theme.tsx";

export interface TableProps {
  /** The head line: one cell each. Text in a cell takes the cell's align. */
  columns: readonly {
    header: ReactNode;
    align?: "left" | "center" | "right";
  }[];
  /** Each row has one node per column; inline nodes (bold, code, links) nest inside the cell's text. */
  rows: readonly (readonly ReactNode[])[];
}

// A column is as wide as its widest cell, between these. A wider cell wraps.
const MIN = 96;
const MAX = 240;
// The room the hidden measuring pass gives a cell to lie out on one line.
const MEASURE = 4000;

// Rows and columns of short text: a Markdown table, a surface's Table, a chart's values.
// Native has no table layout, so every cell is laid out once, hidden and at its natural width, and each column takes the
// widest cell of its own: the head line and the rows then share the same widths. Columns fill the box when they are
// narrower, and the table scrolls sideways when they are wider.
export function Table({ columns, rows }: TableProps) {
  const theme = useTheme();
  const lines = [columns.map((column) => column.header), ...rows];
  const [box, setBox] = useState(0);
  const [content, setContent] = useState(0);
  const [widths, setWidths] = useState<readonly number[]>([]);
  const seen = useRef(new Map<string, number>());

  const measured = (at: number, index: number, width: number) => {
    seen.current.set(`${at}:${index}`, width);
    const next = columns.map((_, column) => {
      let widest = 0;
      for (let line = 0; line < lines.length; line += 1) {
        widest = Math.max(widest, seen.current.get(`${line}:${column}`) ?? 0);
      }
      return Math.min(MAX, Math.max(MIN, Math.ceil(widest)));
    });
    setWidths((now) =>
      now.length === next.length && now.every((one, at) => one === next[at])
        ? now
        : next,
    );
  };

  const text = (at: number, index: number, selectable: boolean) => (
    <Text
      variant="detail"
      weight={at === 0 ? "medium" : "regular"}
      tone={at === 0 ? "secondary" : "primary"}
      align={columns[index]?.align}
      selectable={selectable}
    >
      {lines[at]?.[index]}
    </Text>
  );
  const padding = { paddingVertical: 8, paddingHorizontal: 10 };

  return (
    <View onLayout={(event) => setBox(event.nativeEvent.layout.width)}>
      <ScrollView
        horizontal
        // The bar is the cue that more lies to the right.
        showsHorizontalScrollIndicator={content > box + 1}
        persistentScrollbar
        onContentSizeChange={setContent}
      >
        <View style={{ minWidth: "100%" }}>
          {lines.map((_, at) => (
            <View
              key={at}
              style={{
                flexDirection: "row",
                borderBottomWidth: 1,
                borderBottomColor: theme.color.border.subtle,
              }}
            >
              {columns.map((_column, index) => {
                const width = widths[index] ?? MIN;
                return (
                  <View
                    key={index}
                    style={{
                      width,
                      flexGrow: width,
                      flexShrink: 0,
                      ...padding,
                    }}
                  >
                    {text(at, index, true)}
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      </ScrollView>
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: MEASURE,
          alignItems: "flex-start",
          opacity: 0,
        }}
      >
        {lines.map((_, at) =>
          columns.map((_column, index) => (
            <View
              key={`${at}:${index}`}
              style={padding}
              onLayout={(event) =>
                measured(at, index, event.nativeEvent.layout.width)
              }
            >
              {text(at, index, false)}
            </View>
          )),
        )}
      </View>
    </View>
  );
}
