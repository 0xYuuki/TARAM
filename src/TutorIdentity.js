import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useText } from './languageContext';
import { TUTOR_PROFILES } from './tutorProfiles';
import { Icon, palette, styles } from './ui';

const artwork = {
  bulan: require('../assets/bulan-avatar.png'),
  haliya: require('../assets/haliya-avatar.png'),
};
const size = 56;
const scale = size / 576;

export function TutorAvatar({ id, speaking }) {
  return (
    <View aria-hidden style={screen.frame}>
      <Image testID="tutor-avatar" source={artwork[id]} style={[screen.artwork, speaking && screen.speaking]} />
    </View>
  );
}

export function TutorPicker({ id, onSelect }) {
  const t = useText();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t('chooseTutor')} style={screen.choices}>
      {TUTOR_PROFILES.map(option => (
        <Pressable key={option.id} accessibilityRole="radio" aria-checked={option.id === id} onPress={() => onSelect(option.id)}
          style={({ pressed }) => [screen.choice, option.id === id && styles.selected, pressed && styles.pressed]}>
          {option.id === id && <Icon name="check" size={16} color={palette.green} />}
          <Text style={styles.strong}>{option.name}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const screen = StyleSheet.create({
  frame: { width: size, height: size, borderRadius: 12, overflow: 'hidden', backgroundColor: '#F8E8CE' },
  artwork: { position: 'absolute', width: 1536 * scale, height: 1024 * scale, left: -169 * scale, top: -240 * scale },
  speaking: { left: -793 * scale },
  choices: { flexDirection: 'row', gap: 7 },
  choice: { flex: 1, minHeight: 44, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: palette.line, borderRadius: 12, paddingHorizontal: 8 },
});
