import type { ReactNode } from "react";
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

// Rows and columns of short text: a Markdown table, a surface's Table, a chart's values.
// Native has no table layout. Cells share the width and scroll sideways once they reach their minimum.
export function Table({ columns, rows }: TableProps) {
  const theme = useTheme();
  const lines = [columns.map((column) => column.header), ...rows];
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View style={{ minWidth: "100%" }}>
        {lines.map((line, at) => (
          <View
            key={at}
            style={{
              flexDirection: "row",
              borderBottomWidth: 1,
              borderBottomColor: theme.color.border.subtle,
            }}
          >
            {columns.map((column, index) => (
              <View
                key={index}
                style={{
                  flex: 1,
                  minWidth: 96,
                  paddingVertical: 8,
                  paddingHorizontal: 10,
                }}
              >
                <Text
                  variant="detail"
                  weight={at === 0 ? "medium" : "regular"}
                  tone={at === 0 ? "secondary" : "primary"}
                  align={column.align}
                  selectable
                >
                  {line[index]}
                </Text>
              </View>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}
