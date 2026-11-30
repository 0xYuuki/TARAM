import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';

export const palette = {
  canvas: '#F7F5EF', surface: '#FFFDF8', ink: '#1F2923', muted: '#555E54',
  line: '#DDDCD1', forest: '#163E32', green: '#18543E', mint: '#E9F0E8',
  lime: '#DCE889', peach: '#F6E5D5', rust: '#914525',
};

export function Icon({ name, size = 20, color = palette.ink }) {
  return <Feather name={name} size={size} color={color} aria-hidden accessibilityElementsHidden importantForAccessibility="no" />;
}

export function Button({ children, icon, onPress, kind = 'primary', disabled = false, style }) {
  const color = kind === 'primary' ? '#FFFFFF' : palette.forest;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={typeof children === 'string' ? children : undefined}
      accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.button, styles[kind], disabled && styles.disabled, pressed && styles.pressed, style]}>
      {icon && <Icon name={icon} size={17} color={color} />}
      <Text style={[styles.buttonText, { color }]}>{children}</Text>
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, disabled = false, selected }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={disabled}
      aria-disabled={disabled}
      style={({ pressed }) => [styles.iconButton, selected && styles.selected, pressed && styles.pressed]}>
      <Icon name={icon} size={20} color={palette.forest} />
    </Pressable>
  );
}

export function Heading({ title, detail }) {
  return (
    <View style={styles.sectionHeading}>
      <Text accessibilityRole="header" style={styles.heading}>{title}</Text>
      {detail && <Text style={styles.body}>{detail}</Text>}
    </View>
  );
}

export const styles = StyleSheet.create({
  button: { minHeight: 48, paddingHorizontal: 16, paddingVertical: 11, borderRadius: 14, gap: 8, flexDirection: 'row', justifyContent: 'center', alignItems: 'center' },
  primary: { backgroundColor: palette.green },
  secondary: { borderWidth: 1, borderColor: palette.line, backgroundColor: palette.surface },
  bright: { backgroundColor: palette.lime },
  disabled: { opacity: 0.52 },
  pressed: { opacity: 0.72 },
  buttonText: { fontSize: 15, fontWeight: '700', textAlign: 'center' },
  iconButton: { width: 46, minHeight: 46, justifyContent: 'center', alignItems: 'center', borderRadius: 14, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.line },
  selected: { backgroundColor: palette.mint, borderColor: '#A6BFAF' },
  sectionHeading: { gap: 5 },
  heading: { color: palette.ink, fontSize: 24, fontWeight: '800', letterSpacing: -0.7 },
  body: { color: palette.muted, fontSize: 15, lineHeight: 22 },
  caption: { color: palette.muted, fontSize: 13, lineHeight: 19 },
  eyebrow: { color: palette.green, fontSize: 12, fontWeight: '800', letterSpacing: 0.9 },
  strong: { color: palette.ink, fontWeight: '700', fontSize: 16 },
  card: { backgroundColor: palette.surface, borderColor: palette.line, borderWidth: 1, borderRadius: 20, padding: 17, gap: 11 },
  list: { backgroundColor: palette.surface, borderColor: palette.line, borderWidth: 1, borderRadius: 18, overflow: 'hidden' },
  listRow: { paddingVertical: 8, paddingHorizontal: 12 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.line },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowText: { flex: 1, gap: 3 },
  status: { color: palette.rust, fontSize: 13, lineHeight: 19 },
});
