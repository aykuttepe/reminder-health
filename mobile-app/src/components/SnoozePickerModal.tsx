import React from 'react';
import { Modal, View, Text, TouchableOpacity, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Translations } from '../i18n/translations';
import { COLORS, MIN_TOUCH, RADII, SPACING, TYPE } from '../theme';

/** Durations offered by the in-app "Ertele" button (owner request 2026-12-15). */
export const DOSE_SNOOZE_CHOICES = [10, 15, 20, 25, 30] as const;

interface SnoozePickerModalProps {
  visible: boolean;
  /** Default snooze from settings; highlighted when it is one of the choices. */
  defaultMinutes: number;
  t: Translations;
  onSelect: (minutes: number) => void;
  onClose: () => void;
}

/** One tap picks a duration and snoozes; no separate confirm step. */
export const SnoozePickerModal: React.FC<SnoozePickerModalProps> = ({ visible, defaultMinutes, t, onSelect, onClose }) => (
  <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
    <Pressable style={styles.backdrop} onPress={onClose}>
      <Pressable style={styles.card} onPress={() => {}}>
        <View style={styles.header}>
          <Ionicons name="alarm-outline" size={20} color={COLORS.accent} />
          <Text style={styles.title}>{t.snoozePickerTitle}</Text>
        </View>

        <View style={styles.options}>
          {DOSE_SNOOZE_CHOICES.map((minutes) => {
            const isDefault = minutes === defaultMinutes;
            const label = t.snoozeOption.replace('{min}', String(minutes));
            return (
              <TouchableOpacity
                key={minutes}
                style={[styles.option, isDefault && styles.optionDefault]}
                onPress={() => onSelect(minutes)}
                accessibilityRole="button"
                accessibilityLabel={`${t.snooze}, ${label}`}
                activeOpacity={0.8}
              >
                <Text style={[styles.optionText, isDefault && styles.optionTextDefault]} numberOfLines={1}>{label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <TouchableOpacity style={styles.cancelBtn} onPress={onClose} accessibilityRole="button" activeOpacity={0.8}>
          <Text style={styles.cancelText}>{t.cancel}</Text>
        </TouchableOpacity>
      </Pressable>
    </Pressable>
  </Modal>
);

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: COLORS.overlay, justifyContent: 'center', alignItems: 'center', padding: SPACING.xxl },
  card: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.xl,
    gap: SPACING.lg,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm },
  title: { color: COLORS.text, fontSize: TYPE.heading, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
  options: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: SPACING.sm },
  option: {
    minWidth: 88,
    flexGrow: 1,
    minHeight: MIN_TOUCH,
    paddingHorizontal: SPACING.md,
    borderRadius: RADII.button,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionDefault: { backgroundColor: COLORS.accentSoft, borderColor: COLORS.accent },
  optionText: { color: COLORS.text, fontSize: TYPE.body, fontWeight: '600' },
  optionTextDefault: { color: COLORS.accent, fontWeight: '700' },
  cancelBtn: { minHeight: MIN_TOUCH, alignItems: 'center', justifyContent: 'center' },
  cancelText: { color: COLORS.textSecondary, fontSize: TYPE.bodySmall, fontWeight: '600' },
});
