import type { LucideIcon } from "lucide-react-native";
import { createContext, type ReactNode, useContext, useState } from "react";
import { TextInput, type TextInputProps, View } from "react-native";
import { Icon } from "../primitives/icon.tsx";
import { Text } from "../primitives/text.tsx";
import { scaleText, useTheme } from "../theme.tsx";

// What a screen reader (and the agent that drives the phone) calls an input: the label of the Field around it.
const FieldLabel = createContext<string | undefined>(undefined);

/** Reads the enclosing Field label when a control sits inside one. */
export function useFieldLabel(): string | undefined {
  return useContext(FieldLabel);
}

export interface InputProps {
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  /** An icon before the text (a search glass). */
  icon?: LucideIcon;
  /** No edge on a muted fill: a search box in a top bar or a sheet. */
  soft?: boolean;
  /** 40 tall instead of 48: a search box. */
  compact?: boolean;
  /** Draws the focused edge without the keyboard (a picture of a focused field). */
  focus?: boolean;
  autoFocus?: boolean;
  secure?: boolean;
  /** Several lines: a note, a message. Three lines tall at least, and it grows. */
  multiline?: boolean;
  keyboardType?: TextInputProps["keyboardType"];
  onSubmit?: () => void;
}

export function Input({
  value,
  onChangeText,
  placeholder,
  icon,
  soft,
  compact,
  focus,
  autoFocus,
  secure,
  multiline,
  keyboardType,
  onSubmit,
}: InputProps) {
  const theme = useTheme();
  const fieldLabel = useContext(FieldLabel);
  const [focused, setFocused] = useState(false);
  const edge = soft
    ? "transparent"
    : focus || focused
      ? theme.color.focus
      : theme.color.border.base;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: multiline ? "flex-start" : "center",
        gap: 8,
        minHeight: multiline ? 98 : compact ? 42 : 50,
        paddingHorizontal: 14,
        paddingVertical: multiline ? 12 : 0,
        borderWidth: 1,
        borderColor: edge,
        borderRadius: 12,
        backgroundColor: soft
          ? theme.color.surface.muted
          : theme.color.surface.base,
      }}
    >
      {icon && <Icon icon={icon} size={18} tone="muted" />}
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        accessibilityLabel={fieldLabel ?? placeholder}
        placeholderTextColor={theme.color.text.muted}
        autoFocus={autoFocus}
        secureTextEntry={secure}
        multiline={multiline}
        textAlignVertical={multiline ? "top" : undefined}
        keyboardType={keyboardType}
        onSubmitEditing={onSubmit}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        cursorColor={theme.color.text.primary}
        selectionColor={theme.color.ink.soft}
        style={{
          flex: 1,
          minWidth: 0,
          paddingVertical: 0,
          fontFamily: theme.font.sans,
          ...scaleText(theme, { fontSize: 16, lineHeight: 24 }),
          color: theme.color.text.primary,
        }}
      />
    </View>
  );
}

export interface FieldProps {
  label: string;
  /** A quiet line under the control. */
  hint?: string;
  children: ReactNode;
}

// A label over one control.
export function Field({ label, hint, children }: FieldProps) {
  return (
    <View style={{ gap: 6 }}>
      <Text variant="detail" weight="medium">
        {label}
      </Text>
      <FieldLabel.Provider value={label}>{children}</FieldLabel.Provider>
      {hint !== undefined && (
        <Text variant="note" tone="muted">
          {hint}
        </Text>
      )}
    </View>
  );
}
