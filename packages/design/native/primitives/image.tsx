import { type DimensionValue, Image as NativeImage, View } from "react-native";
import { useTheme } from "../theme.tsx";
import { Text } from "./text.tsx";

export type ImageFit = "contain" | "cover" | "fill" | "none" | "scale-down";
export type ImageVariant =
  | "icon"
  | "avatar"
  | "smallFeature"
  | "mediumFeature"
  | "largeFeature"
  | "header";

export interface ImageProps {
  /** A `data:` URI or an address a part of the app gave (useAppFile). Null when it is not known yet or there is none: the description is shown instead. */
  uri: string | null;
  /** What the picture shows: the screen reader's name, and the text shown while there is no picture. */
  description?: string;
  fit?: ImageFit;
  variant?: ImageVariant;
}

// React Native has no "none": "center" is the closest (it never enlarges, and shrinks a picture that is too large, like scale-down).
const RESIZE = {
  contain: "contain",
  cover: "cover",
  fill: "stretch",
  none: "center",
  "scale-down": "center",
} as const;

// The icon and the avatar have a size of their own; a feature takes part of the width, a header the whole of it.
const BOX: Record<
  ImageVariant,
  {
    width: DimensionValue;
    aspectRatio?: number;
    height?: number;
    round?: boolean;
  }
> = {
  icon: { width: 24, height: 24 },
  avatar: { width: 40, height: 40, round: true },
  smallFeature: { width: "33%", aspectRatio: 1 },
  mediumFeature: { width: "66%", aspectRatio: 4 / 3 },
  largeFeature: { width: "100%", aspectRatio: 4 / 3 },
  header: { width: "100%", aspectRatio: 2 },
};

// One picture at a size named by its role. Without a picture it keeps the same box and says what it would show.
export function Image({
  uri,
  description,
  fit = "contain",
  variant = "mediumFeature",
}: ImageProps) {
  const theme = useTheme();
  const { round, ...size } = BOX[variant];
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={description}
      style={[
        size,
        {
          overflow: "hidden",
          borderRadius: round ? 999 : variant === "icon" ? 4 : 8,
          backgroundColor: theme.color.surface.subtle,
          alignItems: "center",
          justifyContent: "center",
        },
      ]}
    >
      {uri === null ? (
        description !== undefined && (
          <Text
            variant="small"
            tone="muted"
            align="center"
            style={{ padding: 8 }}
          >
            {description}
          </Text>
        )
      ) : (
        <NativeImage
          source={{ uri }}
          resizeMode={RESIZE[fit]}
          style={{ width: "100%", height: "100%" }}
        />
      )}
    </View>
  );
}
