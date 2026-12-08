import {Keyboard} from 'react-native';
import {setNotificationIdMap} from './src/notifications';
import {newId, migrateDoseIds, switchAccount, finishSwitch, assertAccount, accountKey, boundAccountId, type Session, type Snapshot} from './src/account';
import {login, recover, registerAccount, updateUserEmail, getStoredSyncCode, getSession, logout, authRequest, localStore} from './src/authClient';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
  Alert,
  Switch,
  Platform,
  LogBox,
  Vibration,
  AppState,
  Share,
  Linking,
  useWindowDimensions,
} from 'react-native';
import { useResponsive } from './src/useResponsive';

import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import {
  initNotifications,
  requestNotificationPermissions,
  isNotificationPermissionGranted,
  syncMedicationNotifications,
  scheduleTestNotification,
  playTestSound,
  updateNotificationHandler,
  SOUND_PROFILE_OPTIONS,
  SOUND_CHANNELS,
  openChannelNotificationSettings,
  openBatteryOptimizationSettings,
  openExactAlarmSettings,
  cancelDoseRepeatNotifications,
  dismissDoseNotifications,
  cancelAllRepeatNotifications,
  registerDoseStatusChecker,
  snoozeNotification,
  snoozeSlotKey,
  getScheduledSnoozes,
  clockText,
  buildNotificationContent,
  addNotificationResponseListener,
  createNotificationResponseGate,
  takeLaunchNotificationResponse,
  type NotificationActionResponse,
  URGENT_REPEAT_CHANNEL_ID,
  NOTIFICATION_CATEGORY_MED_ACTIONS,
  ACTION_TAKEN,
  ACTION_SNOOZE,
  ACTION_SKIP,
  ACTION_APPT_SNOOZE_1H,
  ACTION_APPT_SNOOZE_3H,
  ACTION_APPT_DONE,
  syncDoctorAppointmentNotifications,
  snoozeDoctorAppointmentNotification,
  cancelDoctorAppointmentNotifications,
  NotificationSoundType,
} from './src/notifications';
import { CameraScannerModal } from './src/components/CameraScannerModal';
import { CalendarModal, formatLocalizedDate, formatTurkishDate } from './src/components/CalendarModal';
import { AppointmentEditorModal } from './src/components/AppointmentEditorModal';
import { StockThresholdSlider } from './src/components/StockThresholdSlider';
import { appointmentDayBadge } from './src/components/today/AppointmentSummary';
import { BrandMark } from './src/components/BrandMark';
import { showNotice } from './src/notice';
import { useKeyboardAwareScroll } from './src/useKeyboardAwareScroll';
import { TodayView } from './src/components/TodayView';
import { MedicationList } from './src/components/MedicationList';
import { HistoryView } from './src/components/HistoryView';
import { changeDoseRecord, undoDoseRecord } from './src/doseUndo';
import { CatalogMedicine } from './src/data/medCatalog';
import { checkForAppUpdates, UpdateCheckResult, CURRENT_APP_VERSION } from './src/updateChecker';
import {
  DEFAULT_SYNC_SERVER_URL,
  restoreServerUrl,
  checkServerHealth,
  syncWithServer,
  smartMergeDoses,
  type SyncDose,
} from './src/syncManager';
import { logger, type LogEntry, type LogLevel } from './src/logger';
import { IS_STORE_BUILD, NEEDS_APP_LAUNCH_SETUP, canScheduleExactAlarms, openAutoStartSettings } from './src/distribution';
import {
  BACKUP_MIME_TYPE,
  MAX_BACKUP_CHARS,
  buildBackupFile,
  backupFileName,
  isBackupForeignToAccount,
  parseAppointmentList,
  pickLegacyDoctorSettings,
  parseBackup,
  prepareRestoredDoses,
  settingsForRestore,
  summarizeBackup,
  type ParseBackupResult,
  type RestorableBackup,
} from './src/backup';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { ErrorBoundary } from './src/components/ErrorBoundary';

LogBox.ignoreLogs([
  'Cannot connect to Expo CLI',
  'SafeAreaView has been deprecated',
]);

export type Tab = 'Bugün' | 'İlaçlarım' | 'Geçmiş' | 'Ayarlar';
export type SettingsSubPage =
  | 'main'
  | 'profile'
  | 'language'
  | 'notifications'
  | 'reliability'
  | 'stock'
  | 'experience'
  | 'sync'
  | 'reset'
  | 'diagnostics';
import { getTranslations, STORAGE_KEY_LANGUAGE, type Language } from './src/i18n/translations';
import {
  localDateKey, dateFromKey, normalizeDoseDay, slotStatus, updateDoseSlot,
  calculateEndDate, getDurationInfo, adjustTimeMinutes, parseDoseAmount,
  formatStock, getCycleInfo, getCalendarDayDiff, buildHistorySlots, summarizeDay, dayAdherence, firstTrackedDay,
  type MealCondition, type MedicineForm, type FrequencyType, type Dose, type ScheduledSlot, type AppointmentItem,
} from './src/medicationPlan';
import { COLORS, MIN_TOUCH, RADII, SPACING, TYPE } from './src/theme';
export * from './src/medicationPlan';

const initialDoses: Dose[] = [];

const STORAGE_KEY_DOSES = 'rutin_native_doses';
const STORAGE_KEY_SETTINGS = 'rutin_native_settings';
const STORAGE_KEY_LEARNED_MEDS = 'rutin_native_learned_meds';
const STORAGE_KEY_SYNC_CONFIG = 'rutin_native_sync_config';
const BACKUP_CACHE_DIR = 'backup-export';
// Server sync (account, cloud switch, manual/auto sync) is parked until a later update: the app runs
// in local mode and its sync UI is hidden. The user's stored cloud choice and account link are kept,
// so flipping this back to true restores the previous behavior without a migration.
const CLOUD_SYNC_AVAILABLE = false;
// The diagnostics log screen is hidden from the settings menu for now; the logger keeps recording.
const DIAGNOSTICS_AVAILABLE = false;
const PRIMARY_SOUND_TYPES: NotificationSoundType[] = ['default', 'alarm', 'silent'];
// Factory values for "Veri & Sıfırlama"; they match the useState defaults in MainApp.
const DEFAULT_STORED_SETTINGS = {
  privateMode: true,
  notifications: true,
  soundEnabled: true,
  soundType: 'default',
  userName: '',
  appointments: '[]',
  snoozeMinutes: 15,
  leadTimeMinutes: 0,
  defaultStockThreshold: 5,
  stockAlertsEnabled: true,
  hideDoseAmount: false,
  autoCollapseTaken: false,
  showAppointmentCard: true,
  hapticsEnabled: true,
  repeatNagEnabled: true,
  repeatNagCount: 5,
};

const SNOOZE_OPTIONS = [5, 10, 15, 20, 30];

const LEAD_TIME_OPTIONS = [
  { value: 0, label: 'Vaktinde' },
  { value: 5, label: '5 Dk Önce' },
  { value: 10, label: '10 Dk Önce' },
  { value: 15, label: '15 Dk Önce' },
];

const SYNC_INTERVAL_OPTIONS = [1, 3, 5, 10, 15, 30];

// Above this system text scale the ±15 buttons move under the clock (1.3 still fits on one row).
const STACKED_TIME_PICKER_FONT_SCALE = 1.35;
// Growth caps keep the clock readable without letting it outgrow its boxes.
const CLOCK_LABEL_MAX_FONT_SCALE = 1.4;
const CLOCK_DIGIT_MAX_FONT_SCALE = 1.6;
const STEPPER_MAX_FONT_SCALE = 1.6;
// Four quick-time chips share one row; beyond this they would touch their borders.
const QUICK_TIME_CHIP_MAX_FONT_SCALE = 1.6;

/**
 * Dual Clock Picker Component:
 * - Pure numeric pad (keyboardType="number-pad")
 * - Dedicated SAAT and DK (minute) touch targets
 * - Instant selection on focus (selectTextOnFocus)
 * - Auto-advances focus to minute when 2 hour digits are entered
 */
function TimeSlotPicker({
  slotTime,
  onChange,
  onStep,
  lang = 'tr',
}: {
  slotTime: string;
  onChange: (time: string) => void;
  onStep: (deltaMinutes: number) => void;
  lang?: Language;
}) {
  const [h = '09', m = '00'] = (slotTime || '09:00').split(':');
  const [hourText, setHourText] = useState(h);
  const [minuteText, setMinuteText] = useState(m);
  const [isHourFocused, setIsHourFocused] = useState(false);
  const [isMinuteFocused, setIsMinuteFocused] = useState(false);
  const hourRef = useRef<TextInput>(null);
  const minuteRef = useRef<TextInput>(null);
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale > STACKED_TIME_PICKER_FONT_SCALE;

  useEffect(() => {
    if (!isHourFocused && !isMinuteFocused) {
      const [curH = '09', curM = '00'] = (slotTime || '09:00').split(':');
      setHourText(curH);
      setMinuteText(curM);
    }
  }, [slotTime, isHourFocused, isMinuteFocused]);

  const handleHourChange = (val: string) => {
    const clean = val.replace(/[^0-9]/g, '').slice(0, 2);
    setHourText(clean);

    if (clean.length === 2) {
      let num = parseInt(clean, 10);
      if (num > 23) num = 23;
      const formatted = String(num).padStart(2, '0');
      setHourText(formatted);
      onChange(`${formatted}:${(minuteText || '00').padStart(2, '0')}`);
      minuteRef.current?.focus();
    } else if (clean.length === 1 && parseInt(clean, 10) >= 3) {
      const formatted = `0${clean}`;
      setHourText(formatted);
      onChange(`${formatted}:${(minuteText || '00').padStart(2, '0')}`);
      minuteRef.current?.focus();
    } else if (clean.length === 1) {
      const num = parseInt(clean, 10);
      onChange(`${String(num).padStart(2, '0')}:${(minuteText || '00').padStart(2, '0')}`);
    }
  };

  const handleHourBlur = () => {
    setIsHourFocused(false);
    let num = parseInt(hourText, 10);
    if (isNaN(num) || num < 0) num = 0;
    if (num > 23) num = 23;
    const formattedH = String(num).padStart(2, '0');
    const formattedM = (minuteText || '00').padStart(2, '0');
    setHourText(formattedH);
    onChange(`${formattedH}:${formattedM}`);
  };

  const handleMinuteChange = (val: string) => {
    const clean = val.replace(/[^0-9]/g, '').slice(0, 2);
    setMinuteText(clean);

    if (clean.length === 2) {
      let num = parseInt(clean, 10);
      if (num > 59) num = 59;
      const formattedM = String(num).padStart(2, '0');
      const formattedH = (hourText || '00').padStart(2, '0');
      setMinuteText(formattedM);
      onChange(`${formattedH}:${formattedM}`);
    } else if (clean.length === 1 && parseInt(clean, 10) >= 6) {
      const formattedM = `0${clean}`;
      const formattedH = (hourText || '00').padStart(2, '0');
      setMinuteText(formattedM);
      onChange(`${formattedH}:${formattedM}`);
    } else if (clean.length === 1) {
      let num = parseInt(clean, 10);
      const formattedH = (hourText || '00').padStart(2, '0');
      onChange(`${formattedH}:${String(num).padStart(2, '0')}`);
    }
  };

  const handleMinuteBlur = () => {
    setIsMinuteFocused(false);
    let num = parseInt(minuteText, 10);
    if (isNaN(num) || num < 0) num = 0;
    if (num > 59) num = 59;
    const formattedM = String(num).padStart(2, '0');
    const formattedH = (hourText || '00').padStart(2, '0');
    setMinuteText(formattedM);
    onChange(`${formattedH}:${formattedM}`);
  };

  const stepLabel = lang === 'en' ? '15 min' : '15 dk';
  const renderStep = (delta: number) => (
    <TouchableOpacity
      style={styles.stepBtn}
      onPress={() => onStep(delta)}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`${delta < 0 ? '-' : '+'}${stepLabel}`}
    >
      <Ionicons name={delta < 0 ? 'remove' : 'add'} size={16} color={COLORS.accent} />
      <Text style={styles.stepBtnText} numberOfLines={1} maxFontSizeMultiplier={STEPPER_MAX_FONT_SCALE}>{stepLabel}</Text>
    </TouchableOpacity>
  );

  const clock = (
    <View style={[styles.dualClockContainer, stacked && styles.dualClockContainerStacked]}>
      {/* Hour Input Block */}
      <TouchableOpacity
        activeOpacity={0.9}
        style={[styles.clockBox, isHourFocused && styles.clockBoxFocused]}
        onPress={() => hourRef.current?.focus()}
      >
        <Text style={[styles.clockBoxLabel, isHourFocused && styles.clockBoxLabelFocused]} numberOfLines={1} maxFontSizeMultiplier={CLOCK_LABEL_MAX_FONT_SCALE}>
          {lang === 'en' ? 'HOUR' : 'SAAT'}
        </Text>
        <TextInput
          ref={hourRef}
          style={styles.clockDigitInput}
          maxFontSizeMultiplier={CLOCK_DIGIT_MAX_FONT_SCALE}
          value={hourText}
          onChangeText={handleHourChange}
          onFocus={() => setIsHourFocused(true)}
          onBlur={handleHourBlur}
          keyboardType="number-pad"
          maxLength={2}
          selectTextOnFocus={true}
          placeholder="09"
          placeholderTextColor={COLORS.textMuted}
        />
      </TouchableOpacity>

      <Text style={styles.clockSeparator}>:</Text>

      {/* Minute Input Block */}
      <TouchableOpacity
        activeOpacity={0.9}
        style={[styles.clockBox, isMinuteFocused && styles.clockBoxFocused]}
        onPress={() => minuteRef.current?.focus()}
      >
        <Text style={[styles.clockBoxLabel, isMinuteFocused && styles.clockBoxLabelFocused]} numberOfLines={1} maxFontSizeMultiplier={CLOCK_LABEL_MAX_FONT_SCALE}>
          {lang === 'en' ? 'MIN' : 'DK'}
        </Text>
        <TextInput
          ref={minuteRef}
          style={styles.clockDigitInput}
          maxFontSizeMultiplier={CLOCK_DIGIT_MAX_FONT_SCALE}
          value={minuteText}
          onChangeText={handleMinuteChange}
          onFocus={() => setIsMinuteFocused(true)}
          onBlur={handleMinuteBlur}
          onKeyPress={({ nativeEvent }) => {
            if (nativeEvent.key === 'Backspace' && (!minuteText || minuteText.length === 0)) {
              hourRef.current?.focus();
            }
          }}
          keyboardType="number-pad"
          maxLength={2}
          selectTextOnFocus={true}
          placeholder="00"
          placeholderTextColor={COLORS.textMuted}
        />
      </TouchableOpacity>
    </View>
  );

  // Large system text: the clock gets its own row so the hour/minute boxes never clip.
  if (stacked) {
    return (
      <View style={styles.timeStepperStack}>
        {clock}
        <View style={styles.timeStepperRow}>
          {renderStep(-15)}
          {renderStep(15)}
        </View>
      </View>
    );
  }

  return (
    <View style={styles.timeStepperRow}>
      {renderStep(-15)}
      {clock}
      {renderStep(15)}
    </View>
  );
}

function MainApp() {
  const { isTablet, isCompactText, contentMaxWidth, tabBarMaxWidth, modalMaxWidth } = useResponsive();
  const [tab, setTab] = useState<Tab>('Bugün');
  const [settingsSubPage, setSettingsSubPage] = useState<SettingsSubPage>('main');
  const [today, setToday] = useState(localDateKey);
  const [language, setLanguage] = useState<Language>('tr');
  const t = getTranslations(language);
  const [hydrated, setHydrated] = useState(false);
  // Set once the launch session check has bound an account or failed; see the notification gate.
  const [accountChecked, setAccountChecked] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  // null until checked; false means Android would deliver reminders late (Play builds need user consent).
  const [exactAlarmAllowed, setExactAlarmAllowed] = useState<boolean | null>(null);
  const [scheduleInfo, setScheduleInfo] = useState<string | null>(null);
  const [doses, setDoses] = useState<Dose[]>(() => initialDoses.map(d => normalizeDoseDay(d)));
  // History asks for any day it shows (week strip, month grid, selected day).
  const getHistoryDay = useCallback((date: string) => {
    const summary = summarizeDay(doses, date);
    return { summary, adherence: dayAdherence(summary, date === today) };
  }, [doses, today]);
  const historyFirstDay = useMemo(() => firstTrackedDay(doses), [doses]);
  const [selectedHistoryDate, setSelectedHistoryDate] = useState(localDateKey);
  const [expandedTaken, setExpandedTaken] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | number | null>(null);
  const [muted, setMuted] = useState(false);
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);

  // Diagnostics & Logger State
  const [diagnosticsLogs, setDiagnosticsLogs] = useState<LogEntry[]>([]);
  const [diagnosticsFilter, setDiagnosticsFilter] = useState<'ALL' | 'ERROR' | 'WARN'>('ALL');
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);

  // Form State
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('1 tablet');
  const [doseCount, setDoseCount] = useState<number>(1);
  const [times, setTimes] = useState<string[]>(['09:00']);
  const [slotAmounts, setSlotAmounts] = useState<Record<string, string>>({});
  const [mealCondition, setMealCondition] = useState<MealCondition>('tok');
  const [formType, setFormType] = useState<MedicineForm>('tablet');
  const [instructions, setInstructions] = useState('');
  const [stock, setStock] = useState<string>('30');
  const [stockThreshold, setStockThreshold] = useState<string>('5');
  const [frequencyType, setFrequencyType] = useState<FrequencyType>('everyday');
  const [cyclePhase1Days, setCyclePhase1Days] = useState<string>('4');
  const [cyclePhase1Amount, setCyclePhase1Amount] = useState<string>('1.5 tablet');
  const [cyclePhase2Days, setCyclePhase2Days] = useState<string>('3');
  const [cyclePhase2Amount, setCyclePhase2Amount] = useState<string>('1 tablet');
  const [cycleStartDate, setCycleStartDate] = useState<string>(localDateKey);
  const [durationMode, setDurationMode] = useState<'continuous' | 'days'>('continuous');
  const [durationDays, setDurationDays] = useState<string>('7');
  const [startDate, setStartDate] = useState<string>(localDateKey);
  const [toastText, setToastText] = useState<string | null>(null);
  const [undoAction, setUndoAction] = useState<(() => void) | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const accountEpoch = useRef(0);
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);

  // ITS Barcode & Camera Scanner State
  const [scannerOpen, setScannerOpen] = useState(false);
  const [learnedMeds, setLearnedMeds] = useState<Record<string, Partial<CatalogMedicine>>>({});
  const [currentGTIN, setCurrentGTIN] = useState<string | null>(null);
  const [currentExpiryDate, setCurrentExpiryDate] = useState<string | null>(null);
  const [currentBatchNo, setCurrentBatchNo] = useState<string | null>(null);

  // Update Checker State
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updateCheckedOnce, setUpdateCheckedOnce] = useState(false);

  const handleCheckUpdate = async (isManual = true) => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    try {
      const result = await checkForAppUpdates({ serverUrl });
      setUpdateInfo(result);
      setUpdateCheckedOnce(true);
      if (isManual) {
        if (result.updateAvailable) {
          showToast(language === 'en' ? `🚀 New update: v${result.latestVersion}` : `🚀 Yeni güncelleme: v${result.latestVersion}`);
        } else {
          showToast(language === 'en' ? `✓ You are on the latest version (v${CURRENT_APP_VERSION})` : `✓ En güncel sürümü kullanıyorsunuz (v${CURRENT_APP_VERSION})`);
        }
      }
    } catch {
      if (isManual) {
        showToast(language === 'en' ? 'Could not check updates.' : 'Güncellemeler denetlenemedi.');
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleDownloadUpdate = async () => {
    if (!updateInfo?.downloadUrl) return;
    try {
      await Linking.openURL(updateInfo.downloadUrl);
    } catch {
      showNotice(
        language === 'en' ? 'Download Error' : 'İndirme Hatası',
        language === 'en' ? 'Could not open update download link.' : 'Güncelleme bağlantısı açılamadı.',
        language,
      );
    }
  };

  // Modern Calendar Modal State
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarTarget, setCalendarTarget] = useState<'startDate' | 'cycleStartDate' | 'appointmentDate' | 'appointmentBloodTestDate'>('startDate');
  const [calendarTitle, setCalendarTitle] = useState('Tarih Seçin');
  const [calendarAppointmentTarget, setCalendarAppointmentTarget] = useState<{ target: 'appointmentDate' | 'appointmentBloodTestDate'; date: string } | null>(null);

  const openCalendarPicker = (target: 'startDate' | 'cycleStartDate' | 'appointmentDate' | 'appointmentBloodTestDate', title: string) => {
    setCalendarTarget(target);
    setCalendarTitle(title);
    setCalendarOpen(true);
  };

  const handleDateSelected = (selectedDateStr: string) => {
    if (calendarTarget === 'startDate') {
      setStartDate(selectedDateStr);
    } else if (calendarTarget === 'cycleStartDate') {
      setCycleStartDate(selectedDateStr);
    } else if (calendarTarget === 'appointmentDate') {
      setCalendarAppointmentTarget({ target: 'appointmentDate', date: selectedDateStr });
    } else if (calendarTarget === 'appointmentBloodTestDate') {
      setCalendarAppointmentTarget({ target: 'appointmentBloodTestDate', date: selectedDateStr });
    }
  };

  const handleScanResult = (result: {
    gtin: string;
    name?: string;
    amount?: string;
    form?: MedicineForm;
    mealCondition?: MealCondition;
    instructions?: string;
    defaultStock?: number;
    stockThreshold?: number;
    expiryDate?: string;
    batchNo?: string;
    raw: string;
  }) => {
    setCurrentGTIN(result.gtin);
    if (result.expiryDate) setCurrentExpiryDate(result.expiryDate);
    if (result.batchNo) setCurrentBatchNo(result.batchNo);

    if (result.name) {
      setName(result.name);
      showToast(language === 'en' ? `📦 ${result.name} auto-filled from barcode` : `📦 ${result.name} karekoddan otomatik tanımlandı`);

      // Çevrimdışı geleceğe yönelik olarak learnedMeds hafızasına kaydet
      const cleanG = result.gtin.trim().padStart(14, '0');
      const learnedItem: Partial<CatalogMedicine> = {
        gtin: cleanG,
        name: result.name,
        amount: result.amount || '1 tablet',
        form: result.form || 'tablet',
        mealCondition: result.mealCondition || 'tok',
        instructions: result.instructions || '',
        defaultStock: result.defaultStock ?? 30,
        stockThreshold: result.stockThreshold ?? 5,
      };
      setLearnedMeds(prev => {
        const updated = { ...prev, [cleanG]: learnedItem };
        AsyncStorage.setItem(STORAGE_KEY_LEARNED_MEDS, JSON.stringify(updated)).catch(() => {});
        return updated;
      });
    } else {
      showToast(language === 'en' ? `🏷️ Barcode scanned (${result.gtin}). Please enter medication name.` : `🏷️ Barkod okundu (${result.gtin}). Lütfen ilaç adını yazınız.`);
    }

    if (result.amount) setAmount(result.amount);
    if (result.form) setFormType(result.form);
    if (result.mealCondition) setMealCondition(result.mealCondition);
    if (result.instructions) setInstructions(result.instructions);
    if (result.defaultStock) setStock(String(result.defaultStock));
    if (result.stockThreshold) setStockThreshold(String(result.stockThreshold));
  };

  const addDoseSlot = () => {
    let nextTime = '14:00';
    if (times.length === 1) nextTime = '20:00';
    else if (times.length === 2) nextTime = '14:00';
    else if (times.length >= 3) nextTime = '23:00';
    const updated = [...times, nextTime].sort();
    setTimes(updated);
    setDoseCount(updated.length);
  };

  const removeDoseSlot = (index: number) => {
    if (times.length <= 1) return;
    const updated = times.filter((_, i) => i !== index);
    setTimes(updated);
    setDoseCount(updated.length);
  };

  const setSlotTime = (index: number, newTime: string) => {
    const oldTime = times[index];
    const updated = [...times];
    updated[index] = newTime;
    setTimes(updated);
    if (oldTime && oldTime !== newTime && slotAmounts[oldTime]) {
      setSlotAmounts(prev => {
        const next = { ...prev, [newTime]: prev[oldTime] };
        delete next[oldTime];
        return next;
      });
    }
  };

  const setSlotAmountForTime = (time: string, val: string) => {
    setSlotAmounts(prev => ({ ...prev, [time]: val }));
  };

  const stepSlotMinutes = (index: number, delta: number) => {
    const current = times[index] || '09:00';
    setSlotTime(index, adjustTimeMinutes(current, delta));
  };

  // Language & i18n
  const updateLanguage = async (newLang: Language) => {
    setLanguage(newLang);
    try {
      await AsyncStorage.setItem(STORAGE_KEY_LANGUAGE, newLang);
      logger.info('Settings', `Dil değiştirildi: ${newLang}`);
    } catch (err) {
      console.error('Failed to save language setting', err);
    }
  };

  const getMealLabel = (cond?: MealCondition | string) => {
    if (!cond) return language === 'en' ? 'On time' : 'Zamanında';
    switch (cond) {
      case 'tok': return t.mealTok;
      case 'ac': return t.mealAc;
      case 'yemekle': return t.mealYemekle;
      case 'farketmez': return t.mealFarketmez;
      default: return cond;
    }
  };

  const getFormLabel = (form?: MedicineForm | string) => {
    if (!form) return t.formTablet;
    switch (form) {
      case 'tablet': return t.formTablet;
      case 'kapsul': return t.formKapsul;
      case 'damla': return t.formDamla;
      case 'surup': return t.formSurup;
      default: return form;
    }
  };

  const getSoundProfileInfo = (id: string) => {
    if (language === 'en') {
      switch (id) {
        case 'default':
          return {
            title: 'Default Sound',
            badge: 'Standard',
            description: 'Audible warning with standard notification chime',
          };
        case 'alarm':
          return {
            title: 'Alarm Tone (High Priority)',
            badge: 'Strong',
            description: 'Louder and more noticeable ringtone, ideal for heavy sleepers',
          };
        case 'gentle':
          return {
            title: 'Gentle Tone',
            badge: 'Soft',
            description: 'Mild and soothing chime, subtle alert',
          };
        case 'chime':
          return {
            title: 'Crystal Chime',
            badge: 'Clear',
            description: 'Vibrant, bright and modern crystal bell chime',
          };
        case 'system_custom':
          return {
            title: 'Device Sound (Custom)',
            badge: 'Device',
            description: 'Ringtone selected from your device audio library',
          };
        case 'silent':
          return {
            title: 'Silent (Vibration Only)',
            badge: 'Silent',
            description: 'Discrete alert with rhythmic vibration only',
          };
      }
    }
    const found = SOUND_PROFILE_OPTIONS.find(o => o.id === id);
    return {
      title: found?.title ?? id,
      badge: found?.badge ?? '',
      description: found?.description ?? '',
    };
  };

  const getLeadTimeLabel = (val: number) => {
    if (language === 'en') {
      switch (val) {
        case 0: return 'On time';
        case 5: return '5 min early';
        case 10: return '10 min early';
        case 15: return '15 min early';
        default: return `${val} min early`;
      }
    }
    switch (val) {
      case 0: return 'Vaktinde';
      case 5: return '5 Dk Önce';
      case 10: return '10 Dk Önce';
      case 15: return '15 Dk Önce';
      default: return `${val} Dk Önce`;
    }
  };

  // Settings
  const [privateMode, setPrivateMode] = useState(true);
  const [notifications, setNotifications] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [soundType, setSoundType] = useState<NotificationSoundType>('default');
  const [hasNotificationPermission, setHasNotificationPermission] = useState<boolean | null>(null);

  // Customizable Feature States
  const [userName, setUserName] = useState('');
  // Pre-appointment profile fields (single doctor, date, notes). Appointments replaced them; the values
  // are only carried along in storage and backups so nothing a user typed is silently deleted.
  const legacyDoctorSettingsRef = useRef<Record<string, unknown>>({});
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [appointmentEditorOpen, setAppointmentEditorOpen] = useState(false);
  const [editingAppointment, setEditingAppointment] = useState<AppointmentItem | null>(null);
  const [snoozeMinutes, setSnoozeMinutes] = useState(15);
  // Pending snoozes by slot (doseId|date|time → alarm time), mirrored from the OS schedule.
  const [snoozedUntil, setSnoozedUntil] = useState<Record<string, number>>({});
  const [leadTimeMinutes, setLeadTimeMinutes] = useState(0);
  const [defaultStockThreshold, setDefaultStockThreshold] = useState(5);
  const [stockAlertsEnabled, setStockAlertsEnabled] = useState(true);
  const [hideDoseAmount, setHideDoseAmount] = useState(false);
  const [autoCollapseTaken, setAutoCollapseTaken] = useState(false);
  const [showAppointmentCard, setShowAppointmentCard] = useState(true);
  const [hapticsEnabled, setHapticsEnabled] = useState(true);
  const [repeatNagEnabled, setRepeatNagEnabled] = useState(true);
  const [repeatNagCount, setRepeatNagCount] = useState(5);

  // Sync & Backup States
  const [serverUrl, setServerUrl] = useState(DEFAULT_SYNC_SERVER_URL);
  const [syncCode, setSyncCode] = useState('');
  const [activeSyncCode, setActiveSyncCode] = useState<string | null>(null);
  const [authEmail, setAuthEmail] = useState('');
  const [editingEmail, setEditingEmail] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState('');
  const [recoveredCredentials, setRecoveredCredentials] = useState<{ syncCode: string; recoveryKey: string } | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const switchingAccount = useRef(false);
  // Master switch for everything that talks to the sync server. Off = local mode: nothing is sent,
  // the stored account link is kept so switching back on resumes the same account.
  const [cloudSyncEnabled, setCloudSyncEnabled] = useState(true);
  const cloudEpochRef = useRef(0);
  const resumeCloudSyncRef = useRef(false);
  const cloudActive = CLOUD_SYNC_AVAILABLE && cloudSyncEnabled;
  const [autoSync, setAutoSync] = useState(false);
  const [syncIntervalMin, setSyncIntervalMin] = useState(5);
  const [customIntervalText, setCustomIntervalText] = useState('5');
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'testing' | 'syncing' | 'connected' | 'error'>('idle');
  const [syncStatusMsg, setSyncStatusMsg] = useState('');
  const isSyncingRef = useRef(false);
  const syncDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const triggerDebouncedSyncRef = useRef<() => void>(() => {});

  const triggerHaptic = () => {
    if (hapticsEnabled) {
      try {
        Vibration.vibrate(30);
      } catch {}
    }
  };

  // Android stops showing the system prompt after repeated refusals, so a denial sends the
  // user to the app's notification settings instead of leaving the button without effect.
  const enableNotifications = async () => {
    triggerHaptic();
    const granted = await requestNotificationPermissions();
    setHasNotificationPermission(granted);
    if (granted) {
      showToast(language === 'en' ? 'Notification permission granted!' : 'Bildirim izni verildi!');
      return;
    }
    Alert.alert(
      language === 'en' ? 'Notifications are off' : 'Bildirimler kapalı',
      language === 'en'
        ? 'Allow notifications for Rutin in phone Settings so dose reminders can be shown.'
        : 'Doz hatırlatmalarının görünmesi için telefon Ayarlar\'ından Rutin\'e bildirim izni verin.',
      [
        { text: language === 'en' ? 'Cancel' : 'Vazgeç', style: 'cancel' },
        {
          text: language === 'en' ? 'Open Settings' : 'Ayarları Aç',
          onPress: () => { Linking.openSettings().catch(e => console.log('openSettings failed:', e)); },
        },
      ],
    );
  };

  const mainScrollViewRef = useRef<ScrollView>(null);

  const handleTabPress = (targetTab: Tab) => {
    logger.breadcrumb(`Sekme değiştirildi: ${targetTab}`);
    triggerHaptic();

    // Sekmeye tıklandığında alt menülerde/sayfalarda takılı kalmasın, doğrudan ana menü açılsın
    if (targetTab === 'Ayarlar') {
      setSettingsSubPage('main');
    } else if (targetTab === 'Geçmiş') {
      setSelectedHistoryDate(today);
    }

    // Açık düzenleyici/modal ve geçici durumlar temizlensin
    setEditorOpen(false);
    setScannerOpen(false);
    setCalendarOpen(false);

    // Sekmeyi güncelle ve sayfanın en başına kaydır
    setTab(targetTab);
    setTimeout(() => {
      mainScrollViewRef.current?.scrollTo({ y: 0, animated: tab === targetTab });
    }, 10);
  };

  // Alt sayfa, ana menünün kaydırma konumunda değil en üstte açılsın
  useEffect(() => {
    mainScrollViewRef.current?.scrollTo({ y: 0, animated: false });
  }, [settingsSubPage]);

  const dosesRef = useRef(doses);
  dosesRef.current = doses;

  // Listeners are registered once; route them through a ref so actions use current settings.
  const notificationResponseHandler = useRef<(res: NotificationActionResponse) => void>(() => {});
  const [notificationResponseGate] = useState(() =>
    createNotificationResponseGate(res => notificationResponseHandler.current(res)));

  const soundSettingsRef = useRef({
    enabled: notifications,
    soundEnabled,
    soundType,
    privateMode,
    hideDoseAmount,
    lang: language,
  });
  soundSettingsRef.current = {
    enabled: notifications,
    soundEnabled,
    soundType,
    privateMode,
    hideDoseAmount,
    lang: language,
  };

  const snoozeDose = async (dose: Dose, time: string, date = localDateKey(), minutes = snoozeMinutes) => {
    if (!soundSettingsRef.current.enabled) {
      showToast(language === 'en' ? 'Reminders are turned off. Turn them on in Settings.' : 'Hatırlatmalar kapalı. Önce Ayarlar’dan açın.');
      return;
    }
    const mutedText = language === 'en'
      ? 'Notifications for this medicine are muted, so there is nothing to snooze.'
      : 'Bu ilacın bildirimleri sessizde; erteleme kurulmadı.';
    if (dose.muted) {
      showToast(mutedText);
      return;
    }
    try {
      logger.breadcrumb(`Doz ertelendi: ${dose.name} (${time}) +${minutes}dk`);
      const fireAt = await snoozeNotification({ ...dose, time, statusDate: date, amount: getCycleInfo(dose, date).todayAmount }, minutes, soundSettingsRef.current);
      if (fireAt === null) {
        showToast(mutedText);
        return;
      }
      setDoses(previous => previous.map(d => d.id === dose.id ? { ...d, snooze: minutes } : d));
      setSnoozedUntil(previous => ({ ...previous, [snoozeSlotKey(dose.id, date, time)]: fireAt }));
      const clock = clockText(new Date(fireAt));
      showToast(language === 'en' ? `⏱️ Reminder snoozed for ${minutes} minutes · ${clock}` : `⏱️ Hatırlatıcı ${minutes} dakika ertelendi · ${clock}`);
    } catch (error) {
      logger.error('Notifications', `Doz erteleme hatası: ${dose.name}`, error);
      console.error('Snooze failed', error);
      showToast(language === 'en' ? 'Failed to schedule snooze. Please try again.' : 'Erteleme kurulamadı. Lütfen tekrar deneyin.');
    }
  };

  // Initialize Logger and Global JS Handlers
  useEffect(() => {
    void logger.init();
    logger.setupGlobalErrorHandlers();
    const unsub = logger.subscribe(() => {
      setDiagnosticsLogs(logger.getLogs());
    });
    setDiagnosticsLogs(logger.getLogs());
    logger.info('System', `Uygulama açıldı (Reminder Health v${CURRENT_APP_VERSION})`);
    return () => unsub();
  }, []);

  notificationResponseHandler.current = res => {
    const { actionId, doseId, timeStr, date, isAppointment } = res;
    if (isAppointment) {
      if (actionId === ACTION_APPT_SNOOZE_1H || actionId === ACTION_APPT_SNOOZE_3H) {
        const hours = actionId === ACTION_APPT_SNOOZE_1H ? 1 : 3;
        snoozeDoctorAppointmentNotification(hours * 60, res).then(() => {
          showToast(language === 'en' ? `⏱️ Appointment reminder snoozed for ${hours} h` : `⏱️ Randevu hatırlatması ${hours} saat ertelendi`);
        }).catch(error => {
          logger.error('Notifications', 'Randevu erteleme hatası', error);
          showToast(language === 'en' ? 'Failed to schedule snooze. Please try again.' : 'Erteleme kurulamadı. Lütfen tekrar deneyin.');
        });
      } else if (actionId === ACTION_APPT_DONE || !actionId) {
        showToast(language === 'en' ? '✅ Appointment reminder confirmed' : '✅ Randevu hatırlatması onaylandı');
      }
      return;
    }
    const dose = dosesRef.current.find(d => d.id === doseId);
    if (!dose) return;
    const time = timeStr || dose.time;
    const doseDate = date ?? localDateKey();
    if (!(dose.times?.length ? dose.times : [dose.time]).includes(time)) return;
    if (actionId === ACTION_TAKEN || actionId === ACTION_SKIP) {
      applyRecord(dose.id, time, doseDate, actionId === ACTION_TAKEN ? 'taken' : 'skipped');
    } else if (actionId === ACTION_SNOOZE) {
      void snoozeDose(dose, time, doseDate);
    } else if (slotStatus(dose, time, doseDate) === 'pending') {
      // Tapping the notification itself only opens the app; Today shows the pending dose with its
      // Al / Ertele / Atla buttons so it is not left silently unmarked.
      setTab('Bugün');
    }
  };

  // Initialize Notifications and Request Permissions
  useEffect(() => {
    let mounted = true;
    initNotifications(language, snoozeMinutes).then(() => requestNotificationPermissions()).then(granted => {
      if (mounted) setHasNotificationPermission(granted);
    });

    // Register active status checker so notifications for taken medicines are silenced immediately
    registerDoseStatusChecker((doseId, timeStr, date) => {
      const d = dosesRef.current.find(x => x.id === doseId);
      if (!d) return false;
      const targetTime = timeStr || d.time;
      const status = slotStatus(d, targetTime, date ?? localDateKey());
      return status === 'taken' || status === 'skipped';
    });

    const removeListener = addNotificationResponseListener(res => notificationResponseGate.push(res));

    return () => {
      mounted = false;
      removeListener();
      registerDoseStatusChecker(null);
    };
  }, []);

  // Shared by launch hydration and backup restore so both read settings the same way.
  const applyStoredSettings = (parsed: Record<string, any>) => {
    if (parsed.privateMode !== undefined) setPrivateMode(parsed.privateMode);
    if (parsed.notifications !== undefined) setNotifications(parsed.notifications);
    if (parsed.soundEnabled !== undefined) setSoundEnabled(parsed.soundEnabled);
    if (parsed.soundType !== undefined) setSoundType(parsed.soundType);
    if (parsed.userName !== undefined) setUserName(parsed.userName);
    legacyDoctorSettingsRef.current = pickLegacyDoctorSettings(parsed);

    let initialAppointments: AppointmentItem[] = [];
    const hasStoredAppointments = parsed.appointments !== undefined;
    if (hasStoredAppointments) {
      try {
        const apptsParsed = typeof parsed.appointments === 'string' ? JSON.parse(parsed.appointments) : parsed.appointments;
        if (Array.isArray(apptsParsed)) {
          initialAppointments = apptsParsed;
        }
      } catch {}
    }
    if (!hasStoredAppointments && parsed.doctorNextAppointment) {
      // Seamlessly migrate legacy single-appointment user
      initialAppointments = [{
        id: 'appt-legacy-1',
        doctorName: parsed.doctorName || '',
        specialty: parsed.doctorSpecialty || 'Göz',
        hospital: parsed.doctorHospital || '',
        phone: parsed.doctorPhone || '',
        date: parsed.doctorNextAppointment,
        time: parsed.doctorAppointmentTime === '09:00' ? '13:00' : (parsed.doctorAppointmentTime || '13:00'),
        leadOptions: parsed.doctorApptLeadOptions || ['1d', '0d'],
        hasBloodTest: !!parsed.doctorBloodTestDate,
        bloodTestDate: parsed.doctorBloodTestDate || '',
        bloodTestFasting: true,
        bloodTestTime: '08:30',
        bloodTestNotes: parsed.doctorNotes || '',
        notes: parsed.doctorNotes || '',
        completed: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }];
    }
    setAppointments(initialAppointments);
    if (parsed.snoozeMinutes !== undefined) setSnoozeMinutes(parsed.snoozeMinutes);
    if (parsed.leadTimeMinutes !== undefined) setLeadTimeMinutes(parsed.leadTimeMinutes);
    if (parsed.defaultStockThreshold !== undefined) setDefaultStockThreshold(parsed.defaultStockThreshold);
    if (parsed.stockAlertsEnabled !== undefined) setStockAlertsEnabled(parsed.stockAlertsEnabled);
    if (parsed.hideDoseAmount !== undefined) setHideDoseAmount(parsed.hideDoseAmount);
    if (parsed.autoCollapseTaken !== undefined) setAutoCollapseTaken(parsed.autoCollapseTaken);
    if (parsed.showAppointmentCard !== undefined) setShowAppointmentCard(parsed.showAppointmentCard);
    if (parsed.hapticsEnabled !== undefined) setHapticsEnabled(parsed.hapticsEnabled);
    if (parsed.repeatNagEnabled !== undefined) setRepeatNagEnabled(parsed.repeatNagEnabled);
    if (parsed.repeatNagCount !== undefined) setRepeatNagCount(parsed.repeatNagCount);
  };

  // Hydrate before writing defaults or rebuilding the device notification queue.
  useEffect(() => {
    let mounted = true;
    localStore.getItem('reminder_notification_map_v2').then(raw => {if(raw) setNotificationIdMap(JSON.parse(raw));}).catch(()=>{});
    finishSwitch(localStore, {doses:STORAGE_KEY_DOSES, learned:STORAGE_KEY_LEARNED_MEDS, settings:STORAGE_KEY_SETTINGS}).then(() => Promise.all([
      AsyncStorage.getItem(STORAGE_KEY_DOSES),
      AsyncStorage.getItem(STORAGE_KEY_SETTINGS),
      AsyncStorage.getItem(STORAGE_KEY_LEARNED_MEDS),
      AsyncStorage.getItem(STORAGE_KEY_SYNC_CONFIG),
      AsyncStorage.getItem(STORAGE_KEY_LANGUAGE),
    ]))
      .then(([doseData, settingData, learnedData, syncData, langData]) => {
        if (!mounted) return;
        if (langData === 'tr' || langData === 'en') {
          setLanguage(langData);
        }
        if (doseData) {
          const parsed = JSON.parse(doseData);
          if (Array.isArray(parsed)) {
            // Filter out legacy seed items (İlaç A, B, C, D)
            const clean = parsed.filter(d => !((d.id >= 1 && d.id <= 4) && ['İlaç A', 'İlaç B', 'İlaç C', 'İlaç D'].includes(d.name)));
            setDoses(clean.map(d => normalizeDoseDay(d)));
          }
        }
        if (learnedData) {
          try {
            const parsed = JSON.parse(learnedData);
            if (parsed && typeof parsed === 'object') setLearnedMeds(parsed);
          } catch {}
        }
        if (syncData) {
          try {
            const parsed = JSON.parse(syncData);
            const activeUrl = restoreServerUrl(parsed?.serverUrl);
            setServerUrl(activeUrl);
            if (parsed.cloudSyncEnabled === false) setCloudSyncEnabled(false);
            if (parsed.autoSync !== undefined) setAutoSync(parsed.autoSync);
            if (parsed.syncIntervalMin !== undefined && typeof parsed.syncIntervalMin === 'number' && parsed.syncIntervalMin > 0) {
              setSyncIntervalMin(parsed.syncIntervalMin);
              setCustomIntervalText(String(parsed.syncIntervalMin));
            }
            if (parsed.lastSyncAt) setLastSyncAt(parsed.lastSyncAt);
            if (parsed?.serverUrl !== activeUrl) {
              AsyncStorage.setItem(
                STORAGE_KEY_SYNC_CONFIG,
                JSON.stringify({
                  serverUrl: activeUrl,
                  cloudSyncEnabled: parsed.cloudSyncEnabled,
                  autoSync: parsed.autoSync,
                  syncIntervalMin: parsed.syncIntervalMin,
                  lastSyncAt: parsed.lastSyncAt,
                })
              ).catch(() => {});
            }
          } catch {}
        }
        if (settingData) applyStoredSettings(JSON.parse(settingData));
        setHydrated(true);
      }).catch(error => {
        console.error('Storage hydration failed', error);
        if (mounted) setScheduleInfo(getTranslations(language).storageReadFailed);
      });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    const refresh = () => {
      setToday(localDateKey());
      setRefreshVersion(version => version + 1);
    };
    const timer = setInterval(() => setToday(localDateKey()), 30000);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        refresh();
      }
    });
    return () => { clearInterval(timer); subscription.remove(); };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    setDoses(previous => previous.map(d => normalizeDoseDay(d, today)));
    setSelectedHistoryDate(today);
  }, [today, hydrated]);

  // Replay actions queued during launch, including the one that opened the app, only after doses are
  // loaded and the launch account check settled: binding an account rewrites doses and drops records
  // applied while it runs, which lost "İlaç İçildi" taps on phones signed in to sync.
  useEffect(() => {
    if (!hydrated || !accountChecked) return;
    const launchResponse = takeLaunchNotificationResponse();
    if (launchResponse) notificationResponseGate.push(launchResponse);
    notificationResponseGate.open();
  }, [hydrated, accountChecked]);

  // Save to Storage
  useEffect(() => {
    if (!hydrated) return;
    AsyncStorage.setItem(STORAGE_KEY_DOSES, JSON.stringify(doses)).catch(() => {});
  }, [doses, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    AsyncStorage.setItem(
      STORAGE_KEY_SYNC_CONFIG,
      JSON.stringify({
        serverUrl,
        cloudSyncEnabled,
        autoSync,
        syncIntervalMin,
        lastSyncAt,
      })
    ).catch(() => {});
  }, [hydrated, serverUrl, cloudSyncEnabled, autoSync, syncIntervalMin, lastSyncAt]);

  // The persisted settings object doubles as the settings section of a backup file.
  const storedSettings = useMemo(() => ({
    ...legacyDoctorSettingsRef.current,
    privateMode,
    notifications,
    soundEnabled,
    soundType,
    userName,
    appointments: JSON.stringify(appointments),
    snoozeMinutes,
    leadTimeMinutes,
    defaultStockThreshold,
    stockAlertsEnabled,
    hideDoseAmount,
    autoCollapseTaken,
    showAppointmentCard,
    hapticsEnabled,
    repeatNagEnabled,
    repeatNagCount,
  }), [
    appointments,
    privateMode,
    notifications,
    soundEnabled,
    soundType,
    userName,
    snoozeMinutes,
    leadTimeMinutes,
    defaultStockThreshold,
    stockAlertsEnabled,
    hideDoseAmount,
    autoCollapseTaken,
    showAppointmentCard,
    hapticsEnabled,
    repeatNagEnabled,
    repeatNagCount,
  ]);

  useEffect(() => {
    if (!hydrated) return;
    AsyncStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(storedSettings)).catch(() => {});
    updateNotificationHandler(soundEnabled, soundType);
  }, [hydrated, storedSettings]);

  // Sync doctor appointment and lab test notifications
  useEffect(() => {
    if (!hydrated || hasNotificationPermission === null) return;
    void syncDoctorAppointmentNotifications({ appointments, lang: language });
  }, [hydrated, hasNotificationPermission, appointments, language]);


  // Notification buttons follow the current language and snooze setting.
  useEffect(() => {
    if (!hydrated) return;
    void initNotifications(language, snoozeMinutes);
  }, [hydrated, language, snoozeMinutes]);

  // The user may allow or block notifications in system settings while the app is in the
  // background; re-read without prompting so the warning and the schedule follow that change.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void isNotificationPermissionGranted().then(setHasNotificationPermission);
    });
    return () => subscription.remove();
  }, []);

  // Re-read exact-alarm access on launch and whenever the user returns from system settings.
  useEffect(() => {
    const check = () => { void canScheduleExactAlarms().then(setExactAlarmAllowed); };
    check();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') check(); });
    return () => subscription.remove();
  }, []);

  // Sync device scheduled alarms whenever doses or settings change
  useEffect(() => {
    if (!hydrated || hasNotificationPermission === null) return;
    let current = true;
    syncMedicationNotifications(doses, {
      enabled: notifications && hasNotificationPermission,
      privateMode,
      soundEnabled,
      soundType,
      leadTimeMinutes,
      hideDoseAmount,
      repeatNagEnabled,
      repeatNagCount,
      lang: language,
      exactAlarms: exactAlarmAllowed !== false,
    }).then(summary => {
      // Resync drops snoozes of taken, skipped, muted or deleted doses; Today follows the OS schedule.
      getScheduledSnoozes()
        .then(snoozes => { if (current) setSnoozedUntil(snoozes); })
        .catch(error => logger.warn('Notifications', 'Ertelemeler okunamadı', { error: String(error) }));
      if (summary.incompleteCount > 0) {
        if (current) setScheduleInfo(language === 'en'
          ? `${summary.incompleteCount} reminders could not be scheduled (${summary.count} ready). Check notification and alarm permissions, then reopen the app to retry.`
          : `${summary.incompleteCount} hatırlatma planlanamadı (${summary.count} hazır). Bildirim ve alarm izinlerini kontrol edip yeniden denemek için uygulamayı tekrar açın.`);
        logger.warn('Notifications', 'Bildirim planı eksik kaldı', summary);
        return;
      }
      if (current) setScheduleInfo(summary.refreshAfter
        ? (language === 'en'
            ? `Reminder schedule ready until ${new Date(summary.refreshAfter).toLocaleString('en-US')}. Open the app before this date to automatically refresh.`
            : `Hatırlatma planı ${new Date(summary.refreshAfter).toLocaleString('tr-TR')} tarihine kadar hazır. Uygulamayı bu tarihten önce açın; plan otomatik yenilenir.`)
        : null);
      logger.info('Notifications', `Bildirim planı senkronize edildi (${summary.count} hatırlatma)`);
    }).catch(error => {
      logger.error('Notifications', 'Bildirim senkronizasyon hatası', error);
      if (current) setScheduleInfo(language === 'en' ? 'Could not update reminders. Check permissions and restart app.' : 'Hatırlatmalar güncellenemedi. İzinleri kontrol edip uygulamayı yeniden açın.');
    });
    return () => { current = false; };
  }, [
    hydrated, hasNotificationPermission, today, refreshVersion, exactAlarmAllowed,
    doses,
    notifications,
    privateMode,
    soundEnabled,
    soundType,
    leadTimeMinutes,
    hideDoseAmount,
    repeatNagEnabled,
    repeatNagCount,
    language,
  ]);

  // Computed Slots for Today
  const unpausedDoses = doses.filter(d => !d.paused && !d.deletedAt);
  const completedDoses: Dose[] = [];
  const offCycleDoses: Dose[] = [];
  const activeTodayDoses: Dose[] = [];

  unpausedDoses.forEach(d => {
    const dur = getDurationInfo(d, today, language);
    if (dur.isExpired) {
      completedDoses.push(d);
      return;
    }
    const cyc = getCycleInfo(d, today, language);
    if (!dur.hasStarted || !cyc.isActiveToday) {
      offCycleDoses.push(d);
      return;
    }
    activeTodayDoses.push(d);
  });

  const todaySlots: ScheduledSlot[] = [];
  activeTodayDoses.forEach(d => {
    const info = getCycleInfo(d, today, language);
    const durInfo = getDurationInfo(d, today, language);
    const dTimes = d.times && d.times.length > 0 ? d.times : [d.time];
    dTimes.forEach(t => {
      const status = slotStatus(d, t, today);
      todaySlots.push({
        slotId: `${d.id}_${t}`,
        doseId: d.id,
        dose: d,
        time: t,
        status,
        todayAmount: (d.slotAmounts?.[t]?.trim()) ? d.slotAmounts[t].trim() : info.todayAmount,
        cycleInfo: info,
        durationInfo: durInfo,
      });
    });
  });
  todaySlots.sort((a, b) => a.time.localeCompare(b.time));

  const pendingSlots = todaySlots.filter(s => s.status === 'pending');

  const getSlotTimingText = (timeStr: string) => {
    const [h, m] = timeStr.split(':').map(Number);
    const now = new Date();
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
    const diffMs = target.getTime() - now.getTime();
    const diffMins = Math.round(diffMs / 60000);
    if (diffMins > 0) {
      if (diffMins < 60) return language === 'en' ? `${diffMins} min later` : `${diffMins} dk sonra`;
      const hrs = Math.floor(diffMins / 60);
      const rem = diffMins % 60;
      return language === 'en' ? `${hrs}h ${rem > 0 ? `${rem}m ` : ''}later` : `${hrs} saat ${rem > 0 ? `${rem} dk ` : ''}sonra`;
    } else if (diffMins < -1) {
      const pastMins = Math.abs(diffMins);
      return language === 'en' ? `${pastMins} min overdue` : `${pastMins} dk gecikti`;
    } else {
      return language === 'en' ? 'Due now' : 'Vakti geldi';
    }
  };

  const getOverdueGuidance = (slot: ScheduledSlot) => {
    const [h, m] = slot.time.split(':').map(Number);
    const now = new Date();
    const scheduledDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
    const diffMins = Math.round((now.getTime() - scheduledDate.getTime()) / 60000);

    if (diffMins < 20) return null;

    // Double-dose protection: is another dose of the same medication scheduled within 4 hours?
    const sameMedUpcoming = pendingSlots.find(s => {
      if (s.slotId === slot.slotId || String(s.doseId) !== String(slot.doseId)) return false;
      const [uh, um] = s.time.split(':').map(Number);
      const uDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), uh, um);
      const diffToUpcoming = Math.round((uDate.getTime() - now.getTime()) / 60000);
      return diffToUpcoming > 0 && diffToUpcoming <= 240;
    });

    if (sameMedUpcoming) {
      return {
        type: 'double_dose_warning',
        icon: 'warning',
        title: language === 'en' ? 'Double Dose Risk!' : 'Çift Doz Riski!',
        message: language === 'en'
          ? `Next dose is at ${sameMedUpcoming.time}. To prevent double-dosing, it is safer to skip this delayed dose.`
          : `Sonraki dozunuz saat ${sameMedUpcoming.time}'de. Çift doz etkisini önlemek için bu geciken dozu atlamanız önerilir.`,
      };
    }

    // Meal timing guidance:
    const meal = slot.dose.mealCondition;
    if (diffMins >= 45) {
      if (meal === 'tok') {
        return {
          type: 'meal_guidance',
          icon: 'restaurant',
          title: language === 'en' ? 'Meal Time Passed' : 'Öğün Saati Geçti',
          message: language === 'en'
            ? 'This med is for after meals. Take with a light snack or with your next meal; avoid taking on an empty stomach.'
            : 'Bu ilaç tok karnına alınmalıdır. Midenizi korumak için hafif bir atıştırmalıkla veya sonraki öğünle alınız.',
        };
      } else if (meal === 'ac') {
        return {
          type: 'meal_guidance',
          icon: 'hourglass',
          title: language === 'en' ? 'Empty Stomach Needed' : 'Aç Karnına Alınmalı',
          message: language === 'en'
            ? 'Must be taken on an empty stomach: at least 30-60 mins before eating or 2 hours after.'
            : 'Aç karnına alınmalıdır: Yemekten en az 30-60 dk önce veya yemekten 2 saat sonra alınız.',
        };
      } else if (meal === 'yemekle') {
        return {
          type: 'meal_guidance',
          icon: 'restaurant',
          title: language === 'en' ? 'Take With Meal' : 'Yemekle Alınmalı',
          message: language === 'en'
            ? 'Take along with food to ensure proper absorption and stomach comfort.'
            : 'İlacın emilimi ve mide konforu için yemeğin hemen yanında alınız.',
        };
      } else if (diffMins >= 90) {
        return {
          type: 'general_overdue',
          icon: 'time',
          title: language === 'en' ? 'Missed / Overdue Dose' : 'Unutulmuş / Gecikmiş Doz',
          message: language === 'en'
            ? 'If your next dose is far away, take it now. If your next dose is near, skip this one.'
            : 'Sonraki doza daha çok vakit varsa şimdi alabilir, sonraki doza yakınsanız bu dozu atlayabilirsiniz.',
        };
      }
    }

    return null;
  };

  const takenSlots = todaySlots.filter(s => s.status === 'taken');
  const recordedSlots = todaySlots.filter(s => s.status !== 'pending');
  // Past days also list doses that were never marked, so a reverted record stays correctable.
  const historySlots = buildHistorySlots(doses, selectedHistoryDate,
    { includeUnrecorded: selectedHistoryDate < today, lang: language });


  const showToast = (text: string, undo?: () => void) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToastText(text);
    setUndoAction(() => undo ?? null);
    toastTimer.current = setTimeout(() => { setToastText(null); setUndoAction(null); }, undo ? 10000 : 4000);
  };

  const applyRecord = (doseId: Dose['id'], time: string, date: string, status: Dose['status'], offerUndo = true) => {
    if (switchingAccount.current) return;
    const dose = dosesRef.current.find(item => item.id === doseId && !item.deletedAt);
    if (!dose) return;
    const result = changeDoseRecord(dosesRef.current, doseId, date, time, status);
    if (!result.undo) return;
    triggerHaptic();
    dosesRef.current = result.doses;
    setDoses(result.doses);
    triggerDebouncedSyncRef.current();
    if (status !== 'pending') cancelDoseRepeatNotifications(doseId, time, date).catch(err => {
      logger.warn('Notifications', 'Tekrar bildirimi iptal edilemedi', { error: String(err) });
    });
    const token = result.undo;
    const epoch = accountEpoch.current;
    showToast(`${dose.name} (${time}) ${status === 'taken' ? (language === 'en' ? 'marked as taken' : 'alındı olarak işaretlendi') : status === 'skipped' ? (language === 'en' ? 'skipped' : 'atlandı') : (language === 'en' ? 'record reverted' : 'kaydı geri alındı')}`, offerUndo ? () => {
      if (accountEpoch.current !== epoch || switchingAccount.current) return;
      const next = undoDoseRecord(dosesRef.current, token);
      if (next === dosesRef.current) {
        showToast(language === 'en' ? 'This record changed. Check History.' : 'Bu kayıt değişmiş. Geçmiş ekranından kontrol edin.');
        return;
      }
      dosesRef.current = next;
      setDoses(next);
      triggerDebouncedSyncRef.current();
      showToast(language === 'en' ? 'Record reverted; stock corrected.' : 'Kayıt geri alındı; stok düzeltildi.');
    } : undefined);
  };
  const takeSlot = (slot: ScheduledSlot) => applyRecord(slot.doseId, slot.time, localDateKey(), 'taken');
  const skipSlot = (slot: ScheduledSlot) => applyRecord(slot.doseId, slot.time, localDateKey(), 'skipped');
  const confirmRevertRecord = (doseId: Dose['id'], time: string, date: string) => {
    const dose = dosesRef.current.find(item => item.id === doseId && !item.deletedAt);
    if (!dose || slotStatus(dose, time, date) === 'pending') return;
    const epoch = accountEpoch.current;
    const expected = dose.doseRecords?.[date]?.[time]?.updatedAt;
    const expectedStatus = slotStatus(dose, time, date);
    Keyboard.dismiss();
    Alert.alert(language === 'en' ? 'Marked by mistake' : 'Yanlış işaretledim',
      `${dose.name}\n${formatLocalizedDate(date, language)} · ${time}\n\n${language === 'en'
        ? 'This record will be reverted and stock corrected. This only changes the app record.'
        : 'Bu kayıt geri alınacak, stok düzeltilecek. Bu işlem yalnızca uygulamadaki kaydı değiştirir.'}`,
      [{ text: t.cancel, style: 'cancel' }, { text: language === 'en' ? 'Revert record' : 'Kaydı geri al', onPress: () => {
        if (epoch !== accountEpoch.current || switchingAccount.current) return;
        const latest = dosesRef.current.find(item => item.id === doseId && !item.deletedAt);
        if (!latest || slotStatus(latest, time, date) !== expectedStatus || latest.doseRecords?.[date]?.[time]?.updatedAt !== expected) {
          showToast(language === 'en' ? 'This record changed. Please check again.' : 'Bu kayıt değişmiş. Tekrar kontrol edin.');
          return;
        }
        applyRecord(doseId, time, date, 'pending', false);
      } }]);
  };

  const updateStock = (id: string | number, newStock: number) => {
    triggerHaptic();
    const clean = Math.max(0, newStock);
    const target = doses.find(d => d.id === id);
    if (target) {
      logger.breadcrumb(`Stok güncellendi: ${target.name} -> ${clean}`);
    }
    setDoses(ds => ds.map(d => d.id === id ? { ...d, stock: clean, updatedAt: Date.now() } : d));
    triggerDebouncedSyncRef.current();
  };

  const openEditor = (dose?: Dose) => {
    setShowAdvancedOptions(false);
    if (dose) {
      setEditingId(dose.id);
      setName(dose.name);
      setAmount(dose.amount);
      const dTimes = dose.times && dose.times.length > 0 ? dose.times : [dose.time];
      setTimes(dTimes);
      setDoseCount(dTimes.length);
      setMealCondition(dose.mealCondition ?? 'tok');
      setFormType(dose.form ?? 'tablet');
      setInstructions(dose.instructions ?? '');
      setStock(String(dose.stock ?? 30));
      setStockThreshold(String(dose.stockThreshold ?? 5));
      setFrequencyType(dose.frequencyType ?? 'everyday');
      setCyclePhase1Days(String(dose.cyclePhase1Days ?? 4));
      setCyclePhase1Amount(dose.cyclePhase1Amount ?? dose.amount);
      setCyclePhase2Days(String(dose.cyclePhase2Days ?? 3));
      setCyclePhase2Amount(dose.cyclePhase2Amount ?? '1 tablet');
      setCycleStartDate(dose.cycleStartDate ?? today);
      setDurationMode(dose.durationMode ?? 'continuous');
      setDurationDays(String(dose.durationDays ?? 7));
      setStartDate(dose.startDate ?? dose.cycleStartDate ?? today);
      setCurrentGTIN(dose.gtin ?? null);
      setCurrentExpiryDate(dose.expiryDate ?? null);
      setCurrentBatchNo(null);
      setSlotAmounts(dose.slotAmounts ? { ...dose.slotAmounts } : {});
      setMuted(dose.muted === true);
    } else {
      setEditingId(null);
      setName('');
      setAmount(getTranslations(language).doseAmountDefault);
      setTimes(['09:00']);
      setSlotAmounts({});
      setDoseCount(1);
      setMealCondition('tok');
      setFormType('tablet');
      setInstructions('');
      setStock('30');
      setStockThreshold(String(defaultStockThreshold));
      setFrequencyType('everyday');
      setCyclePhase1Days('4');
      setCyclePhase1Amount('1.5 tablet');
      setCyclePhase2Days('3');
      setCyclePhase2Amount('1 tablet');
      setCycleStartDate(today);
      setDurationMode('continuous');
      setDurationDays('7');
      setStartDate(today);
      setCurrentGTIN(null);
      setCurrentExpiryDate(null);
      setCurrentBatchNo(null);
      setMuted(false);
    }
    setEditorOpen(true);
  };

  // What an empty per-time amount falls back to. A variable cycle uses its phase amounts, not the
  // top-level amount (getCycleInfo), so naming "1 adet" there promised the wrong dose.
  const slotAmountHint = frequencyType === 'variable'
    ? t.slotAmountByPhase.replace('{p1}', cyclePhase1Amount.trim() || '—').replace('{p2}', cyclePhase2Amount.trim() || '—')
    : amount.trim() ? t.slotAmountDefault.replace('{amount}', amount.trim()) : t.slotAmountPlaceholder;

  // Every field the editor can change; compared against the opening state to detect unsaved edits.
  const editorSnapshot = () => JSON.stringify([
    name, amount, times, slotAmounts, mealCondition, formType, instructions, stock, stockThreshold,
    frequencyType, cyclePhase1Days, cyclePhase1Amount, cyclePhase2Days, cyclePhase2Amount, cycleStartDate,
    durationMode, durationDays, startDate, currentGTIN, currentExpiryDate, muted,
  ]);
  const editorBaselineRef = useRef<string | null>(null);
  const editorKeyboard = useKeyboardAwareScroll(editorOpen);
  useEffect(() => {
    // Runs on the first render after openEditor's state updates, so the baseline is the opening form.
    editorBaselineRef.current = editorOpen ? editorSnapshot() : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorOpen]);

  const requestCloseEditor = () => {
    const baseline = editorBaselineRef.current;
    if (baseline === null || baseline === editorSnapshot()) {
      setEditorOpen(false);
      return;
    }
    Keyboard.dismiss();
    Alert.alert(t.discardChangesTitle, t.discardChangesMessage, [
      { text: t.keepEditing, style: 'cancel' },
      { text: t.discardChangesConfirm, style: 'destructive', onPress: () => setEditorOpen(false) },
    ]);
  };

  const handleDoseCountChange = (count: number) => {
    setDoseCount(count);
    const defaults = ['08:00', '14:00', '20:00', '23:00'];
    const newTimes = [...times];
    while (newTimes.length < count) {
      newTimes.push(defaults[newTimes.length] || '12:00');
    }
    setTimes(newTimes.slice(0, count));
  };

  const applyCyclePreset = (p1Days: number, p1Amt: string, p2Days: number, p2Amt: string, type: FrequencyType) => {
    setFrequencyType(type);
    setCyclePhase1Days(String(p1Days));
    setCyclePhase1Amount(p1Amt);
    setCyclePhase2Days(String(p2Days));
    setCyclePhase2Amount(p2Amt);
    if (type === 'variable') setAmount(p1Amt);
  };

  const saveDose = () => {
    if (!name.trim()) {
      showNotice(
        language === 'en' ? 'Missing Information' : 'Eksik Bilgi',
        language === 'en' ? 'Please enter medication name.' : 'Lütfen ilaç adını giriniz.',
        language,
      );
      return;
    }
    const effectiveTimes = times.length > 0 ? times : ['09:00'];
    const cleanSlotAmounts: Record<string, string> = {};
    if (effectiveTimes.length > 1) {
      for (const t of effectiveTimes) {
        if (slotAmounts[t]?.trim()) {
          cleanSlotAmounts[t] = slotAmounts[t].trim();
        }
      }
    }
    const patch = {
      name: name.trim(),
      amount: amount.trim(),
      time: effectiveTimes[0] || '09:00',
      times: effectiveTimes,
      slotAmounts: Object.keys(cleanSlotAmounts).length > 0 ? cleanSlotAmounts : undefined,
      mealCondition,
      form: formType,
      instructions: instructions.trim() || undefined,
      stock: Math.max(0, Number(stock) || 0),
      stockThreshold: Math.max(1, Number(stockThreshold) || 5),
      frequencyType,
      cyclePhase1Days: Math.max(1, Number(cyclePhase1Days) || 1),
      cyclePhase1Amount: cyclePhase1Amount.trim() || amount.trim(),
      cyclePhase2Days: Math.max(1, Number(cyclePhase2Days) || 1),
      cyclePhase2Amount: cyclePhase2Amount.trim() || (frequencyType === 'cycle' ? '0 (Ara)' : '1 tablet'),
      cycleStartDate: frequencyType !== 'everyday' ? (cycleStartDate || today) : undefined,
      durationMode,
      durationDays: durationMode === 'days' ? Math.max(1, Number(durationDays) || 7) : undefined,
      startDate: startDate || today,
      endDate: durationMode === 'days' ? calculateEndDate(startDate, Number(durationDays) || 7) : undefined,
      gtin: currentGTIN || undefined,
      expiryDate: currentExpiryDate || undefined,
      muted: muted || undefined,
      updatedAt: Date.now(),
      deletedAt: undefined,
    };

    if (currentGTIN) {
      const cleanG = currentGTIN.trim().padStart(14, '0');
      const updatedLearned = {
        ...learnedMeds,
        [cleanG]: {
          gtin: cleanG,
          name: name.trim(),
          amount: amount.trim(),
          form: formType,
          mealCondition,
          instructions: instructions.trim() || undefined,
        },
      };
      setLearnedMeds(updatedLearned);
      AsyncStorage.setItem(STORAGE_KEY_LEARNED_MEDS, JSON.stringify(updatedLearned)).catch(() => {});
    }

    if (editingId) {
      logger.breadcrumb(`İlaç güncellendi: ${name.trim()} (${amount.trim()})`);
      setDoses(ds => ds.map(d => d.id === editingId ? { ...d, ...patch, updatedAt: Date.now() } : d));
      triggerDebouncedSyncRef.current();
      // Planning drops future reminders; already shown ones would otherwise stay in the shade.
      if (muted) dismissDoseNotifications(editingId).catch(() => {});
      showToast(language === 'en' ? 'Medication updated' : 'İlaç güncellendi');
    } else {
      logger.breadcrumb(`Yeni ilaç eklendi: ${name.trim()} (${amount.trim()})`);
      setDoses(ds => [...ds, { id: newId(), ...patch, status: 'pending', statusDate: today, slotStatuses: {} }]);
      triggerDebouncedSyncRef.current();
      showToast(language === 'en' ? 'New medication added' : 'Yeni ilaç eklendi');
    }
    setEditorOpen(false);
  };

  const deleteDose = (id: string | number) => {
    Alert.alert(
      t.confirmDeleteTitle,
      t.confirmDeleteDesc,
      [
        { text: t.cancel, style: 'cancel' },
        {
          text: t.delete,
          style: 'destructive',
          onPress: () => {
            logger.breadcrumb(`İlaç silindi: id=${id}`);
            const deletedAt = Date.now();
            const epoch = accountEpoch.current;
            setDoses(ds => ds.map(d => d.id === id ? { ...d, deletedAt, updatedAt: deletedAt } : d));
            triggerDebouncedSyncRef.current();
            // Planning drops future reminders; already shown ones would otherwise stay in the shade.
            dismissDoseNotifications(id).catch(() => {});
            setEditorOpen(false);
            showToast(t.toastMedDeleted, () => {
              if (accountEpoch.current !== epoch || switchingAccount.current) return;
              setDoses(ds => ds.map(d => d.id === id && d.deletedAt === deletedAt
                ? { ...d, deletedAt: undefined, updatedAt: Date.now() } : d));
              triggerDebouncedSyncRef.current();
            });
          },
        },
      ]
    );
  };

  // Sync Action Handlers

  const accountSnapshot = (): Snapshot => ({
    // Launch-time callers run from an older render; the ref keeps actions applied meanwhile.
    doses: dosesRef.current,
    learnedMeds,
    settings: storedSettings,
  });

  const bindAccount = async (next: Session) => {
    switchingAccount.current = true;
    accountEpoch.current += 1;
    setToastText(null);
    setUndoAction(null);
    try {
      const before = dosesRef.current;
      const snapshot = await switchAccount(localStore, serverUrl, next.user, accountSnapshot());
      await finishSwitch(localStore, {doses:STORAGE_KEY_DOSES, learned:STORAGE_KEY_LEARNED_MEDS, settings:STORAGE_KEY_SETTINGS});
      const oldMap = await localStore.getItem('reminder_notification_map_v2');
      const map = Object.fromEntries(before.filter(d => typeof d.id === 'number').map(d => [String(d.id), String(migrateDoseIds([d], next.user.id)[0].id)]));
      const oldAccount = await localStore.getItem('reminder_notification_account_v2');
      const ids = {...(oldAccount === next.user.id && oldMap ? JSON.parse(oldMap) : {}), ...map};
      setNotificationIdMap(ids);
      await localStore.setItem('reminder_notification_map_v2', JSON.stringify(ids));
      await localStore.setItem('reminder_notification_account_v2', next.user.id);
      setDoses(snapshot.doses);
      setLearnedMeds(snapshot.learnedMeds);
      const effectiveUserName = snapshot.settings.userName || (next.user?.name && next.user.name !== 'Kullanıcı' ? next.user.name : '');
      setUserName(effectiveUserName);
      setAppointments((parseAppointmentList(snapshot.settings.appointments) ?? []) as AppointmentItem[]);
      legacyDoctorSettingsRef.current = pickLegacyDoctorSettings(snapshot.settings);
      if (snapshot.settings.notifications !== undefined) setNotifications(snapshot.settings.notifications);
      if (snapshot.settings.soundEnabled !== undefined) setSoundEnabled(snapshot.settings.soundEnabled);
      if (snapshot.settings.soundType !== undefined) setSoundType(snapshot.settings.soundType);
      if (snapshot.settings.snoozeMinutes !== undefined) setSnoozeMinutes(snapshot.settings.snoozeMinutes);
      if (snapshot.settings.leadTimeMinutes !== undefined) setLeadTimeMinutes(snapshot.settings.leadTimeMinutes);
      if (snapshot.settings.defaultStockThreshold !== undefined) setDefaultStockThreshold(snapshot.settings.defaultStockThreshold);
      if (snapshot.settings.stockAlertsEnabled !== undefined) setStockAlertsEnabled(snapshot.settings.stockAlertsEnabled);
      if (snapshot.settings.hideDoseAmount !== undefined) setHideDoseAmount(snapshot.settings.hideDoseAmount);
      if (snapshot.settings.autoCollapseTaken !== undefined) setAutoCollapseTaken(snapshot.settings.autoCollapseTaken);
      if (snapshot.settings.showAppointmentCard !== undefined) setShowAppointmentCard(snapshot.settings.showAppointmentCard);
      if (snapshot.settings.hapticsEnabled !== undefined) setHapticsEnabled(snapshot.settings.hapticsEnabled);
      setUndoAction(null);
      setLastSyncAt(null);
      setSession(next);
    } finally { switchingAccount.current = false; }
  };

  const syncWithServer = async (activeSession?: Session | null, showToastNotification = true) => {
    if (!cloudActive) return;
    const s = activeSession || session;
    if (!s) {
      if (showToastNotification) throw new Error(language === 'en' ? 'Connect with your personal sync code first.' : 'Önce kişisel eşitleme kodunuzla bağlanın.');
      return;
    }
    if (isSyncingRef.current) {
      if (showToastNotification) {
        showToast(language === 'en' ? 'Sync already in progress...' : 'Eşitleme zaten devam ediyor...');
      }
      return;
    }
    isSyncingRef.current = true;
    const epoch = cloudEpochRef.current;
    setSyncStatus('syncing');
    setSyncStatusMsg(language === 'en' ? 'Syncing...' : 'Eşitleniyor...');
    const targetUrl = restoreServerUrl(serverUrl);
    if (targetUrl !== serverUrl) setServerUrl(targetUrl);
    try {
      const currentSession = await getSession(targetUrl);
      if (currentSession.user.id !== s.user.id) throw new Error(language === 'en' ? 'Account changed; please reconnect.' : 'Hesap değişti; yeniden bağlanın.');
      await assertAccount(localStore, targetUrl, currentSession.user);

      const payloadSettings: Record<string, any> = {
        notifications,
        soundEnabled,
        soundType,
        snoozeMinutes,
        leadTimeMinutes,
        defaultStockThreshold,
        stockAlertsEnabled,
        hideDoseAmount,
        autoCollapseTaken,
        showAppointmentCard,
        hapticsEnabled,
      };
      payloadSettings.userName = (userName || '').trim();
      payloadSettings.appointments = JSON.stringify(appointments || []);

      const activeDoses = (dosesRef.current && dosesRef.current.length > 0 ? dosesRef.current : doses);
      const response = await authRequest(targetUrl, '/api/sync', {
        doses: activeDoses.map(d => ({ ...d, updatedAt: (d as any).updatedAt || Date.now() })),
        learnedMeds,
        settings: payloadSettings,
      }, currentSession);

      // The server may already have stored this write; only its reply is dropped.
      if (epoch !== cloudEpochRef.current) {
        logger.info('Sync', 'Bulut kapatıldığı için eşitleme yanıtı yerel veriye uygulanmadı');
        return;
      }

      if (response.success) {
        // Merge into the latest local list so doses marked while the request ran are kept.
        const merged = smartMergeDoses(dosesRef.current as SyncDose[], response.doses);
        const normalized = merged.map(d => normalizeDoseDay(d, today));
        dosesRef.current = normalized;
        setDoses(normalized);
        if (response.learnedMeds) {
          setLearnedMeds(prev => ({ ...prev, ...response.learnedMeds }));
        }
        if (response.settings) {
          if (response.settings.userName && typeof response.settings.userName === 'string') {
            setUserName(response.settings.userName);
          } else if (currentSession.user?.name && (!userName || !userName.trim())) {
            setUserName(currentSession.user.name);
          }
          if (response.settings.appointments !== undefined) {
            const appts = parseAppointmentList(response.settings.appointments);
            if (appts) setAppointments(appts as AppointmentItem[]);
          }
          if (response.settings.notifications !== undefined) setNotifications(response.settings.notifications);
          if (response.settings.soundEnabled !== undefined) setSoundEnabled(response.settings.soundEnabled);
          if (response.settings.soundType !== undefined) setSoundType(response.settings.soundType);
          if (response.settings.snoozeMinutes !== undefined) setSnoozeMinutes(response.settings.snoozeMinutes);
          if (response.settings.leadTimeMinutes !== undefined) setLeadTimeMinutes(response.settings.leadTimeMinutes);
          if (response.settings.defaultStockThreshold !== undefined) setDefaultStockThreshold(response.settings.defaultStockThreshold);
          if (response.settings.stockAlertsEnabled !== undefined) setStockAlertsEnabled(response.settings.stockAlertsEnabled);
          if (response.settings.hideDoseAmount !== undefined) setHideDoseAmount(response.settings.hideDoseAmount);
          if (response.settings.autoCollapseTaken !== undefined) setAutoCollapseTaken(response.settings.autoCollapseTaken);
          if (response.settings.showAppointmentCard !== undefined) setShowAppointmentCard(response.settings.showAppointmentCard);
          if (response.settings.hapticsEnabled !== undefined) setHapticsEnabled(response.settings.hapticsEnabled);
        } else if (currentSession.user?.name && (!userName || !userName.trim())) {
          setUserName(currentSession.user.name);
        }

        const nowStr = new Date().toLocaleTimeString(language === 'en' ? 'en-US' : 'tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        setLastSyncAt(nowStr);
        setSyncStatus('connected');
        const activeCount = response.doses.filter((d: SyncDose) => !d.deletedAt).length;
        setSyncStatusMsg(language === 'en' ? `Synced (${activeCount} active medications)` : `Eşitlendi (${activeCount} aktif ilaç)`);
        if (showToastNotification) showToast(t.toastSyncSuccess);
        logger.info('Sync', `Sunucu ile başarıyla eşitlendi (${activeCount} aktif ilaç)`);
      } else {
        setSyncStatus('error');
        setSyncStatusMsg(response.message || (language === 'en' ? 'Sync failed' : 'Eşitleme başarısız'));
        logger.warn('Sync', `Sunucu eşitleme başarısız yanıt döndü: ${response.message}`, { serverUrl });
      }
    } catch (err: any) {
      if (epoch !== cloudEpochRef.current) return;
      setSyncStatus('error');
      setSyncStatusMsg(err.message || (language === 'en' ? 'Connection error' : 'Bağlantı hatası'));
      if (showToastNotification) showToast(t.toastSyncFailed);
      logger.error('Sync', 'Sunucu eşitleme hatası', err, { serverUrl });
    } finally {
      isSyncingRef.current = false;
    }
  };

  const triggerDebouncedSync = useCallback(() => {
    if (!session || !autoSync) return;
    if (syncDebounceTimerRef.current) clearTimeout(syncDebounceTimerRef.current);
    syncDebounceTimerRef.current = setTimeout(() => {
      syncWithServer(session, false).catch(err => {
        logger.warn('Sync', 'Otomatik senkronizasyon başarısız oldu', { error: String(err) });
      });
    }, 3000);
  }, [session, autoSync, serverUrl]);

  useEffect(() => {
    triggerDebouncedSyncRef.current = triggerDebouncedSync;
  }, [triggerDebouncedSync]);

  // Auto-Sync: Periodic timer based on custom user interval
  useEffect(() => {
    if (!hydrated || !accountChecked || !session || !autoSync) return;
    const intervalMs = Math.max(1, syncIntervalMin) * 60 * 1000;
    const timer = setInterval(() => {
      syncWithServer(session, false).catch(err => {
        logger.warn('Sync', 'Periyodik senkronizasyon hatası', { error: String(err) });
      });
    }, intervalMs);
    return () => clearInterval(timer);
  }, [hydrated, accountChecked, session, autoSync, syncIntervalMin, serverUrl]);

  // Auto-Sync: Foreground AppState listener
  useEffect(() => {
    if (!hydrated || !accountChecked || !session || !autoSync) return;
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        syncWithServer(session, false).catch(err => {
          logger.warn('Sync', 'Ön plan senkronizasyonu hatası', { error: String(err) });
        });
      }
    });
    return () => subscription.remove();
  }, [hydrated, accountChecked, session, autoSync, serverUrl]);

  const handleRegister = async () => {
    Keyboard.dismiss();
    setAuthBusy(true);
    try {
      const res = await registerAccount(serverUrl, userName || 'Aykut', authEmail.trim() || undefined);
      await bindAccount(res.session);
      setActiveSyncCode(res.syncCode);
      setRecoveredCredentials({ syncCode: res.syncCode, recoveryKey: res.recoveryKey });
      setSyncStatusMsg(language === 'en' ? `New sync code created for ${res.session.user.name}` : `${res.session.user.name} için yeni eşitleme kodu oluşturuldu`);
      setSyncStatus('connected');
      try {
        await syncWithServer(res.session, false);
      } catch {}
    } catch (err: any) {
      setSyncStatusMsg(err.message || (language === 'en' ? 'Account could not be created.' : 'Hesap oluşturulamadı.'));
      setSyncStatus('error');
    } finally {
      setAuthBusy(false);
    }
  };
  const handleUpdateEmail = async () => {
    if (!authEmail.trim()) return;
    Keyboard.dismiss();
    setAuthBusy(true);
    try {
      const res = await updateUserEmail(serverUrl, authEmail.trim(), session || undefined);
      if (session) {
        setSession({ ...session, user: { ...session.user, email: res.email } });
      }
      setEditingEmail(false);
      showToast(t.syncEmailSaved);
      setSyncStatusMsg(t.syncEmailSaved);
    } catch (err: any) {
      setSyncStatusMsg(err.message || (language === 'en' ? 'Failed to save email' : 'E-posta kaydedilemedi'));
      setSyncStatus('error');
    } finally {
      setAuthBusy(false);
    }
  };
  const handleLogin = async () => {
    Keyboard.dismiss();
    setAuthBusy(true);
    try {
      const next = await login(serverUrl, syncCode);
      const code = syncCode;
      setSyncCode('');
      await bindAccount(next);
      setActiveSyncCode(code);
      setSyncStatusMsg(language === 'en' ? `Connected to ${next.user.name}'s account` : `${next.user.name} hesabına bağlandı`);
      setSyncStatus('connected');
      try {
        await syncWithServer(next, false);
      } catch (syncErr) {
        console.warn('Initial sync error after login', syncErr);
      }
    } catch (err: any) {
      setSyncStatusMsg(err.message || (language === 'en' ? 'Connection failed.' : 'Bağlantı başarısız.'));
      setSyncStatus('error');
    } finally {
      setAuthBusy(false);
    }
  };
  const handleRecover = async () => {
    Keyboard.dismiss();
    setAuthBusy(true);
    try {
      const res = await recover(serverUrl, recoveryKey);
      setRecoveryKey('');
      setRecoveryMode(false);
      await bindAccount(res.session);
      setActiveSyncCode(res.newSyncCode);
      setRecoveredCredentials({ syncCode: res.newSyncCode, recoveryKey: res.newRecoveryKey });
      setSyncStatusMsg(language === 'en' ? `Account recovered for ${res.session.user.name}` : `${res.session.user.name} hesabı kurtarıldı`);
      setSyncStatus('connected');
      try {
        await syncWithServer(res.session, false);
      } catch {}
    } catch (err: any) {
      setSyncStatusMsg(err.message || (language === 'en' ? 'Recovery failed.' : 'Kurtarma başarısız.'));
      setSyncStatus('error');
    } finally {
      setAuthBusy(false);
    }
  };
  const handleLogout = async () => {
    Keyboard.dismiss();
    setAuthBusy(true);
    try { if(session) await logout(serverUrl, session); }
    catch { setSyncStatusMsg(language === 'en' ? 'Server unreachable. Check connection to disconnect.' : 'Sunucuya ulaşılamadı. Oturumu kapatmak için bağlantıyı kontrol edin.'); return; }
    finally { setAuthBusy(false); }
    setSession(null); setActiveSyncCode(null); setSyncCode(''); setSyncStatusMsg(language === 'en' ? 'Connection closed. Local records are kept on this device.' : 'Bağlantı kapatıldı. Yerel kayıtlar bu cihazda korunuyor.');
  };
  useEffect(() => {
    if (!hydrated) return;
    let active = true;
    setSession(null);
    // Local mode never waits on the network: notification actions must not depend on a server reply.
    if (!cloudActive) {
      setAccountChecked(true);
      return;
    }
    const epoch = cloudEpochRef.current;
    getSession(serverUrl).then(async next => {
      if(active) {
        setAuthBusy(true);
        try {
          await bindAccount(next);
          // Cloud was switched off while binding: keep the local data but not the session.
          if (epoch !== cloudEpochRef.current) setSession(null);
          const savedCode = await getStoredSyncCode();
          if (active) setActiveSyncCode(savedCode);
        } finally {setAuthBusy(false);}
      }
    }).catch(() => {}).finally(() => { if (active) setAccountChecked(true); });
    return () => {active=false;};
  }, [serverUrl, hydrated, cloudActive]);

  // Switching the cloud back on merges once the account is verified again.
  useEffect(() => {
    if (!session || !resumeCloudSyncRef.current) return;
    resumeCloudSyncRef.current = false;
    syncWithServer(session, false).catch(err => {
      logger.warn('Sync', 'Bulut yeniden açıldıktan sonraki eşitleme başarısız', { error: String(err) });
    });
  }, [session]);

  const handleCloudSyncToggle = (enabled: boolean) => {
    triggerHaptic();
    // Any sync already on the wire checks this epoch before touching local data.
    cloudEpochRef.current += 1;
    if (syncDebounceTimerRef.current) clearTimeout(syncDebounceTimerRef.current);
    resumeCloudSyncRef.current = enabled;
    setSyncStatus('idle');
    setSyncStatusMsg('');
    setCloudSyncEnabled(enabled);
    logger.info('Sync', enabled ? 'Bulut eşitleme açıldı' : 'Bulut eşitleme kapatıldı (yerel mod)');
    showToast(enabled ? t.toastCloudOn : t.toastCloudOff);
  };

  const handleTestConnection = async () => {
    triggerHaptic();
    setSyncStatus('testing');
    setSyncStatusMsg(language === 'en' ? 'Connecting to server...' : 'Sunucuya bağlanılıyor...');
    const targetUrl = restoreServerUrl(serverUrl);
    if (targetUrl !== serverUrl) setServerUrl(targetUrl);
    logger.breadcrumb(`Bağlantı testi: ${targetUrl} | fetch: ${globalThis.fetch?.name || 'anonymous'} | ${typeof globalThis.fetch}`);
    const result = await checkServerHealth(targetUrl);
    logger.breadcrumb(`Bağlantı testi sonuç: ok=${result.ok} latency=${result.latencyMs}ms error=${result.error || 'none'}`);
    if (result.ok) {
      setSyncStatus('connected');
      setSyncStatusMsg(language === 'en' ? `Server Online (v${result.version} · ${result.latencyMs}ms)` : `Sunucu Çevrimiçi (v${result.version} · ${result.latencyMs}ms)`);
      showToast(language === 'en' ? 'Server connection successful' : 'Sunucu bağlantısı başarılı');
    } else {
      setSyncStatus('error');
      setSyncStatusMsg(language === 'en' ? `Failed to connect: ${result.error}` : `Bağlanılamadı: ${result.error}`);
      showToast(language === 'en' ? 'Connection failed' : 'Bağlantı başarısız');
    }
  };

  const handleSyncNow = async () => {
    triggerHaptic();
    const targetUrl = restoreServerUrl(serverUrl);
    if (targetUrl !== serverUrl) setServerUrl(targetUrl);
    logger.breadcrumb(`Sunucu eşitlemesi başlatıldı: ${targetUrl}`);
    await syncWithServer(session, true);
  };

  const syncProfileSettings = (overrides?: Partial<{ userName: string; appointments: AppointmentItem[] }>) => {
    if (session && cloudActive) {
      const payload: Record<string, any> = {
        userName: (overrides?.userName !== undefined ? overrides.userName : userName).trim(),
        appointments: JSON.stringify(overrides?.appointments !== undefined ? overrides.appointments : appointments),
      };

      authRequest(serverUrl, '/api/sync', {
        settings: payload
      }, session).catch(err => {
        logger.warn('Sync', 'Profil ayarları sunucuya gönderilemedi', { error: String(err) });
      });
    }
  };

  const handleOpenAppointmentEditor = (appt?: AppointmentItem) => {
    triggerHaptic();
    setEditingAppointment(appt || null);
    setCalendarAppointmentTarget(null);
    setAppointmentEditorOpen(true);
  };

  const handleSaveAppointment = (saved: AppointmentItem) => {
    triggerHaptic();
    let updated: AppointmentItem[];
    const exists = appointments.some(a => a.id === saved.id);
    if (exists) {
      updated = appointments.map(a => a.id === saved.id ? saved : a);
    } else {
      updated = [...appointments, saved];
    }
    updated.sort((a, b) => (a.date + ' ' + (a.time || '13:00')).localeCompare(b.date + ' ' + (b.time || '13:00')));
    setAppointments(updated);

    syncProfileSettings({ appointments: updated });

    setAppointmentEditorOpen(false);
    showToast(language === 'en' ? '✅ Appointment saved' : '✅ Randevu kaydedildi');
  };

  const handleDeleteAppointment = (id: string) => {
    triggerHaptic();
    Alert.alert(
      language === 'en' ? 'Delete Appointment' : 'Randevuyu Sil',
      language === 'en' ? 'Are you sure you want to delete this appointment?' : 'Bu randevuyu silmek istediğinize emin misiniz?',
      [
        { text: t.cancel, style: 'cancel' },
        {
          text: language === 'en' ? 'Delete' : 'Sil',
          style: 'destructive',
          onPress: () => {
            const updated = appointments.filter(a => a.id !== id);
            setAppointments(updated);
            syncProfileSettings({ appointments: updated });

            showToast(language === 'en' ? '🗑️ Appointment deleted' : '🗑️ Randevu silindi');
          },
        },
      ]
    );
  };

  const handleToggleCompleteAppointment = (id: string) => {
    triggerHaptic();
    const updated = appointments.map(a => a.id === id ? { ...a, completed: !a.completed, updatedAt: Date.now() } : a);
    setAppointments(updated);
    syncProfileSettings({ appointments: updated });

    const target = updated.find(a => a.id === id);
    showToast(target?.completed
      ? (language === 'en' ? '✓ Appointment marked as completed' : '✓ Randevu tamamlandı olarak işaretlendi')
      : (language === 'en' ? 'Appointment reopened' : 'Randevu tekrar açıldı'));
  };

  const handleShareMedList = async () => {
    triggerHaptic();
    const activeMeds = doses.filter(d => !d.paused);
    const dateStr = formatLocalizedDate(today, language);

    let text = `📋 ${t.doctorShareSubject}\n`;
    text += `━━━━━━━━━━━━━━━━━━━━\n`;
    if (userName.trim()) text += `👤 ${language === 'en' ? 'Patient' : 'Hasta'}: ${userName.trim()}\n`;
    // The next open appointment stands in for "my doctor" in the shared summary.
    const nextAppt = appointments
      .filter(a => !a.completed && a.date >= today)
      .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))[0];
    if (nextAppt?.doctorName?.trim()) text += `👨‍⚕️ ${t.doctorNameLabel}: ${nextAppt.doctorName.trim()}\n`;
    if (nextAppt?.specialty?.trim()) text += `🩺 ${t.doctorSpecialtyLabel}: ${nextAppt.specialty.trim()}\n`;
    if (nextAppt?.hospital?.trim()) text += `🏥 ${t.doctorHospitalLabel}: ${nextAppt.hospital.trim()}\n`;
    text += `📅 ${language === 'en' ? 'Date' : 'Tarih'}: ${dateStr}\n\n`;

    text += `💊 ${t.doctorShareActiveMeds} (${activeMeds.length}):\n`;
    if (activeMeds.length === 0) {
      text += `  • ${t.doctorShareNoMeds}\n`;
    } else {
      activeMeds.forEach((m, idx) => {
        const mTimes = Array.isArray(m.times) && m.times.length > 0 ? m.times : [m.time || '-'];
        const timesStr = mTimes.map(t => m.slotAmounts?.[t] ? `${t} (${m.slotAmounts[t]})` : t).join(', ');
        const meal = getMealLabel(m.mealCondition);
        const stockInfo = m.stock !== undefined ? ` [${language === 'en' ? 'Stock' : 'Stok'}: ${m.stock}]` : '';
        text += `${idx + 1}. ${m.name} (${m.amount || '1 doz'})\n`;
        text += `   ⏰ ${timesStr} • ${meal}${stockInfo}\n`;
        if (m.instructions) text += `   ℹ️ ${m.instructions}\n`;
      });
    }

    if (nextAppt) {
      const timePart = nextAppt.time ? ` (${nextAppt.time})` : '';
      text += `\n🗓️ ${t.doctorAppointmentLabel}: ${formatLocalizedDate(nextAppt.date, language)}${timePart}\n`;
      if (nextAppt.hasBloodTest && nextAppt.bloodTestDate) {
        text += `🧪 ${t.doctorBloodTestLabel}: ${formatLocalizedDate(nextAppt.bloodTestDate, language)}\n`;
      }
      if (nextAppt.notes?.trim()) text += `\n📝 ${t.doctorNotesSection}:\n${nextAppt.notes.trim()}\n`;
    }

    try {
      await Share.share({
        title: t.doctorShareSubject,
        message: text,
      });
    } catch (err) {
      console.error('Failed to share medication list', err);
    }
  };

  const errorTitle = language === 'en' ? 'Error' : 'Hata';

  const handleExportBackup = async () => {
    triggerHaptic();
    const backup = buildBackupFile({
      ownerId: session?.user.id,
      appVersion: CURRENT_APP_VERSION,
      language,
      doses,
      settings: storedSettings,
      learnedMeds,
    });
    try {
      if (!(await Sharing.isAvailableAsync())) {
        showNotice(errorTitle, t.backupShareUnavailable, language);
        return;
      }
      // Only the latest export stays in the cache: the file holds health data.
      const exportDir = new Directory(Paths.cache, BACKUP_CACHE_DIR);
      if (exportDir.exists) exportDir.delete();
      exportDir.create();
      const file = new File(exportDir, backupFileName());
      file.create();
      file.write(JSON.stringify(backup, null, 2));
      await Sharing.shareAsync(file.uri, { mimeType: BACKUP_MIME_TYPE, UTI: 'public.json', dialogTitle: t.backupTitle });
      logger.info('Backup', 'Yedek dışa aktarıldı', { medicines: backup.doses.length });
    } catch (error) {
      logger.error('Backup', 'Yedek dışa aktarılamadı', error);
      showNotice(errorTitle, t.backupExportFailed, language);
    }
  };

  const backupErrorMessage = (result: Extract<ParseBackupResult, { ok: false }>): string => {
    switch (result.error) {
      case 'too-large': return t.backupErrorTooLarge;
      case 'invalid-json': return t.backupErrorInvalidJson;
      case 'not-object': return t.backupErrorNotObject;
      case 'unsupported-version': return t.backupErrorVersion.replace('{version}', result.detail ?? '?');
      case 'missing-doses': return t.backupErrorNoDoses;
      case 'invalid-dose': return t.backupErrorInvalidDose.replace('{n}', result.detail ?? '?');
      case 'invalid-appointments': return t.backupErrorInvalidAppointments;
    }
  };

  const applyRestoredBackup = (backup: RestorableBackup) => {
    setDoses(prepareRestoredDoses(backup.doses).map(dose => normalizeDoseDay(dose as Dose)));
    setLearnedMeds(backup.learnedMeds as Record<string, Partial<CatalogMedicine>>);
    applyStoredSettings(settingsForRestore(backup, storedSettings.appointments));
    if (backup.language && backup.language !== language) void updateLanguage(backup.language);
    triggerDebouncedSyncRef.current();
    logger.info('Backup', 'Yedek geri yüklendi', { version: backup.version, medicines: backup.doses.length });
    showToast(getTranslations(backup.language ?? language).restoreSuccess);
  };

  const confirmRestore = (backup: RestorableBackup) => {
    const summary = summarizeBackup(backup);
    const exportedDate = summary.exportedAt ? new Date(summary.exportedAt) : null;
    const dateLabel = exportedDate && !Number.isNaN(exportedDate.getTime())
      ? formatLocalizedDate(localDateKey(exportedDate), language)
      : '?';
    const lines = [
      t.restoreConfirmDesc
        .replace('{date}', dateLabel)
        .replace('{meds}', String(summary.medicines))
        .replace('{appts}', summary.appointments === null ? '—' : String(summary.appointments)),
    ];
    if (summary.appointments === null) lines.push(t.restoreConfirmNoAppointments);
    if (session && cloudActive) lines.push(t.restoreConfirmSyncNote);
    Alert.alert(t.restoreConfirmTitle, lines.join('\n\n'), [
      { text: t.cancel, style: 'cancel' },
      { text: t.restoreAction, style: 'destructive', onPress: () => applyRestoredBackup(backup) },
    ]);
  };

  const handleImportBackup = async () => {
    triggerHaptic();
    // A sync or account switch finishing after the restore would overwrite the restored doses.
    if (isSyncingRef.current || authBusy) {
      showNotice(errorTitle, t.restoreBusy, language);
      return;
    }
    let text: string;
    try {
      // Android providers label .json files inconsistently, so any file is accepted and validated.
      const picked = await File.pickFileAsync({ mimeTypes: '*/*' });
      if (picked.canceled) return;
      if (picked.result.size > MAX_BACKUP_CHARS) {
        showNotice(errorTitle, t.backupErrorTooLarge, language);
        return;
      }
      text = await picked.result.text();
    } catch (error) {
      logger.error('Backup', 'Yedek dosyası okunamadı', error);
      showNotice(errorTitle, t.backupReadFailed, language);
      return;
    }
    const result = parseBackup(text);
    if (!result.ok) {
      logger.warn('Backup', 'Geçersiz yedek dosyası', { error: result.error, detail: result.detail });
      showNotice(errorTitle, backupErrorMessage(result), language);
      return;
    }
    // Without a verified session (local mode, signed out) the phone is still bound to its last account.
    const accountId = session?.user.id ?? await boundAccountId(localStore);
    if (isBackupForeignToAccount(result.backup.ownerId, accountId)) {
      showNotice(errorTitle, t.backupForeignAccount, language);
      return;
    }
    confirmRestore(result.backup);
  };

  const resetAllData = () => {
    Alert.alert(
      t.confirmResetTitle,
      t.confirmResetDesc,
      [
        { text: t.cancel, style: 'cancel' },
        {
          text: language === 'en' ? 'Reset' : 'Sıfırla',
          style: 'destructive',
          onPress: async () => {
            // Clear first so the persistence effects write the defaults into an empty store.
            try {
              await AsyncStorage.clear();
            } catch (error) {
              logger.error('Settings', 'Veriler sıfırlanırken depolama temizlenemedi', error);
            }
            setDoses([]);
            setLearnedMeds({});
            // Appointments are part of the settings object, so their reminders stop as well.
            applyStoredSettings(DEFAULT_STORED_SETTINGS);
            showToast(t.toastResetSuccess);
          },
        },
      ]
    );
  };

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />

      <View style={styles.container}>
        {/* Header: brand row, then the screen title and its date or subtitle */}
        <View style={[styles.header, isTablet && { maxWidth: contentMaxWidth, alignSelf: 'center', width: '100%' }]}>
          <View style={styles.brandRow}>
            <View style={styles.brandLogo} accessible accessibilityRole="image" accessibilityLabel="Rutin">
              <BrandMark size={30} />
              <Text style={styles.brandText} maxFontSizeMultiplier={1.3}>Rutin</Text>
            </View>
            <TouchableOpacity
              style={styles.avatarBtn}
              onPress={() => {
                handleTabPress('Ayarlar');
                setSettingsSubPage('profile');
              }}
              accessibilityRole="button"
              accessibilityLabel={t.profileAvatarLabel}
            >
              <View style={styles.avatar}>
                {userName.trim() ? (
                  <Text style={styles.avatarText} maxFontSizeMultiplier={1.2}>
                    {userName.trim().charAt(0).toLocaleUpperCase(language === 'en' ? 'en-US' : 'tr-TR')}
                  </Text>
                ) : (
                  <Ionicons name="person-outline" size={18} color={COLORS.textSecondary} />
                )}
              </View>
            </TouchableOpacity>
          </View>
          <View style={styles.headerTitleRow}>
            <View style={styles.headerTitleCol}>
              <Text style={styles.headerTitle} numberOfLines={1} ellipsizeMode="tail" accessibilityRole="header">
                {tab === 'Bugün' && t.tabToday}
                {tab === 'İlaçlarım' && t.tabMedicines}
                {tab === 'Geçmiş' && t.tabHistory}
                {tab === 'Ayarlar' && t.tabSettings}
              </Text>
              <Text style={styles.headerSubtitle} numberOfLines={2} ellipsizeMode="tail">
                {tab === 'Bugün' || tab === 'Geçmiş'
                  ? dateFromKey(today).toLocaleDateString(language === 'en' ? 'en-US' : 'tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' })
                  : tab === 'İlaçlarım'
                    ? (language === 'en' ? 'Your medication plan, all in one place.' : 'Kullanım planın, bir arada.')
                    : (userName
                        ? (language === 'en' ? `Hello ${userName}, a routine tailored to you.` : `Merhaba ${userName}, sana uygun bir rutin.`)
                        : (language === 'en' ? 'A routine tailored to you.' : 'Sana uygun bir rutin.'))}
              </Text>
            </View>
            {tab === 'İlaçlarım' && (
              <TouchableOpacity
                style={styles.addBtn}
                onPress={() => openEditor()}
                accessibilityRole="button"
                accessibilityLabel={t.modalAddTitle}
              >
                <Ionicons name="add" size={26} color={COLORS.onAccent} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Content Tabs */}
        <ScrollView
          ref={mainScrollViewRef}
          style={styles.scrollArea}
          contentContainerStyle={[styles.scrollContent, isTablet && { maxWidth: contentMaxWidth, alignSelf: 'center', width: '100%' }]}
        >
          {tab === 'Bugün' && (
            <TodayView
              pendingSlots={pendingSlots}
              todaySlots={todaySlots}
              takenSlots={takenSlots}
              offCycleDoses={offCycleDoses}
              completedDoses={completedDoses}
              notices={
                <>
              {/* Without notification permission no reminder is shown at all; warn where doses are taken. */}
              {hasNotificationPermission === false && doses.some(d => !d.deletedAt && !d.muted) && (
                <TouchableOpacity
                  style={styles.exactAlarmBanner}
                  onPress={enableNotifications}
                  accessibilityRole="button"
                  accessibilityLabel={language === 'en' ? 'Notifications are off. Turn on' : 'Bildirimler kapalı. Aç'}
                >
                  <Ionicons name="notifications-off-outline" size={22} color={COLORS.warning} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.exactAlarmBannerTitle}>{language === 'en' ? 'Notifications are off' : 'Bildirimler kapalı'}</Text>
                    <Text style={styles.exactAlarmBannerText}>
                      {language === 'en' ? 'Dose reminders will not be shown.' : 'İlaç hatırlatmaları gösterilemez.'}
                    </Text>
                  </View>
                  <Text style={styles.exactAlarmBannerAction}>{language === 'en' ? 'Turn on' : 'Aç'}</Text>
                </TouchableOpacity>
              )}
              {/* Play installs start without exact-alarm access on Android 14+; without it reminders run late. */}
              {exactAlarmAllowed === false && doses.some(d => !d.deletedAt && !d.muted) && (
                <TouchableOpacity
                  style={styles.exactAlarmBanner}
                  onPress={async () => { triggerHaptic(); await openExactAlarmSettings(); }}
                  accessibilityRole="button"
                  accessibilityLabel={`${t.exactAlarmBannerTitle}. ${t.reliabilityOpenSettings}`}
                >
                  <Ionicons name="alarm-outline" size={22} color={COLORS.warning} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.exactAlarmBannerTitle}>{t.exactAlarmBannerTitle}</Text>
                    <Text style={styles.exactAlarmBannerText}>{t.exactAlarmBannerText}</Text>
                  </View>
                  <Text style={styles.exactAlarmBannerAction}>{t.reliabilityOpenSettings}</Text>
                </TouchableOpacity>
              )}
                </>
              }
              takeSlot={takeSlot}
              snoozeDose={snoozeDose}
              skipSlot={skipSlot}
              onRevertRecord={(slot) => confirmRevertRecord(slot.doseId, slot.time, today)}
              triggerHaptic={triggerHaptic}
              openEditor={openEditor}
              onNavigateDoctorProfile={() => {
                setTab('Ayarlar');
                setSettingsSubPage('profile');
              }}
              appointments={appointments}
              onOpenAppointmentEditor={handleOpenAppointmentEditor}
              showAppointmentCard={showAppointmentCard}
              today={today}
              snoozeMinutes={snoozeMinutes}
              snoozedUntil={snoozedUntil}
              language={language}
              t={t}
              expandedTaken={expandedTaken}
              setExpandedTaken={setExpandedTaken}
              getSlotTimingText={getSlotTimingText}
              getMealLabel={getMealLabel}
              getFormLabel={getFormLabel}
              getOverdueGuidance={getOverdueGuidance}
              formatStock={formatStock}
              getCycleInfo={getCycleInfo}
              getDurationInfo={getDurationInfo}
            />
          )}

          {tab === 'İlaçlarım' && (
            <MedicationList
              doses={doses}
              today={today}
              language={language}
              t={t}
              openEditor={openEditor}
              onUpdateStock={updateStock}
              getMealLabel={getMealLabel}
              formatStock={formatStock}
              getCycleInfo={getCycleInfo}
              getDurationInfo={getDurationInfo}
              calculateEndDate={calculateEndDate}
            />
          )}

          {tab === 'Geçmiş' && (
            <HistoryView
              selectedHistoryDate={selectedHistoryDate}
              setSelectedHistoryDate={setSelectedHistoryDate}
              historySlots={historySlots}
              onRevertRecord={(slot) => confirmRevertRecord(slot.dose.id, slot.time, selectedHistoryDate)}
              onRecordSlot={(slot, status) => applyRecord(slot.dose.id, slot.time, selectedHistoryDate, status)}
              getDay={getHistoryDay}
              firstTrackedDay={historyFirstDay}
              today={today}
              language={language}
              dateFromKey={dateFromKey}
            />
          )}

          {tab === 'Ayarlar' && (
            <View style={styles.settingsContainer}>
              {settingsSubPage !== 'main' && (
                <View style={styles.settingsSubHeader}>
                  <TouchableOpacity
                    style={styles.settingsBackBtn}
                    onPress={() => {
                      triggerHaptic();
                      setSettingsSubPage('main');
                    }}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="chevron-back" size={18} color={COLORS.accent} />
                    <Text style={styles.settingsBackBtnText}>{t.tabSettings}</Text>
                  </TouchableOpacity>
                  <Text style={styles.settingsSubHeaderTitle} numberOfLines={2}>
                    {settingsSubPage === 'profile' && t.settingsProfile}
                    {settingsSubPage === 'language' && t.settingsLanguage}
                    {settingsSubPage === 'notifications' && t.settingsNotifications}
                    {settingsSubPage === 'reliability' && t.settingsReliability}
                    {settingsSubPage === 'stock' && t.settingsStock}
                    {settingsSubPage === 'experience' && t.settingsExperience}
                    {settingsSubPage === 'sync' && (CLOUD_SYNC_AVAILABLE ? t.settingsSync : t.settingsBackup)}
                    {settingsSubPage === 'reset' && t.settingsReset}
                    {settingsSubPage === 'diagnostics' && t.settingsDiagnostics}
                  </Text>
                </View>
              )}

              {settingsSubPage === 'main' && (
                <>
                  {scheduleInfo && <Text style={styles.settingSub}>{scheduleInfo}</Text>}
                  {hasNotificationPermission === false && (
                    <TouchableOpacity
                      style={styles.permBanner}
                      onPress={enableNotifications}
                    >
                      <Ionicons name="warning-outline" size={20} color={COLORS.warning} />
                      <Text style={styles.permBannerText}>
                        {language === 'en' ? 'Notifications are disabled. Tap to enable dose reminders.' : 'Bildirim izni kapalı. Doz hatırlatıcıları için dokunun.'}
                      </Text>
                      <View style={styles.permBannerBtn}>
                        <Text style={styles.permBannerBtnText}>{language === 'en' ? 'Enable' : 'İzin Ver'}</Text>
                      </View>
                    </TouchableOpacity>
                  )}

                  <View style={styles.settingGroupHeader}>
                    <Ionicons name="options-outline" size={16} color={COLORS.textSecondary} />
                    <Text style={styles.settingGroupTitle}>{language === 'en' ? 'SETTINGS CATEGORIES' : 'AYAR KATEGORİLERİ'}</Text>
                  </View>

                  <View style={styles.menuListCard}>
                    {/* 1. Kullanıcı Profili */}
                    <TouchableOpacity
                      style={styles.menuListItem}
                      onPress={() => { triggerHaptic(); setSettingsSubPage('profile'); }}
                      activeOpacity={0.7}
                    >
                      <View style={styles.menuIconBox}>
                        <Ionicons name="person-circle-outline" size={22} color={COLORS.accent} />
                      </View>
                      <View style={styles.menuTextContainer}>
                        <Text style={styles.menuItemTitle}>{t.settingsProfile}</Text>
                        <Text style={styles.menuItemSub}>
                          {userName
                            ? (language === 'en' ? `Name: ${userName}` : `Hitap: ${userName}`)
                            : t.settingsProfileDesc}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
                    </TouchableOpacity>

                    <View style={styles.menuListDivider} />

                    {/* Dil / Language */}
                    <TouchableOpacity
                      style={styles.menuListItem}
                      onPress={() => { triggerHaptic(); setSettingsSubPage('language'); }}
                      activeOpacity={0.7}
                    >
                      <View style={styles.menuIconBox}>
                        <Ionicons name="globe-outline" size={22} color={COLORS.accent} />
                      </View>
                      <View style={styles.menuTextContainer}>
                        <Text style={styles.menuItemTitle}>{t.settingsLanguage}</Text>
                        <Text style={styles.menuItemSub}>{language === 'tr' ? 'Türkçe (Varsayılan)' : 'English'}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
                    </TouchableOpacity>

                    <View style={styles.menuListDivider} />

                    {/* 2. Bildirim ve Ses Ayarları */}
                    <TouchableOpacity
                      style={styles.menuListItem}
                      onPress={() => { triggerHaptic(); setSettingsSubPage('notifications'); }}
                      activeOpacity={0.7}
                    >
                      <View style={styles.menuIconBox}>
                        <Ionicons name="notifications-outline" size={22} color={COLORS.accent} />
                      </View>
                      <View style={styles.menuTextContainer}>
                        <Text style={styles.menuItemTitle}>{t.settingsNotifications}</Text>
                        <Text style={styles.menuItemSub}>
                          {!notifications
                            ? (language === 'en' ? 'Notifications off' : 'Bildirimler kapalı')
                            : language === 'en'
                              ? `${soundEnabled ? 'Sound on' : 'Silent'} · ${snoozeMinutes} min snooze · ${repeatNagEnabled ? `${repeatNagCount} repeats` : 'No repeats'}`
                              : `${soundEnabled ? 'Sesli' : 'Sessiz'} · ${snoozeMinutes} dk erteleme · ${repeatNagEnabled ? `${repeatNagCount} tekrar` : 'Tekrarsız'}`}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
                    </TouchableOpacity>

                    <View style={styles.menuListDivider} />

                    {/* 4. Cihaz Güvenilirliği & Alarm Koruması */}
                    <TouchableOpacity
                      style={styles.menuListItem}
                      onPress={() => { triggerHaptic(); setSettingsSubPage('reliability'); }}
                      activeOpacity={0.7}
                    >
                      <View style={styles.menuIconBox}>
                        <Ionicons name="shield-checkmark-outline" size={22} color={COLORS.accent} />
                      </View>
                      <View style={styles.menuTextContainer}>
                        <Text style={styles.menuItemTitle}>{t.settingsReliability}</Text>
                        <Text style={styles.menuItemSub}>{t.settingsReliabilityDesc}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
                    </TouchableOpacity>

                    <View style={styles.menuListDivider} />

                    {/* 5. Stok ve Envanter */}
                    <TouchableOpacity
                      style={styles.menuListItem}
                      onPress={() => { triggerHaptic(); setSettingsSubPage('stock'); }}
                      activeOpacity={0.7}
                    >
                      <View style={styles.menuIconBox}>
                        <Ionicons name="cube-outline" size={22} color={COLORS.accent} />
                      </View>
                      <View style={styles.menuTextContainer}>
                        <Text style={styles.menuItemTitle}>{t.settingsStock}</Text>
                        <Text style={styles.menuItemSub}>{language === 'en' ? `Threshold: ${defaultStockThreshold} doses · ${stockAlertsEnabled ? 'Alerts on' : 'Off'}` : `Kritik eşik: ${defaultStockThreshold} doz · ${stockAlertsEnabled ? 'Uyarılar aktif' : 'Kapalı'}`}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
                    </TouchableOpacity>

                    <View style={styles.menuListDivider} />

                    {/* 7. Uygulama Deneyimi */}
                    <TouchableOpacity
                      style={styles.menuListItem}
                      onPress={() => { triggerHaptic(); setSettingsSubPage('experience'); }}
                      activeOpacity={0.7}
                    >
                      <View style={styles.menuIconBox}>
                        <Ionicons name="sparkles-outline" size={22} color={COLORS.accent} />
                      </View>
                      <View style={styles.menuTextContainer}>
                        <Text style={styles.menuItemTitle}>{t.settingsExperience}</Text>
                        <Text style={styles.menuItemSub}>
                          {privateMode
                            ? (language === 'en' ? 'Medicine names hidden in notifications' : 'Bildirimlerde ilaç adı gizli')
                            : t.settingsExperienceDesc}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
                    </TouchableOpacity>

                    {/* 8. Senkronizasyon & Yedekleme */}
                    <TouchableOpacity
                      style={styles.menuListItem}
                      onPress={() => { triggerHaptic(); setSettingsSubPage('sync'); }}
                      activeOpacity={0.7}
                    >
                      <View style={styles.menuIconBox}>
                        <Ionicons name="cloud-upload-outline" size={22} color={COLORS.accent} />
                      </View>
                      <View style={styles.menuTextContainer}>
                        <Text style={styles.menuItemTitle}>{CLOUD_SYNC_AVAILABLE ? t.settingsSync : t.settingsBackup}</Text>
                        <Text style={styles.menuItemSub}>
                          {!cloudActive ? t.settingsSyncLocalDesc : lastSyncAt ? (language === 'en' ? `Last sync: ${lastSyncAt}` : `Son eşitleme: ${lastSyncAt}`) : t.settingsSyncDesc}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
                    </TouchableOpacity>

                    {DIAGNOSTICS_AVAILABLE && (
                      <>
                      {/* 9. Hata & Tanılama Günlüğü */}
                      <TouchableOpacity
                        style={styles.menuListItem}
                        onPress={() => { triggerHaptic(); setSettingsSubPage('diagnostics'); }}
                        activeOpacity={0.7}
                      >
                        <View style={[styles.menuIconBox, { backgroundColor: COLORS.dangerSoft }]}>
                          <Ionicons name="bug-outline" size={22} color={COLORS.warning} />
                        </View>
                        <View style={styles.menuTextContainer}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Text style={styles.menuItemTitle}>{t.settingsDiagnostics}</Text>
                            {diagnosticsLogs.some(l => l.level === 'ERROR' || l.level === 'FATAL') && (
                              <View style={{ backgroundColor: COLORS.dangerSoft, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                                <Text style={{ color: COLORS.danger, fontSize: 11, fontWeight: '700' }}>
                                  {diagnosticsLogs.filter(l => l.level === 'ERROR' || l.level === 'FATAL').length} {language === 'en' ? 'Errors' : 'Hata'}
                                </Text>
                              </View>
                            )}
                          </View>
                          <Text style={styles.menuItemSub}>{t.settingsDiagnosticsDesc}</Text>
                        </View>
                        <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
                      </TouchableOpacity>

                      <View style={styles.menuListDivider} />
                      </>
                    )}

                    {/* 10. Veri & Sıfırlama */}
                    <TouchableOpacity
                      style={styles.menuListItem}
                      onPress={() => { triggerHaptic(); setSettingsSubPage('reset'); }}
                      activeOpacity={0.7}
                    >
                      <View style={[styles.menuIconBox, { backgroundColor: COLORS.dangerSoft }]}>
                        <Ionicons name="refresh-outline" size={22} color={COLORS.danger} />
                      </View>
                      <View style={styles.menuTextContainer}>
                        <Text style={[styles.menuItemTitle, { color: COLORS.danger }]}>{t.settingsReset}</Text>
                        <Text style={styles.menuItemSub}>{t.settingsResetDesc}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={COLORS.danger} />
                    </TouchableOpacity>
                  </View>

                  {/* SÜRÜM & GÜNCELLEME KARTI */}
                  <View style={styles.updateCard}>
                    <View style={styles.updateHeaderRow}>
                      <View style={styles.updateIconBox}>
                        <Ionicons name="information-circle-outline" size={20} color={COLORS.accent} />
                      </View>
                      <View style={styles.updateTextBox}>
                        <Text style={styles.updateTitle}>Rutin v{CURRENT_APP_VERSION}</Text>
                        <Text style={styles.updateSub}>
                          {IS_STORE_BUILD
                            ? (language === 'en' ? 'Updates arrive from the store' : 'Güncellemeler mağazadan gelir')
                            : (language === 'en' ? 'App version' : 'Uygulama sürümü')}
                        </Text>
                      </View>
                      {/* Store builds are updated by the store; checking GitHub there would break store policy. */}
                      {!IS_STORE_BUILD && (
                        <TouchableOpacity
                          style={[styles.checkUpdateBtn, isCompactText && styles.checkUpdateBtnStacked, checkingUpdate && { opacity: 0.6 }]}
                          onPress={() => handleCheckUpdate(true)}
                          disabled={checkingUpdate}
                          activeOpacity={0.7}
                        >
                          <Ionicons name={checkingUpdate ? 'sync' : 'refresh-outline'} size={14} color={COLORS.onAccent} />
                          <Text style={styles.checkUpdateBtnText}>
                            {checkingUpdate
                              ? (language === 'en' ? 'Checking...' : 'Denetleniyor...')
                              : (language === 'en' ? 'Check Updates' : 'Güncellemeleri Denetle')}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>

                    {updateInfo?.updateAvailable && (
                      <View style={styles.updateAlertBox}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Ionicons name="sparkles" size={18} color={COLORS.accent} />
                          <Text style={styles.updateAlertTitle}>
                            {language === 'en' ? `New Version Available: v${updateInfo.latestVersion}` : `Yeni Sürüm Mevcut: v${updateInfo.latestVersion}`}
                          </Text>
                        </View>
                        {!!updateInfo.releaseNotes && (
                          <Text style={styles.updateAlertNotes} numberOfLines={3}>
                            {updateInfo.releaseNotes}
                          </Text>
                        )}
                        <TouchableOpacity
                          style={styles.downloadUpdateBtn}
                          onPress={handleDownloadUpdate}
                          activeOpacity={0.8}
                        >
                          <Ionicons name="cloud-download-outline" size={18} color={COLORS.onAccent} />
                          <Text style={styles.downloadUpdateBtnText}>
                            {language === 'en' ? 'Download & Install Update' : 'İndir ve Güncellemeyi Yükle'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    )}

                    {updateCheckedOnce && !updateInfo?.updateAvailable && !checkingUpdate && (
                      <View style={styles.upToDateRow}>
                        <Ionicons name="checkmark-circle-outline" size={15} color={COLORS.success} />
                        <Text style={styles.upToDateText}>
                          {language === 'en' ? 'Your app is up to date.' : 'Uygulamanız en güncel sürümde.'}
                        </Text>
                      </View>
                    )}
                  </View>
                </>
              )}

              {/* SUB PAGE 1: KULLANICI & HEKİM PROFİLİ */}
              {settingsSubPage === 'profile' && (() => {
                return (
                  <>
                    {/* KULLANICI BİLGİSİ */}
                    <View style={styles.settingGroupHeader}>
                      <Ionicons name="person-circle-outline" size={16} color={COLORS.accent} />
                      <Text style={styles.settingGroupTitle}>{t.profileUserSection}</Text>
                    </View>
                    <View style={styles.settingCard}>
                      <Text style={styles.settingTitle}>{t.userNameLabel}</Text>
                      <Text style={styles.settingSub}>{t.userNameDesc}</Text>
                      <View style={styles.profileInputRow}>
                        <Ionicons name="person-outline" size={16} color={COLORS.accent} style={{ marginRight: 8 }} />
                        <TextInput
                          style={styles.profileInput}
                          value={userName}
                          onChangeText={setUserName}
                          placeholder={t.userNamePlaceholder}
                          placeholderTextColor={COLORS.textMuted}
                          maxLength={32}
                          onBlur={() => syncProfileSettings()}
                        />
                        {userName.trim().length > 0 && (
                          <TouchableOpacity onPress={() => {
                            showToast(language === 'en' ? `Name updated to "${userName}"` : `İsim "${userName}" olarak güncellendi`);
                            syncProfileSettings();
                          }}>
                            <Ionicons name="checkmark-circle" size={18} color={COLORS.accent} />
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>

                    {/* RANDEVULAR VE DOKTOR TAKİBİ */}
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 16, marginBottom: 8, paddingHorizontal: 4 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
                        <Ionicons name="calendar-outline" size={16} color={COLORS.accent} />
                        <Text style={[styles.settingGroupTitle, { flexShrink: 1 }]}>
                          {language === 'en' ? 'APPOINTMENTS & LAB TESTS' : 'RANDEVULAR VE TAHLİLLER'}
                        </Text>
                        {appointments.length > 0 && (
                          <View style={{ backgroundColor: COLORS.accentSoft, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 10 }}>
                            <Text style={{ color: COLORS.accent, fontSize: 11, fontWeight: '700' }}>{appointments.length}</Text>
                          </View>
                        )}
                      </View>
                      <TouchableOpacity
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.accentSoft, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6, borderWidth: 1, borderColor: COLORS.accentBorder }}
                        onPress={() => handleOpenAppointmentEditor()}
                        activeOpacity={0.7}
                      >
                        <Ionicons name="add" size={14} color={COLORS.accent} />
                        <Text style={{ color: COLORS.accent, fontSize: 12, fontWeight: '700' }}>
                          {language === 'en' ? 'Add Appointment' : 'Yeni Randevu Ekle'}
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {/* Bugün Sekmesinde Göster Toggle Card */}
                    <View style={[styles.settingCard, { marginBottom: 12 }]}>
                      <View style={styles.settingRow}>
                        <View style={{ flex: 1, paddingRight: 10 }}>
                          <Text style={styles.settingTitle}>
                            {language === 'en' ? 'Show on Today Tab' : 'Bugün Sekmesinde Göster'}
                          </Text>
                          <Text style={styles.settingSub}>
                            {language === 'en'
                              ? 'Display upcoming appointment card on the main screen'
                              : 'Ana ekranda (Bugün) randevu kartını göster'}
                          </Text>
                        </View>
                        <Switch
                          value={showAppointmentCard}
                          onValueChange={val => {
                            triggerHaptic();
                            setShowAppointmentCard(val);
                            showToast(val
                              ? (language === 'en' ? 'Appointment card enabled' : 'Randevu kartı açıldı')
                              : (language === 'en' ? 'Appointment card hidden' : 'Randevu kartı gizlendi'));
                          }}
                          trackColor={{ true: COLORS.accent, false: COLORS.switchTrackOff }}
                        />
                      </View>
                    </View>

                    {/* Randevu Kartları Listesi */}
                    {appointments.length === 0 ? (
                      <TouchableOpacity
                        style={{
                          backgroundColor: COLORS.surface,
                          borderRadius: 12,
                          padding: 16,
                          marginBottom: 14,
                          borderWidth: 1,
                          borderColor: COLORS.accentBorder,
                          borderStyle: 'dashed',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 8,
                        }}
                        onPress={() => handleOpenAppointmentEditor()}
                        activeOpacity={0.8}
                      >
                        <Ionicons name="calendar-outline" size={28} color={COLORS.accent} />
                        <Text style={{ color: COLORS.text, fontSize: 14, fontWeight: '600' }}>
                          {language === 'en' ? 'No Appointments Added' : 'Kayıtlı Randevu Bulunmuyor'}
                        </Text>
                        <Text style={{ color: COLORS.textSecondary, fontSize: 12, textAlign: 'center' }}>
                          {language === 'en'
                            ? 'Tap here to add doctor appointments and fasting lab reminders.'
                            : 'Doktor randevusu ve aç karnına kan verme hatırlatıcısı eklemek için dokunun.'}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.accent, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6, marginTop: 4 }}>
                          <Ionicons name="add" size={14} color={COLORS.onAccent} />
                          <Text style={{ color: COLORS.onAccent, fontSize: 12, fontWeight: '700' }}>
                            {language === 'en' ? 'Add Appointment' : 'Randevu Ekle'}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    ) : (
                      appointments.map(appt => {
                        const diff = getCalendarDayDiff(today, appt.date);
                        const { text: bText, bg: bBg, fg: bColor } = appointmentDayBadge(diff, language === 'en');

                        return (
                          <View
                            key={appt.id}
                            style={{
                              backgroundColor: appt.completed ? COLORS.bg : COLORS.surface,
                              borderRadius: 12,
                              padding: 14,
                              marginBottom: 12,
                              borderWidth: 1,
                              borderColor: appt.completed ? COLORS.border : COLORS.accentBorder,
                              opacity: appt.completed ? 0.7 : 1,
                            }}
                          >
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                              <View style={{ flex: 1, marginRight: 8 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  {appt.specialty ? (
                                    <View style={{ backgroundColor: COLORS.accentSoft, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }}>
                                      <Text style={{ color: COLORS.accent, fontSize: 11, fontWeight: '700' }}>{appt.specialty}</Text>
                                    </View>
                                  ) : null}
                                  <Text style={{ color: COLORS.text, fontSize: 14, fontWeight: '700' }}>
                                    {appt.doctorName || (language === 'en' ? 'Doctor Appointment' : 'Doktor Randevusu')}
                                  </Text>
                                </View>
                                {appt.hospital ? (
                                  <Text style={{ color: COLORS.textSecondary, fontSize: 12, marginTop: 3 }}>
                                    🏥 {appt.hospital}
                                  </Text>
                                ) : null}
                              </View>
                              <View style={{ backgroundColor: bBg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 }}>
                                <Text style={{ color: bColor, fontSize: 11, fontWeight: '700' }}>{bText}</Text>
                              </View>
                            </View>

                            {/* Tarih ve Saat */}
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 10 }}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}>
                                <Ionicons name="calendar-outline" size={14} color={COLORS.accent} />
                                <Text style={{ color: COLORS.text, fontSize: 13, fontWeight: '600', flexShrink: 1 }}>
                                  {formatLocalizedDate(appt.date, language)}
                                </Text>
                              </View>
                              <View style={{ backgroundColor: COLORS.accentSoft, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, borderWidth: 1, borderColor: COLORS.accentBorder }}>
                                <Text style={{ color: COLORS.accent, fontSize: 11, fontWeight: '700' }}>
                                  ⏰ {appt.time || '13:00'}
                                </Text>
                              </View>
                            </View>

                            {/* Randevu İçi Tahlil / Kan Verme Bölümü */}
                            {appt.hasBloodTest && appt.bloodTestDate ? (
                              <View style={{
                                backgroundColor: COLORS.purpleSoft,
                                borderWidth: 1,
                                borderColor: COLORS.purpleBorder,
                                borderRadius: 8,
                                padding: 10,
                                marginTop: 10,
                              }}>
                                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6, rowGap: 2 }}>
                                  <Ionicons name="flask" size={15} color={COLORS.purple} />
                                  <Text style={{ color: COLORS.purple, fontSize: 12, fontWeight: '700' }}>
                                    {language === 'en' ? 'Fasting Lab Test' : 'Aç Karnına Kan Verme'}
                                  </Text>
                                  <Text style={{ color: COLORS.textSecondary, fontSize: 11 }}>
                                    • {formatLocalizedDate(appt.bloodTestDate, language)} ({appt.bloodTestTime || '08:30'})
                                  </Text>
                                </View>
                                {appt.bloodTestNotes ? (
                                  <Text style={{ color: COLORS.text, fontSize: 11, marginTop: 4, fontStyle: 'italic' }}>
                                    💬 {appt.bloodTestNotes}
                                  </Text>
                                ) : null}
                              </View>
                            ) : null}

                            {/* Notlar */}
                            {appt.notes ? (
                              <Text style={{ color: COLORS.textSecondary, fontSize: 11.5, marginTop: 8 }}>
                                📝 {appt.notes}
                              </Text>
                            ) : null}

                            {/* Kart Aksiyonları: Arama, Düzenle, Tamamla, Sil */}
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 8, marginTop: 12, paddingTop: 8, borderTopWidth: 1, borderTopColor: COLORS.border }}>
                              {appt.phone ? (
                                <TouchableOpacity
                                  style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: COLORS.successSoft, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6 }}
                                  onPress={() => {
                                    triggerHaptic();
                                    const clean = appt.phone?.replace(/[^0-9+]/g, '');
                                    if (clean) Linking.openURL(`tel:${clean}`).catch(() => {});
                                  }}
                                >
                                  <Ionicons name="call" size={13} color={COLORS.success} />
                                  <Text style={{ color: COLORS.success, fontSize: 11, fontWeight: '700' }}>{language === 'en' ? 'Call' : 'Ara'}</Text>
                                </TouchableOpacity>
                              ) : null}

                              <TouchableOpacity
                                style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: COLORS.surface, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6 }}
                                onPress={() => handleOpenAppointmentEditor(appt)}
                              >
                                <Ionicons name="pencil" size={13} color={COLORS.accent} />
                                <Text style={{ color: COLORS.accent, fontSize: 12, fontWeight: '600' }}>{language === 'en' ? 'Edit' : 'Düzenle'}</Text>
                              </TouchableOpacity>

                              <TouchableOpacity
                                style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: appt.completed ? COLORS.surfaceMuted : COLORS.accentSoft, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6 }}
                                onPress={() => handleToggleCompleteAppointment(appt.id)}
                              >
                                <Ionicons name={appt.completed ? 'refresh' : 'checkmark'} size={13} color={appt.completed ? COLORS.textSecondary : COLORS.accent} />
                                <Text style={{ color: appt.completed ? COLORS.textSecondary : COLORS.accent, fontSize: 11, fontWeight: '600' }}>
                                  {appt.completed ? (language === 'en' ? 'Reopen' : 'Tekrar Aç') : (language === 'en' ? 'Complete' : 'Tamamlandı')}
                                </Text>
                              </TouchableOpacity>

                              <TouchableOpacity
                                style={{ padding: 5 }}
                                accessibilityRole="button"
                                accessibilityLabel={language === 'en' ? 'Delete appointment' : 'Randevuyu sil'}
                                onPress={() => handleDeleteAppointment(appt.id)}
                              >
                                <Ionicons name="trash-outline" size={15} color={COLORS.danger} />
                              </TouchableOpacity>
                            </View>
                          </View>
                        );
                      })
                    )}

                    {/* İLAÇ LİSTESİNİ PAYLAŞ */}
                    <View style={{ marginBottom: 30, gap: 10 }}>
                      <TouchableOpacity
                        style={[styles.profileActionBtn, styles.profileShareBtn]}
                        onPress={handleShareMedList}
                        activeOpacity={0.8}
                      >
                        <Ionicons name="share-social-outline" size={18} color={COLORS.accent} />
                        <Text style={styles.profileShareBtnText}>{t.doctorShareMedList}</Text>
                      </TouchableOpacity>

                    </View>
                  </>
                );
              })()}

              {/* SUB PAGE: DİL / LANGUAGE */}
              {settingsSubPage === 'language' && (
                <>
                  <View style={styles.settingGroupHeader}>
                    <Ionicons name="globe-outline" size={16} color={COLORS.accent} />
                    <Text style={styles.settingGroupTitle}>{t.languageTitle.toUpperCase()}</Text>
                  </View>
                  <View style={styles.settingCard}>
                    {/* Türkçe Card */}
                    <TouchableOpacity
                      style={[
                        styles.languageOptionCard,
                        language === 'tr' && styles.languageOptionCardActive,
                      ]}
                      onPress={() => {
                        triggerHaptic();
                        updateLanguage('tr');
                        showToast('Dil Türkçe olarak ayarlandı');
                      }}
                      activeOpacity={0.7}
                    >
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                          <Text style={styles.languageOptionTitle}>Türkçe</Text>
                          <View style={styles.languageDefaultBadge}>
                            <Text style={styles.languageDefaultBadgeText}>
                              {language === 'en' ? 'Default' : 'Varsayılan'}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.languageOptionSub}>
                          {language === 'en' ? 'App interface and notifications displayed in Turkish' : 'Uygulama arayüzü ve bildirimler Türkçe görüntülenir'}
                        </Text>
                      </View>
                      <Ionicons
                        name={language === 'tr' ? 'radio-button-on' : 'radio-button-off'}
                        size={22}
                        color={language === 'tr' ? COLORS.accent : COLORS.textMuted}
                      />
                    </TouchableOpacity>

                    <View style={styles.menuListDivider} />

                    {/* English Card */}
                    <TouchableOpacity
                      style={[
                        styles.languageOptionCard,
                        language === 'en' && styles.languageOptionCardActive,
                      ]}
                      onPress={() => {
                        triggerHaptic();
                        updateLanguage('en');
                        showToast('Language set to English');
                      }}
                      activeOpacity={0.7}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.languageOptionTitle}>English</Text>
                        <Text style={styles.languageOptionSub}>App interface and notifications will be displayed in English</Text>
                      </View>
                      <Ionicons
                        name={language === 'en' ? 'radio-button-on' : 'radio-button-off'}
                        size={22}
                        color={language === 'en' ? COLORS.accent : COLORS.textMuted}
                      />
                    </TouchableOpacity>
                  </View>
                </>
              )}

              {/* SUB PAGE 2: BİLDİRİM VE SES AYARLARI */}
              {settingsSubPage === 'notifications' && (
                <>
                  <View style={styles.settingGroupHeader}>
                    <Ionicons name="notifications-outline" size={16} color={COLORS.accent} />
                    <Text style={styles.settingGroupTitle}>{t.settingsNotifications.toUpperCase()}</Text>
                  </View>
                  <View style={styles.settingCard}>
                    <View style={styles.settingRow}>
                      <View style={styles.settingRowText}>
                        <Text style={styles.settingTitle}>{language === 'en' ? 'Notifications' : 'Bildirimler'}</Text>
                        <Text style={styles.settingSub}>{language === 'en' ? 'System reminders at dose times' : 'Doz zamanında sistem hatırlatıcıları'}</Text>
                      </View>
                      <Switch
                        value={notifications}
                        onValueChange={val => {
                          triggerHaptic();
                          setNotifications(val);
                        }}
                        trackColor={{ true: COLORS.accent, false: COLORS.switchTrackOff }}
                      />
                    </View>

                    <View style={styles.settingDivider} />

                    <View style={styles.settingRow}>
                      <View style={styles.settingRowText}>
                        <Text style={styles.settingTitle}>{language === 'en' ? 'Notification Sound' : 'Bildirim Sesi'}</Text>
                        <Text style={styles.settingSub}>{language === 'en' ? 'Play audible alert for dose reminders' : 'Doz hatırlatıcılarında sesli uyarı çal'}</Text>
                      </View>
                      <Switch
                        value={soundEnabled}
                        onValueChange={val => {
                          triggerHaptic();
                          setSoundEnabled(val);
                          showToast(val ? (language === 'en' ? '🔊 Notification sound turned on' : '🔊 Bildirim sesi açıldı') : (language === 'en' ? '🔕 Notification sound turned off (Silent mode)' : '🔕 Bildirim sesi kapatıldı (Sessiz mod)'));
                        }}
                        trackColor={{ true: COLORS.accent, false: COLORS.switchTrackOff }}
                      />
                    </View>

                    {/* Ses Türü Seçenekleri */}
                    {soundEnabled && (
                      <View style={styles.soundSection}>
                        <View style={styles.soundSectionHeader}>
                          <Text style={styles.soundSectionTitle}>{language === 'en' ? 'SOUND & MELODY TYPE' : 'SES VE MELODİ TÜRÜ'}</Text>
                          <TouchableOpacity
                            style={styles.testSoundHeaderBtn}
                            onPress={() => {
                              triggerHaptic();
                              playTestSound(soundType, soundEnabled, language);
                              showToast(language === 'en' ? '🔊 Playing sound preview...' : '🔊 Bildirim sesi önizlemesi çalınıyor...');
                            }}
                          >
                            <Ionicons name="volume-high-outline" size={13} color={COLORS.accent} />
                            <Text style={styles.testSoundHeaderBtnText}>{language === 'en' ? 'Play Sound' : 'Sesi Dinle'}</Text>
                          </TouchableOpacity>
                        </View>

                        <View style={styles.soundOptionsList}>
                          {/* Three everyday choices; an older pick (gentle, chime, device) stays listed while selected. */}
                          {SOUND_PROFILE_OPTIONS.filter(opt => PRIMARY_SOUND_TYPES.includes(opt.id) || opt.id === soundType).map(opt => {
                            const isSelected = soundType === opt.id;
                            const soundInfo = getSoundProfileInfo(opt.id);
                            return (
                              <TouchableOpacity
                                key={opt.id}
                                style={[styles.soundOptionCard, isSelected && styles.soundOptionCardActive]}
                                onPress={() => {
                                  triggerHaptic();
                                  setSoundType(opt.id);
                                  playTestSound(opt.id, true, language);
                                  showToast(`🎵 ${soundInfo.title} ${language === 'en' ? 'selected' : 'seçildi'}`);
                                }}
                              >
                                <View style={[styles.soundOptionIconCircle, isSelected && styles.soundOptionIconCircleActive]}>
                                  <Ionicons
                                    name={opt.icon as any}
                                    size={18}
                                    color={isSelected ? COLORS.onAccent : COLORS.accent}
                                  />
                                </View>
                                <View style={{ flex: 1, marginLeft: 10 }}>
                                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                    <Text style={[styles.soundOptionTitle, isSelected && styles.soundOptionTitleActive]}>
                                      {soundInfo.title}
                                    </Text>
                                    <View style={[styles.soundOptionBadge, isSelected && styles.soundOptionBadgeActive]}>
                                      <Text style={[styles.soundOptionBadgeText, isSelected && styles.soundOptionBadgeTextActive]}>
                                        {soundInfo.badge}
                                      </Text>
                                    </View>
                                  </View>
                                  <Text style={styles.soundOptionSub}>{soundInfo.description}</Text>
                                </View>
                                <Ionicons
                                  name={isSelected ? 'checkmark-circle' : 'ellipse-outline'}
                                  size={20}
                                  color={isSelected ? COLORS.accent : COLORS.textMuted}
                                />
                              </TouchableOpacity>
                            );
                          })}
                        </View>

                        {/* Cihazdan Özel Bildirim Sesi Seçme / Sistem Ayarları Butonu */}
                        <TouchableOpacity
                          style={styles.deviceSoundActionBtn}
                          activeOpacity={0.8}
                          onPress={async () => {
                            triggerHaptic();
                            const targetChannel = SOUND_CHANNELS[soundType]?.id || 'medication-channel-custom-v2';
                            showToast(language === 'en' ? '📱 Opening device sound settings...' : '📱 Cihaz ses ayarları açılıyor...');
                            await openChannelNotificationSettings(targetChannel);
                          }}
                        >
                          <View style={styles.deviceSoundActionIcon}>
                            <Ionicons name="phone-portrait-outline" size={20} color={COLORS.onAccent} />
                          </View>
                          <View style={{ flex: 1, marginLeft: 12 }}>
                            <Text style={styles.deviceSoundActionTitle}>
                              {language === 'en' ? 'Select Custom Device Sound' : 'Cihazdan Özel Bildirim Sesi Seç'}
                            </Text>
                            <Text style={styles.deviceSoundActionSub}>
                              {language === 'en'
                                ? 'Open Android system screen to select one of your device ringtones'
                                : 'Android sistem ekranını açarak telefonunuzdaki dahili bildirim seslerinden birini seçin'}
                            </Text>
                          </View>
                          <Ionicons name="open-outline" size={18} color={COLORS.accent} />
                        </TouchableOpacity>

                        <View style={styles.deviceSoundTipCard}>
                          <Ionicons name="information-circle-outline" size={16} color={COLORS.accent} style={{ marginTop: 1 }} />
                          <Text style={styles.deviceSoundTipText}>
                            {language === 'en'
                              ? 'Tip: Tap the button above and select "Sound" on the Android screen to assign Samsung, Xiaomi, Pixel, or your own custom ringtone to this channel.'
                              : 'İpucu: Yukarıdaki butona dokunduğunuzda açılan Android ekranında "Ses" (Sound) seçeneğine tıklayarak telefonunuzdaki Samsung, Xiaomi, Pixel veya kendi yüklediğiniz zil seslerinden birini doğrudan bu kanala atayabilirsiniz.'}
                          </Text>
                        </View>
                      </View>
                    )}
                  </View>
                </>
              )}

              {/* SUB PAGE 3: HATIRLATICI & ERTELEME */}
              {settingsSubPage === 'notifications' && (
                <>
                  <View style={styles.settingGroupHeader}>
                    <Ionicons name="time-outline" size={16} color={COLORS.accent} />
                    <Text style={styles.settingGroupTitle}>{t.settingsReminders.toUpperCase()}</Text>
                  </View>
                  <View style={styles.settingCard}>
                    <View>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={styles.settingTitle}>{language === 'en' ? 'Default Snooze Duration' : 'Varsayılan Erteleme Süresi'}</Text>
                        <View style={styles.selectedPillBadge}>
                          <Text style={styles.selectedPillBadgeText}>{snoozeMinutes} {language === 'en' ? 'min' : 'dk'}</Text>
                        </View>
                      </View>
                      <Text style={styles.settingSub}>{language === 'en' ? 'Duration of snooze button in notifications' : 'Bildirimlerdeki erteleme butonunun süresi'}</Text>
                      <View style={styles.chipSelector}>
                        {SNOOZE_OPTIONS.map(mins => (
                          <TouchableOpacity
                            key={mins}
                            style={[styles.choiceChip, snoozeMinutes === mins && styles.choiceChipActive]}
                            onPress={() => {
                              triggerHaptic();
                              setSnoozeMinutes(mins);
                              showToast(language === 'en' ? `Snooze duration set to ${mins} minutes` : `Erteleme süresi ${mins} dakika yapıldı`);
                            }}
                          >
                            <Text style={[styles.choiceChipText, snoozeMinutes === mins && styles.choiceChipTextActive]}>
                              {mins} {language === 'en' ? 'min' : 'dk'}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>

                    <View style={styles.settingDivider} />

                    <View>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={styles.settingTitle}>{language === 'en' ? 'Pre-Reminder (Early Alert)' : 'Ön Bildirim (Erken Uyarı)'}</Text>
                        <View style={styles.selectedPillBadge}>
                          <Text style={styles.selectedPillBadgeText}>
                            {getLeadTimeLabel(leadTimeMinutes)}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.settingSub}>{language === 'en' ? 'Minutes before dose time to send a preparation alert' : 'Doz vaktinden kaç dakika önce hazırlık uyarısı verilsin?'}</Text>
                      <View style={styles.chipSelector}>
                        {LEAD_TIME_OPTIONS.map(opt => (
                          <TouchableOpacity
                            key={opt.value}
                            style={[styles.choiceChip, leadTimeMinutes === opt.value && styles.choiceChipActive]}
                            onPress={() => {
                              triggerHaptic();
                              setLeadTimeMinutes(opt.value);
                              showToast(language === 'en' ? `Pre-reminder: ${getLeadTimeLabel(opt.value)}` : `Ön bildirim: ${opt.label}`);
                            }}
                          >
                            <Text style={[styles.choiceChipText, leadTimeMinutes === opt.value && styles.choiceChipTextActive]}>
                              {getLeadTimeLabel(opt.value)}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>

                    <View style={styles.settingDivider} />

                    {/* 3 Dakikada Bir Tekrar Uyarısı */}
                    <View>
                      <View style={styles.settingRow}>
                        <View style={{ flex: 1, paddingRight: 12 }}>
                          <Text style={styles.settingTitle}>{language === 'en' ? 'Persistent 3-Min Repeat Alert' : '3 Dakikada Bir Tekrar Uyarısı'}</Text>
                          <Text style={styles.settingSub}>
                            {language === 'en'
                              ? 'Sends persistent reminders every 3 minutes until dose is confirmed'
                              : 'İlaç onaylanana (içilene) kadar her 3 dakikada bir ısrarcı bildirim gönderir'}
                          </Text>
                        </View>
                        <Switch
                          value={repeatNagEnabled}
                          onValueChange={val => {
                            triggerHaptic();
                            setRepeatNagEnabled(val);
                            showToast(val ? (language === 'en' ? '3-minute persistent repeat enabled' : '3 dakikada bir ısrarcı bildirim açıldı') : (language === 'en' ? 'Repeat reminders disabled' : 'Tekrar bildirimleri kapatıldı'));
                          }}
                          trackColor={{ true: COLORS.accent, false: COLORS.switchTrackOff }}
                        />
                      </View>

                      {repeatNagEnabled && (
                        <View style={{ marginTop: 10 }}>
                          <Text style={[styles.settingSub, { marginBottom: 6 }]}>{language === 'en' ? 'Maximum Repeat Count:' : 'Maksimum Tekrar Sayısı:'}</Text>
                          <View style={styles.chipSelector}>
                            {[
                              { count: 3, label: language === 'en' ? '3 Repeats (9 min)' : '3 Tekrar (9 dk)' },
                              { count: 5, label: language === 'en' ? '5 Repeats (15 min)' : '5 Tekrar (15 dk)' },
                              { count: 10, label: language === 'en' ? '10 Repeats (30 min)' : '10 Tekrar (30 dk)' },
                            ].map(opt => (
                              <TouchableOpacity
                                key={opt.count}
                                style={[styles.choiceChip, repeatNagCount === opt.count && styles.choiceChipActive]}
                                onPress={() => {
                                  triggerHaptic();
                                  setRepeatNagCount(opt.count);
                                  showToast(language === 'en' ? `Repeat alert: ${opt.label}` : `Tekrar uyarısı: ${opt.label}`);
                                }}
                              >
                                <Text style={[styles.choiceChipText, repeatNagCount === opt.count && styles.choiceChipTextActive]}>
                                  {opt.label}
                                </Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                        </View>
                      )}
                    </View>
                  </View>
                </>
              )}

              {/* SUB PAGE 4: CİHAZ GÜVENİLİRLİĞİ & ALARM KORUMASI */}
              {settingsSubPage === 'reliability' && (
                <>
                  <View style={styles.settingGroupHeader}>
                    <Ionicons name="shield-checkmark-outline" size={16} color={COLORS.accent} />
                    <Text style={styles.settingGroupTitle}>{t.settingsReliability.toUpperCase()}</Text>
                  </View>
                  <View style={styles.settingCard}>
                    {/* The app cannot read these permissions, so it only opens the right screen instead of
                        showing switches that would pretend to know their state. */}
                    {Platform.OS === 'android' && (
                      <>
                        <Text style={[styles.settingSub, { marginBottom: 12 }]}>{t.reliabilityIntro}</Text>
                        {[
                          { icon: 'battery-charging' as const, title: t.reliabilityBatteryTitle, desc: t.reliabilityBatteryDesc, open: () => openBatteryOptimizationSettings(!IS_STORE_BUILD) },
                          { icon: 'alarm' as const, title: t.reliabilityExactTitle, desc: t.reliabilityExactDesc, open: openExactAlarmSettings },
                          { icon: 'hardware-chip-outline' as const, title: t.reliabilityVendorTitle,
                            desc: NEEDS_APP_LAUNCH_SETUP ? t.reliabilityVendorDescHonor : t.reliabilityVendorDesc,
                            open: openAutoStartSettings },
                        ].map((item, index) => (
                          <React.Fragment key={item.title}>
                            {index > 0 && <View style={styles.settingDivider} />}
                            <View style={styles.reliabilityItem}>
                              <View style={styles.reliabilityItemIconWrap}>
                                <Ionicons name={item.icon} size={18} color={COLORS.accent} />
                              </View>
                              <View style={{ flex: 1, marginLeft: 10, marginRight: 8 }}>
                                <Text style={styles.settingTitle}>{item.title}</Text>
                                <Text style={styles.settingSub}>{item.desc}</Text>
                              </View>
                              <TouchableOpacity
                                style={styles.reliabilityActionBtn}
                                accessibilityLabel={`${item.title}: ${t.reliabilityOpenSettings}`}
                                onPress={async () => {
                                  triggerHaptic();
                                  if (await item.open()) showToast(t.reliabilityOpened);
                                }}
                              >
                                <Text style={styles.reliabilityActionBtnText}>{t.reliabilityOpenSettings}</Text>
                              </TouchableOpacity>
                            </View>
                          </React.Fragment>
                        ))}
                      </>
                    )}
                    <TouchableOpacity
                      style={styles.reliabilityTestBtn}
                      onPress={() => {
                        triggerHaptic();
                        showToast(t.reliabilityTestToast);
                        scheduleTestNotification(
                          privateMode,
                          doses[0],
                          { soundEnabled, soundType, hideDoseAmount, repeatNagEnabled, lang: language }
                        );
                      }}
                    >
                      <Ionicons name="flash" size={18} color={COLORS.onAccent} />
                      <Text style={styles.reliabilityTestBtnText}>{t.reliabilityTestButton}</Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}

              {/* SUB PAGE 5: STOK VE ENVANTER */}
              {settingsSubPage === 'stock' && (
                <>
                  <View style={styles.settingGroupHeader}>
                    <Ionicons name="cube-outline" size={16} color={COLORS.accent} />
                    <Text style={styles.settingGroupTitle}>{t.settingsStock.toUpperCase()}</Text>
                  </View>
                  <View style={styles.settingCard}>
                    <View>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={styles.settingTitle}>{language === 'en' ? 'Default Low Stock Alert Threshold' : 'Varsayılan Kritik Stok Eşiği'}</Text>
                        <View style={styles.selectedPillBadge}>
                          <Text style={styles.selectedPillBadgeText}>{defaultStockThreshold} {language === 'en' ? 'Doses' : 'Doz'}</Text>
                        </View>
                      </View>
                      <Text style={styles.settingSub}>
                        {language === 'en' ? 'Low stock alert is shown when medication count falls below this threshold' : 'İlaç miktarı bu sayının altına inince eczane uyarısı verilir'}
                      </Text>
                      <StockThresholdSlider
                        value={defaultStockThreshold}
                        onChange={setDefaultStockThreshold}
                        language={language}
                        onHaptic={triggerHaptic}
                      />
                    </View>

                    <View style={styles.settingDivider} />

                    <View style={styles.settingRow}>
                      <View style={styles.settingRowText}>
                        <Text style={styles.settingTitle}>{language === 'en' ? 'Low Stock Notification' : 'Kritik Stok Bildirimi'}</Text>
                        <Text style={styles.settingSub}>{language === 'en' ? 'Show device notification when stock runs low' : 'İlaç azaldığında cihaz uyarısı göster'}</Text>
                      </View>
                      <Switch
                        value={stockAlertsEnabled}
                        onValueChange={val => {
                          triggerHaptic();
                          setStockAlertsEnabled(val);
                          showToast(val ? (language === 'en' ? 'Stock alerts enabled' : 'Stok uyarıları açıldı') : (language === 'en' ? 'Stock alerts disabled' : 'Stok uyarıları kapatıldı'));
                        }}
                        trackColor={{ true: COLORS.accent, false: COLORS.switchTrackOff }}
                      />
                    </View>
                  </View>
                </>
              )}

              {/* SUB PAGE 6: GİZLİLİK VE KİLİT EKRANI */}
              {settingsSubPage === 'experience' && (
                <>
                  <View style={styles.settingGroupHeader}>
                    <Ionicons name="shield-checkmark-outline" size={16} color={COLORS.accent} />
                    <Text style={styles.settingGroupTitle}>{t.settingsPrivacy.toUpperCase()}</Text>
                  </View>
                  <View style={styles.settingCard}>
                    <View style={styles.settingRow}>
                      <View style={styles.settingRowText}>
                        <Text style={styles.settingTitle}>{language === 'en' ? 'Hide Medication Name' : 'İlaç Adını Gizle'}</Text>
                        <Text style={styles.settingSub}>{language === 'en' ? 'Hide medication name on lock screen notifications' : 'Kilit ekranında ilacın adını sakla'}</Text>
                      </View>
                      <Switch
                        value={privateMode}
                        onValueChange={val => {
                          triggerHaptic();
                          setPrivateMode(val);
                        }}
                        trackColor={{ true: COLORS.accent, false: COLORS.switchTrackOff }}
                      />
                    </View>

                    <View style={styles.settingDivider} />

                    <View style={styles.settingRow}>
                      <View style={styles.settingRowText}>
                        <Text style={styles.settingTitle}>{language === 'en' ? 'Hide Dose Amount' : 'Doz Miktarını Gizle'}</Text>
                        <Text style={styles.settingSub}>{language === 'en' ? 'Hide quantity/unit details on lock screen' : 'Kilit ekranında kaç tablet/damla olduğu bilgisini sakla'}</Text>
                      </View>
                      <Switch
                        value={hideDoseAmount}
                        onValueChange={val => {
                          triggerHaptic();
                          setHideDoseAmount(val);
                        }}
                        trackColor={{ true: COLORS.accent, false: COLORS.switchTrackOff }}
                      />
                    </View>

                    {/* Lockscreen Preview */}
                    <View style={styles.notifPreviewCard}>
                      <View style={styles.notifPreviewHeaderRow}>
                        <Text style={styles.notifPreviewTag}>{language === 'en' ? 'LOCK SCREEN NOTIFICATION PREVIEW' : 'KİLİT EKRANI BİLDİRİM ÖNİZLEMESİ'}</Text>
                        <View style={styles.previewSoundBadge}>
                          <Ionicons
                            name={soundEnabled && soundType !== 'silent' ? 'volume-medium' : 'volume-mute'}
                            size={12}
                            color={soundEnabled && soundType !== 'silent' ? COLORS.accent : COLORS.textSecondary}
                          />
                          <Text style={styles.previewSoundBadgeText}>
                            {soundEnabled && soundType !== 'silent'
                              ? (soundType === 'alarm'
                                  ? (language === 'en' ? 'Alarm Tone' : 'Alarm Sesi')
                                  : soundType === 'gentle'
                                  ? (language === 'en' ? 'Gentle Tone' : 'Kibar Ton')
                                  : soundType === 'chime'
                                  ? (language === 'en' ? 'Crystal Chime' : 'Kristal Zil')
                                  : soundType === 'system_custom'
                                  ? (language === 'en' ? 'Device Sound' : 'Cihaz Sesi')
                                  : (language === 'en' ? 'System Sound' : 'Sistem Sesi'))
                              : (language === 'en' ? 'Silent' : 'Sessiz')}
                          </Text>
                        </View>
                      </View>
                      {(() => {
                        const sampleDose = doses[0] ?? {
                          id: 999,
                          name: language === 'en' ? 'Sample Medication' : 'Örnek İlaç',
                          amount: '1 tablet',
                          time: '09:00',
                          mealCondition: 'tok',
                          instructions: language === 'en' ? 'Take according to directions.' : 'Kullanım talimatına göre alınız.',
                          stock: 30,
                          stockThreshold: 5,
                          form: 'tablet',
                        };
                        const previewContent = buildNotificationContent(sampleDose, {
                          privateMode,
                          hideDoseAmount,
                          isRepeat: false,
                          lang: language,
                        });
                        return (
                          <View style={styles.notifPreviewContent}>
                            <View style={styles.notifPreviewIconCircle}>
                              <Ionicons name="notifications" size={18} color={COLORS.accent} />
                            </View>
                            <View style={{ flex: 1, marginLeft: 12 }}>
                              <Text style={styles.notifPreviewTitle}>
                                {notifications ? previewContent.title : (language === 'en' ? 'Reminders Off' : 'Hatırlatıcılar Kapalı')}
                              </Text>
                              <Text style={styles.notifPreviewBody}>
                                {notifications ? previewContent.body : (language === 'en' ? 'Dose notifications are currently turned off.' : 'Doz bildirimleri kapalı durumdadır.')}
                              </Text>
                              {notifications && repeatNagEnabled && (
                                <View style={styles.notifRepeatNagBadge}>
                                  <Ionicons name="repeat" size={12} color={COLORS.accent} />
                                  <Text style={styles.notifRepeatNagBadgeText}>
                                    {language === 'en'
                                      ? `Repeats every 3 min until confirmed (${repeatNagCount} repeats)`
                                      : `Onaylanmazsa her 3 dk tekrarlanır (${repeatNagCount} tekrar)`}
                                  </Text>
                                </View>
                              )}
                            </View>
                          </View>
                        );
                      })()}
                    </View>

                    {/* Test Notification Trigger */}
                    <TouchableOpacity
                      style={styles.testNotificationBtn}
                      onPress={() => {
                        triggerHaptic();
                        showToast(language === 'en' ? '🔔 Test notification scheduled! It will arrive in 3 seconds.' : '🔔 Test bildirimi zamanlandı! 3 saniye sonra bildirim inecek.');
                        scheduleTestNotification(
                          privateMode,
                          doses[0],
                          { soundEnabled, soundType, hideDoseAmount, repeatNagEnabled, lang: language }
                        );
                      }}
                    >
                      <Ionicons name="paper-plane-outline" size={18} color={COLORS.onAccent} />
                      <Text style={styles.testNotificationBtnText}>{language === 'en' ? 'Send Test Notification in 3s' : '3 Sn Sonra Test Bildirimi Gönder'}</Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}

              {/* SUB PAGE 7: UYGULAMA DENEYİMİ */}
              {settingsSubPage === 'experience' && (
                <>
                  <View style={styles.settingGroupHeader}>
                    <Ionicons name="sparkles-outline" size={16} color={COLORS.accent} />
                    <Text style={styles.settingGroupTitle}>{t.settingsExperienceSection.toLocaleUpperCase(language === 'en' ? 'en-US' : 'tr-TR')}</Text>
                  </View>
                  <View style={styles.settingCard}>
                    <View style={styles.settingRow}>
                      <View style={styles.settingRowText}>
                        <Text style={styles.settingTitle}>{t.autoCollapseTitle}</Text>
                        <Text style={styles.settingSub}>{t.autoCollapseDesc}</Text>
                      </View>
                      <Switch
                        value={autoCollapseTaken}
                        onValueChange={val => {
                          triggerHaptic();
                          setAutoCollapseTaken(val);
                        }}
                        trackColor={{ true: COLORS.accent, false: COLORS.switchTrackOff }}
                      />
                    </View>

                    <View style={styles.settingDivider} />

                    <View style={styles.settingRow}>
                      <View style={styles.settingRowText}>
                        <Text style={styles.settingTitle}>{language === 'en' ? 'Vibrate on Tap' : 'Dokununca Titreşim'}</Text>
                        <Text style={styles.settingSub}>{language === 'en' ? 'A light vibration when you press buttons' : 'Düğmelere basınca hafif titreşim'}</Text>
                      </View>
                      <Switch
                        value={hapticsEnabled}
                        onValueChange={val => {
                          if (val) {
                            try { Vibration.vibrate(40); } catch {}
                          }
                          setHapticsEnabled(val);
                          showToast(val
                            ? (language === 'en' ? 'Haptic feedback enabled' : 'Titreşimli geri bildirim açıldı')
                            : (language === 'en' ? 'Haptic feedback disabled' : 'Titreşim kapatıldı'));
                        }}
                        trackColor={{ true: COLORS.accent, false: COLORS.switchTrackOff }}
                      />
                    </View>

                    <View style={styles.settingDivider} />

                    <View style={styles.settingRow}>
                      <View style={{ flex: 1, paddingRight: 10 }}>
                        <Text style={styles.settingTitle}>
                          {language === 'en' ? 'Upcoming Appointments Card' : 'Yaklaşan Randevu Kartı'}
                        </Text>
                        <Text style={styles.settingSub}>
                          {language === 'en'
                            ? 'Show upcoming appointment reminders on Today tab'
                            : 'Bugün sekmesinde yaklaşan randevu kartını göster'}
                        </Text>
                      </View>
                      <Switch
                        value={showAppointmentCard}
                        onValueChange={val => {
                          triggerHaptic();
                          setShowAppointmentCard(val);
                          showToast(val
                            ? (language === 'en' ? 'Appointment card enabled' : 'Randevu kartı açıldı')
                            : (language === 'en' ? 'Appointment card hidden' : 'Randevu kartı gizlendi'));
                        }}
                        trackColor={{ true: COLORS.accent, false: COLORS.switchTrackOff }}
                      />
                    </View>
                  </View>
                </>
              )}

              {/* SUB PAGE 8: SENKRONİZASYON & YEDEKLEME */}
              {settingsSubPage === 'sync' && (
                <>
                  {CLOUD_SYNC_AVAILABLE && (
                    <>
                    <View style={styles.settingGroupHeader}>
                      <Ionicons name="cloud-upload-outline" size={16} color={COLORS.info} />
                      <Text style={[styles.settingGroupTitle, { color: COLORS.info }]}>
                        {language === 'en' ? 'CLOUD SYNCHRONIZATION' : 'BULUT EŞİTLEME (SENKRONİZASYON)'}
                      </Text>
                    </View>

                    <View style={styles.settingCard}>
                      <View style={styles.settingRow}>
                        <View style={{ flex: 1, paddingRight: 10 }}>
                          <Text style={styles.settingTitle}>{t.cloudSyncTitle}</Text>
                          <Text style={styles.settingSub}>{cloudSyncEnabled ? t.cloudSyncOnDesc : t.cloudSyncOffDesc}</Text>
                        </View>
                        <Switch
                          value={cloudSyncEnabled}
                          onValueChange={handleCloudSyncToggle}
                          accessibilityLabel={t.cloudSyncTitle}
                          trackColor={{ true: COLORS.accent, false: COLORS.switchTrackOff }}
                        />
                      </View>
                    </View>
                    </>
                  )}

                  {cloudActive ? (
                    <>

                    <View style={styles.syncCard}>
                      <View style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        backgroundColor: COLORS.bg,
                        paddingHorizontal: 10,
                        paddingVertical: 7,
                        borderRadius: 8,
                        marginBottom: 10,
                        borderWidth: 1,
                        borderColor: COLORS.border,
                        gap: 8
                      }}>
                        <Ionicons name="cloud-done-outline" size={15} color={COLORS.info} />
                        <Text style={{ color: COLORS.textSecondary, fontSize: 11, flex: 1 }}>
                          {language === 'en' ? 'Server: ' : 'Sunucu: '}
                          <Text style={{ color: COLORS.info, fontWeight: '700' }}>Rutin Cloud (Cloudflare & Turso)</Text>
                        </Text>
                      </View>

                      <Text style={styles.syncCardDesc}>
                        {language === 'en'
                          ? 'Synchronize your data bi-directionally (Smart Merge) and securely across your devices.'
                          : 'Verilerinizi cihazlarınız arasında çift yönlü ve güvenli (Smart Merge) senkronize edin.'}
                      </Text>

                      {session ? (
                        <View>
                          <Text style={styles.syncCardDesc}>{t.syncConnectedAccount}: <Text style={{ color: COLORS.success, fontWeight: '700' }}>{session.user.name}</Text></Text>
                        
                          <View style={{ backgroundColor: COLORS.bg, padding: 10, borderRadius: 8, marginVertical: 6, borderWidth: 1, borderColor: COLORS.border }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                              <Text style={{ color: COLORS.textSecondary, fontSize: 12, flexShrink: 1 }}>
                                ✉️ {t.syncEmailLabel}: <Text style={{ color: session.user.email ? COLORS.info : COLORS.textMuted, fontWeight: '600' }}>{session.user.email || (language === 'en' ? 'Not set' : 'Belirtilmedi')}</Text>
                              </Text>
                              <TouchableOpacity
                                onPress={() => {
                                  setAuthEmail(session.user.email || '');
                                  setEditingEmail(!editingEmail);
                                }}
                                style={{ paddingHorizontal: 8, paddingVertical: 4 }}
                              >
                                <Text style={{ color: COLORS.info, fontSize: 11, fontWeight: '700' }}>
                                  {editingEmail ? t.cancel : (session.user.email ? (language === 'en' ? 'Edit' : 'Değiştir') : (language === 'en' ? '+ Add' : '+ Ekle'))}
                                </Text>
                              </TouchableOpacity>
                            </View>
                            {editingEmail && (
                              <View style={{ marginTop: 8, gap: 6 }}>
                                <TextInput
                                  style={[styles.textInput, { minHeight: 38, paddingVertical: 8, fontSize: 12 }]}
                                  value={authEmail}
                                  onChangeText={setAuthEmail}
                                  placeholder={t.syncEmailPlaceholder}
                                  placeholderTextColor={COLORS.textMuted}
                                  autoCapitalize="none"
                                  keyboardType="email-address"
                                  autoCorrect={false}
                                />
                                <TouchableOpacity
                                  style={[styles.syncPrimaryBtn, { minHeight: 36, marginTop: 4 }]}
                                  onPress={handleUpdateEmail}
                                  disabled={authBusy || !authEmail.trim()}
                                >
                                  <Text style={[styles.syncPrimaryBtnText, { fontSize: 12 }]}>
                                    {authBusy ? '...' : t.syncUpdateEmail}
                                  </Text>
                                </TouchableOpacity>
                              </View>
                            )}
                          </View>
                        
                          {activeSyncCode && (
                            <View style={{ backgroundColor: COLORS.bg, padding: 12, borderRadius: 8, marginVertical: 10, borderWidth: 1, borderColor: COLORS.border }}>
                              <Text style={{ color: COLORS.accent, fontSize: 12, fontWeight: '700', marginBottom: 6 }}>
                                {language === 'en' ? '📱 SYNC CODE FOR 2ND DEVICE:' : '📱 2. CİHAZ İÇİN EŞİTLEME KODUNUZ:'}
                              </Text>
                              <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.bg, padding: 8, borderRadius: 6, gap: 8 }}>
                                <Text selectable style={{ color: COLORS.text, fontSize: 11, flex: 1 }}>
                                  {activeSyncCode}
                                </Text>
                                <TouchableOpacity
                                  style={{ backgroundColor: COLORS.info, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 4 }}
                                  onPress={() => Share.share({ message: language === 'en' ? `Reminder Sync Code: ${activeSyncCode}` : `Reminder Eşitleme Kodu: ${activeSyncCode}` })}
                                >
                                  <Text style={{ color: COLORS.onAccent, fontSize: 11, fontWeight: '700' }}>{t.share}</Text>
                                </TouchableOpacity>
                              </View>
                              <Text style={{ color: COLORS.textMuted, fontSize: 11, marginTop: 6 }}>
                                {language === 'en'
                                  ? 'Enter this code on your second phone to link to the same account instantly.'
                                  : 'İkinci telefonunuza bu kodu girerek aynı hesaba anında bağlayabilirsiniz.'}
                              </Text>
                            </View>
                          )}

                          <TouchableOpacity style={styles.syncSecondaryBtn} onPress={handleLogout} disabled={authBusy || syncStatus === 'syncing'}>
                            <Text style={styles.syncSecondaryBtnText}>{t.syncDisconnect}</Text>
                          </TouchableOpacity>
                        </View>
                      ) : recoveryMode ? (
                        <View style={{ gap: 8 }}>
                          <Text style={styles.inputLabel}>{t.syncRecoveryKeyLabel}</Text>
                          <TextInput
                            style={styles.textInput}
                            value={recoveryKey}
                            onChangeText={setRecoveryKey}
                            placeholder={t.syncRecoveryKeyPlaceholder}
                            placeholderTextColor={COLORS.textMuted}
                            autoCapitalize="characters"
                            autoCorrect={false}
                          />
                          <View style={{ flexDirection: 'row', gap: 8 }}>
                            <TouchableOpacity
                              style={[styles.syncPrimaryBtn, { flex: 1 }]}
                              onPress={handleRecover}
                              disabled={authBusy || !recoveryKey.trim()}
                            >
                              <Text style={styles.syncPrimaryBtnText}>
                                {authBusy ? (language === 'en' ? 'Recovering…' : 'Kurtarılıyor…') : t.syncRecoverBtn}
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={styles.syncSecondaryBtn}
                              onPress={() => { setRecoveryMode(false); setRecoveryKey(''); }}
                              disabled={authBusy}
                            >
                              <Text style={styles.syncSecondaryBtnText}>{t.cancel}</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      ) : (
                        <View>
                          <View style={{ backgroundColor: COLORS.surface, padding: 14, borderRadius: 10, borderWidth: 1, borderColor: COLORS.info, marginBottom: 12 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                              <Ionicons name="sparkles" size={16} color={COLORS.info} style={{ marginRight: 6 }} />
                              <Text style={{ color: COLORS.info, fontSize: 13, fontWeight: '700' }}>
                                {language === 'en' ? 'INITIAL SETUP (DEVICE 1)' : 'İLK KURULUM (1. CİHAZ)'}
                              </Text>
                            </View>
                            <Text style={{ color: COLORS.textSecondary, fontSize: 12, marginBottom: 10 }}>
                              {language === 'en'
                                ? 'Enter your email (optional) and generate a new sync code.'
                                : 'E-posta adresinizi girin ve yeni bir eşitleme kodu oluşturarak başlayın.'}
                            </Text>
                            <View style={{ marginBottom: 10 }}>
                              <Text style={[styles.inputLabel, { fontSize: 11, marginBottom: 4 }]}>{t.syncEmailLabel}</Text>
                              <TextInput
                                style={[styles.textInput, { minHeight: 40, paddingVertical: 8, fontSize: 12 }]}
                                value={authEmail}
                                onChangeText={setAuthEmail}
                                placeholder={t.syncEmailPlaceholder}
                                placeholderTextColor={COLORS.textMuted}
                                autoCapitalize="none"
                                keyboardType="email-address"
                                autoCorrect={false}
                              />
                            </View>
                            <TouchableOpacity
                              style={[styles.syncPrimaryBtn, { marginTop: 0 }]}
                              onPress={handleRegister}
                              disabled={authBusy}
                            >
                              <Ionicons name="key-outline" size={16} color={COLORS.onAccent} />
                              <Text style={styles.syncPrimaryBtnText}>
                                {authBusy
                                  ? (language === 'en' ? 'Creating…' : 'Oluşturuluyor…')
                                  : (language === 'en' ? '✨ Generate New Sync Code' : '✨ Yeni Eşitleme Kodu Oluştur')}
                              </Text>
                            </TouchableOpacity>
                          </View>

                          <View style={{ flexDirection: 'row', alignItems: 'center', marginVertical: 10 }}>
                            <View style={{ flex: 1, height: 1, backgroundColor: COLORS.surfaceMuted }} />
                            <Text style={{ color: COLORS.textMuted, fontSize: 11, fontWeight: '700', marginHorizontal: 10 }}>
                              {language === 'en' ? 'OR CONNECT 2ND DEVICE' : 'VEYA 2. CİHAZI BAĞLA'}
                            </Text>
                            <View style={{ flex: 1, height: 1, backgroundColor: COLORS.surfaceMuted }} />
                          </View>

                          <View style={{ gap: 8 }}>
                            <Text style={styles.inputLabel}>{t.syncCodeLabel}</Text>
                            <TextInput
                              style={styles.textInput}
                              value={syncCode}
                              onChangeText={setSyncCode}
                              placeholder={language === 'en' ? 'Enter code from 1st device here' : '1. cihazdaki kodu buraya girin'}
                              placeholderTextColor={COLORS.textMuted}
                              autoCapitalize="none"
                              autoCorrect={false}
                              secureTextEntry
                            />
                            <TouchableOpacity
                              style={styles.syncPrimaryBtn}
                              onPress={handleLogin}
                              disabled={authBusy || !syncCode.trim()}
                            >
                              <Text style={styles.syncPrimaryBtnText}>
                                {authBusy ? (language === 'en' ? 'Connecting…' : 'Bağlanıyor…') : t.syncConnectBtn}
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={{ paddingVertical: 6 }}
                              onPress={() => setRecoveryMode(true)}
                              disabled={authBusy}
                            >
                              <Text style={{ color: COLORS.info, fontSize: 13, fontWeight: '500' }}>🔑 {t.syncForgotCode}</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      )}

                      {recoveredCredentials && (
                        <View style={{
                          backgroundColor: COLORS.surface,
                          borderColor: COLORS.info,
                          borderWidth: 1,
                          borderRadius: 8,
                          padding: 12,
                          marginTop: 12
                        }}>
                          <Text style={{ color: COLORS.info, fontSize: 15, fontWeight: '700', marginBottom: 4 }}>
                            {t.syncNewCredentialsTitle}
                          </Text>
                          <Text style={{ color: COLORS.textSecondary, fontSize: 12, marginBottom: 10 }}>
                            {t.syncNewCredentialsWarning}
                          </Text>
                          <View style={{ marginBottom: 8 }}>
                            <Text style={{ color: COLORS.accent, fontSize: 12, fontWeight: '600', marginBottom: 2 }}>
                              {t.syncNewSyncCode}
                            </Text>
                            <View style={{
                              backgroundColor: COLORS.bg,
                              padding: 8,
                              borderRadius: 6,
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'space-between'
                            }}>
                              <Text selectable style={{ color: COLORS.text, fontSize: 11, flex: 1, marginRight: 8 }}>
                                {recoveredCredentials.syncCode}
                              </Text>
                              <TouchableOpacity
                                style={{ backgroundColor: COLORS.info, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4 }}
                                onPress={() => {
                                  Share.share({
                                    message: language === 'en'
                                      ? `Sync Code: ${recoveredCredentials.syncCode}`
                                      : `Eşitleme Kodu: ${recoveredCredentials.syncCode}`
                                  });
                                }}
                              >
                                <Text style={{ color: COLORS.onAccent, fontSize: 11, fontWeight: '700' }}>{t.share}</Text>
                              </TouchableOpacity>
                            </View>
                          </View>
                          <View style={{ marginBottom: 12 }}>
                            <Text style={{ color: COLORS.accent, fontSize: 12, fontWeight: '600', marginBottom: 2 }}>
                              {t.syncNewRecoveryKey}
                            </Text>
                            <View style={{
                              backgroundColor: COLORS.bg,
                              padding: 8,
                              borderRadius: 6,
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'space-between'
                            }}>
                              <Text selectable style={{ color: COLORS.text, fontSize: 11, letterSpacing: 1, flex: 1, marginRight: 8 }}>
                                {recoveredCredentials.recoveryKey}
                              </Text>
                              <TouchableOpacity
                                style={{ backgroundColor: COLORS.info, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4 }}
                                onPress={() => {
                                  Share.share({
                                    message: language === 'en'
                                      ? `Recovery Key: ${recoveredCredentials.recoveryKey}`
                                      : `Kurtarma Anahtarı: ${recoveredCredentials.recoveryKey}`
                                  });
                                }}
                              >
                                <Text style={{ color: COLORS.onAccent, fontSize: 11, fontWeight: '700' }}>{t.share}</Text>
                              </TouchableOpacity>
                            </View>
                          </View>
                          <TouchableOpacity
                            style={[styles.syncPrimaryBtn, { marginTop: 0 }]}
                            onPress={() => setRecoveredCredentials(null)}
                          >
                            <Text style={styles.syncPrimaryBtnText}>{language === 'en' ? 'Done' : 'Tamam'}</Text>
                          </TouchableOpacity>
                        </View>
                      )}

                      {/* Status Badge */}
                      {syncStatusMsg ? (
                        <View style={[
                          styles.syncStatusBadge,
                          syncStatus === 'connected' ? styles.syncStatusSuccess :
                          syncStatus === 'error' ? styles.syncStatusError : styles.syncStatusNeutral
                        ]}>
                          <Ionicons
                            name={syncStatus === 'connected' ? 'checkmark-circle' : syncStatus === 'error' ? 'alert-circle' : 'information-circle'}
                            size={16}
                            color={syncStatus === 'connected' ? COLORS.success : syncStatus === 'error' ? COLORS.danger : COLORS.info}
                          />
                          <Text style={[
                            styles.syncStatusText,
                            { color: syncStatus === 'connected' ? COLORS.success : syncStatus === 'error' ? COLORS.danger : COLORS.info }
                          ]}>
                            {syncStatusMsg}
                          </Text>
                        </View>
                      ) : null}

                      {/* Buttons: Test & Sync */}
                      <View style={styles.syncActionsRow}>
                        <TouchableOpacity
                          style={styles.syncSecondaryBtn}
                          onPress={handleTestConnection}
                          disabled={authBusy || syncStatus === 'testing' || syncStatus === 'syncing'}
                        >
                          <Ionicons name="wifi-outline" size={16} color={COLORS.accent} />
                          <Text style={styles.syncSecondaryBtnText}>
                            {syncStatus === 'testing'
                              ? (language === 'en' ? 'Connecting...' : 'Bağlanıyor...')
                              : (language === 'en' ? 'Test Connection' : 'Bağlantıyı Test Et')}
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.syncPrimaryBtn}
                          onPress={handleSyncNow}
                          disabled={!session || authBusy || syncStatus === 'testing' || syncStatus === 'syncing'}
                        >
                          <Ionicons name="sync-outline" size={16} color={COLORS.onAccent} />
                          <Text style={styles.syncPrimaryBtnText}>
                            {syncStatus === 'syncing'
                              ? (language === 'en' ? 'Syncing...' : 'Eşitleniyor...')
                              : (language === 'en' ? 'Sync Now' : 'Şimdi Eşitle')}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>

                    <View style={styles.settingGroupHeader}>
                      <Ionicons name="options-outline" size={16} color={COLORS.accent} />
                      <Text style={styles.settingGroupTitle}>
                        {language === 'en' ? 'AUTO SYNC' : 'OTOMATİK EŞİTLEME'}
                      </Text>
                    </View>

                    <View style={styles.settingCard}>
                      <View style={styles.settingRow}>
                        <View style={{ flex: 1, paddingRight: 10 }}>
                          <Text style={styles.settingTitle}>
                            {language === 'en' ? 'Automatic Synchronization' : 'Otomatik Senkronizasyon'}
                          </Text>
                          <Text style={styles.settingSub}>
                            {autoSync
                              ? (language === 'en'
                                  ? 'Syncs automatically on dose changes, app open, and set intervals'
                                  : 'İlaç durumu değiştiğinde, uygulama açıldığında ve seçilen aralıklarla otomatik eşitlenir')
                              : (language === 'en'
                                  ? 'Enable to keep your devices in sync automatically'
                                  : 'Cihazlarınızı otomatik olarak güncel tutmak için açın')}
                          </Text>
                        </View>
                        <Switch
                          value={autoSync}
                          onValueChange={val => {
                            triggerHaptic();
                            setAutoSync(val);
                            if (!val && syncDebounceTimerRef.current) {
                              clearTimeout(syncDebounceTimerRef.current);
                            }
                            showToast(val
                              ? (language === 'en' ? 'Automatic sync enabled' : 'Otomatik eşitleme açıldı')
                              : (language === 'en' ? 'Automatic sync disabled' : 'Otomatik eşitleme kapatıldı'));
                            if (val && session) {
                              syncWithServer(session, false).catch(() => {});
                            }
                          }}
                          trackColor={{ true: COLORS.accent, false: COLORS.switchTrackOff }}
                        />
                      </View>

                      {autoSync && (
                        <>
                          <View style={styles.settingDivider} />

                          <View>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                              <Text style={styles.settingTitle}>
                                {language === 'en' ? 'Sync Interval' : 'Eşitleme Aralığı'}
                              </Text>
                              <View style={styles.selectedPillBadge}>
                                <Text style={styles.selectedPillBadgeText}>
                                  {syncIntervalMin} {language === 'en' ? 'min' : 'dk'}
                                </Text>
                              </View>
                            </View>
                            <Text style={styles.settingSub}>
                              {language === 'en'
                                ? 'How often to sync with server in the background'
                                : 'Arka planda sunucu ile ne sıklıkla eşitlensin?'}
                            </Text>

                            {/* Quick Chips */}
                            <View style={styles.chipSelector}>
                              {SYNC_INTERVAL_OPTIONS.map(mins => (
                                <TouchableOpacity
                                  key={mins}
                                  style={[styles.choiceChip, syncIntervalMin === mins && styles.choiceChipActive]}
                                  onPress={() => {
                                    triggerHaptic();
                                    setSyncIntervalMin(mins);
                                    setCustomIntervalText(String(mins));
                                    showToast(language === 'en' ? `Sync interval set to ${mins} minutes` : `Eşitleme aralığı ${mins} dakika yapıldı`);
                                  }}
                                >
                                  <Text style={[styles.choiceChipText, syncIntervalMin === mins && styles.choiceChipTextActive]}>
                                    {mins} {language === 'en' ? 'min' : 'dk'}
                                  </Text>
                                </TouchableOpacity>
                              ))}
                            </View>

                            {/* Custom Interval Stepper & Numeric Input */}
                            <View style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              marginTop: 10,
                              backgroundColor: COLORS.surface,
                              borderRadius: 8,
                              borderWidth: 1,
                              borderColor: COLORS.border,
                              paddingHorizontal: 12,
                              paddingVertical: 8,
                            }}>
                              <View style={{ flex: 1, marginRight: 8 }}>
                                <Text style={{ fontSize: 12.5, color: COLORS.text, fontWeight: '500' }}>
                                  {language === 'en' ? 'Custom Interval' : 'Özel Aralık'}
                                </Text>
                                <Text style={{ fontSize: 11.5, color: COLORS.textSecondary, marginTop: 1 }}>
                                  {language === 'en' ? '1 - 1440 minutes' : '1 - 1440 dakika arası'}
                                </Text>
                              </View>

                              <TouchableOpacity
                                style={{
                                  width: 36,
                                  height: 36,
                                  backgroundColor: COLORS.surface,
                                  borderRadius: 6,
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  borderWidth: 1,
                                  borderColor: COLORS.borderStrong,
                                }}
                                onPress={() => {
                                  triggerHaptic();
                                  const next = Math.max(1, syncIntervalMin - 1);
                                  setSyncIntervalMin(next);
                                  setCustomIntervalText(String(next));
                                }}
                                accessibilityLabel={language === 'en' ? 'Decrease interval' : 'Aralığı azalt'}
                              >
                                <Ionicons name="remove" size={16} color={COLORS.accent} />
                              </TouchableOpacity>

                              <TextInput
                                style={{
                                  // Android adds default vertical padding that clipped the number in a 32dp box
                                  minWidth: 60,
                                  minHeight: 36,
                                  paddingVertical: 0,
                                  paddingHorizontal: 6,
                                  includeFontPadding: false,
                                  textAlignVertical: 'center',
                                  backgroundColor: COLORS.bg,
                                  borderRadius: 6,
                                  borderWidth: 1,
                                  borderColor: COLORS.borderStrong,
                                  color: COLORS.text,
                                  textAlign: 'center',
                                  fontSize: 14,
                                  fontWeight: '700',
                                  marginHorizontal: 6,
                                }}
                                keyboardType="number-pad"
                                value={customIntervalText}
                                onChangeText={text => {
                                  const numeric = text.replace(/[^0-9]/g, '');
                                  setCustomIntervalText(numeric);
                                  const val = parseInt(numeric, 10);
                                  if (!isNaN(val) && val >= 1 && val <= 1440) {
                                    setSyncIntervalMin(val);
                                  }
                                }}
                                onBlur={() => {
                                  const val = parseInt(customIntervalText, 10);
                                  if (isNaN(val) || val < 1) {
                                    setCustomIntervalText(String(syncIntervalMin));
                                  } else {
                                    const clamped = Math.min(1440, Math.max(1, val));
                                    setSyncIntervalMin(clamped);
                                    setCustomIntervalText(String(clamped));
                                  }
                                }}
                                selectTextOnFocus
                              />

                              <TouchableOpacity
                                style={{
                                  width: 36,
                                  height: 36,
                                  backgroundColor: COLORS.surface,
                                  borderRadius: 6,
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  borderWidth: 1,
                                  borderColor: COLORS.borderStrong,
                                }}
                                onPress={() => {
                                  triggerHaptic();
                                  const next = Math.min(1440, syncIntervalMin + 1);
                                  setSyncIntervalMin(next);
                                  setCustomIntervalText(String(next));
                                }}
                                accessibilityLabel={language === 'en' ? 'Increase interval' : 'Aralığı artır'}
                              >
                                <Ionicons name="add" size={16} color={COLORS.accent} />
                              </TouchableOpacity>

                              <Text style={{ fontSize: 12, color: COLORS.textSecondary, marginLeft: 8, fontWeight: '600' }}>
                                {language === 'en' ? 'min' : 'dk'}
                              </Text>
                            </View>
                          </View>
                        </>
                      )}

                      {lastSyncAt && (
                        <View style={styles.settingDivider}>
                          <Text style={{ fontSize: 11.5, color: COLORS.textSecondary, marginTop: 8 }}>
                            {language === 'en' ? '🕒 Last successful sync: ' : '🕒 Son başarılı eşitleme: '}{lastSyncAt}
                          </Text>
                        </View>
                      )}
                    </View>
                    </>
                  ) : (
                    <View style={styles.syncCard}>
                      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                        <Ionicons name="phone-portrait-outline" size={16} color={COLORS.warning} style={{ marginTop: 2 }} />
                        <Text style={[styles.syncCardDesc, { flex: 1, marginBottom: 0 }]}>{t.localModeBackupHint}</Text>
                      </View>
                    </View>
                  )}

                  <View style={styles.settingGroupHeader}>
                    <Ionicons name="save-outline" size={16} color={COLORS.accent} />
                    <Text style={styles.settingGroupTitle}>
                      {t.backupTitle.toLocaleUpperCase(language === 'en' ? 'en-US' : 'tr-TR')}
                    </Text>
                  </View>

                  <View style={styles.syncCard}>
                    <Text style={styles.syncCardDesc}>{t.backupDesc}</Text>

                    <TouchableOpacity style={styles.backupExportBtn} onPress={handleExportBackup}>
                      <Ionicons name="share-outline" size={18} color={COLORS.accent} />
                      <Text style={styles.backupExportBtnText}>{t.backupExport}</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.backupExportBtn, { marginTop: 10 }]}
                      onPress={handleImportBackup}
                      accessibilityLabel={t.backupImport}
                    >
                      <Ionicons name="download-outline" size={18} color={COLORS.accent} />
                      <Text style={styles.backupExportBtnText}>{t.backupImport}</Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}

              {/* SUB PAGE 9: HATA & TANILAMA GÜNLÜĞÜ */}
              {settingsSubPage === 'diagnostics' && (
                <>
                  <View style={styles.settingGroupHeader}>
                    <Ionicons name="bug-outline" size={16} color={COLORS.warning} />
                    <Text style={[styles.settingGroupTitle, { color: COLORS.warning }]}>{t.settingsDiagnostics.toUpperCase()}</Text>
                  </View>

                  {/* Summary & Action Card */}
                  <View style={styles.settingCard}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <View style={{ flex: 1, paddingRight: 10 }}>
                        <Text style={styles.settingTitle}>{t.diagHealthStatus}</Text>
                        <Text style={styles.settingSub}>
                          {diagnosticsLogs.filter(l => l.level === 'ERROR' || l.level === 'FATAL').length > 0
                            ? `${diagnosticsLogs.filter(l => l.level === 'ERROR' || l.level === 'FATAL').length} ${t.diagErrorsCount}`
                            : t.diagAllOk}
                        </Text>
                      </View>
                      <View style={{
                        backgroundColor: diagnosticsLogs.some(l => l.level === 'ERROR' || l.level === 'FATAL') ? COLORS.dangerSoft : COLORS.accentSoft,
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: diagnosticsLogs.some(l => l.level === 'ERROR' || l.level === 'FATAL') ? COLORS.dangerBorder : COLORS.accentBorder,
                      }}>
                        <Text style={{
                          color: diagnosticsLogs.some(l => l.level === 'ERROR' || l.level === 'FATAL') ? COLORS.danger : COLORS.accent,
                          fontSize: 12,
                          fontWeight: '700',
                        }}>
                          {diagnosticsLogs.length} / 100 {t.diagRecordsCount}
                        </Text>
                      </View>
                    </View>

                    {/* Action buttons */}
                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
                      <TouchableOpacity
                        style={[styles.diagActionBtn, { backgroundColor: COLORS.surface, borderColor: COLORS.borderStrong }]}
                        onPress={async () => {
                          triggerHaptic();
                          const text = logger.exportLogsAsText();
                          try {
                            await Share.share({
                              title: language === 'en' ? 'Reminder Health Diagnostics Log' : 'Reminder Health Tanılama Günlüğü',
                              message: text,
                            });
                          } catch (err) {
                            showNotice(language === 'en' ? 'Share Failed' : 'Paylaşılamadı', language === 'en' ? 'Could not export logs.' : 'Günlük panoya aktarılamadı.', language);
                          }
                        }}
                      >
                        <Ionicons name="share-outline" size={16} color={COLORS.info} />
                        <Text style={[styles.diagActionBtnText, { color: COLORS.info }]}>{t.diagShareExport}</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[styles.diagActionBtn, { backgroundColor: COLORS.dangerSoft, borderColor: COLORS.dangerBorder }]}
                        onPress={() => {
                          triggerHaptic();
                          Alert.alert(
                            language === 'en' ? 'Clear Logs' : 'Logları Temizle',
                            language === 'en' ? 'Are you sure you want to delete all diagnostic and error logs?' : 'Tüm hata ve tanılama kayıtları silinsin mi?',
                            [
                              { text: t.cancel, style: 'cancel' },
                              {
                                text: t.clear,
                                style: 'destructive',
                                onPress: () => {
                                  logger.clearLogs();
                                  showToast(language === 'en' ? 'Diagnostics log cleared' : 'Tanılama günlüğü temizlendi');
                                }
                              }
                            ]
                          );
                        }}
                      >
                        <Ionicons name="trash-outline" size={16} color={COLORS.danger} />
                        <Text style={[styles.diagActionBtnText, { color: COLORS.danger }]}>{t.diagClear}</Text>
                      </TouchableOpacity>
                    </View>

                    {/* Test Error Generation */}
                    <View style={{ marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: COLORS.border }}>
                      <Text style={{ fontSize: 11.5, color: COLORS.textSecondary, marginBottom: 8, fontWeight: '600' }}>
                        {language === 'en' ? 'Error Testing & Diagnostics Simulation:' : 'Hata Test ve Tanılama Simülasyonu:'}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        <TouchableOpacity
                          style={[styles.diagTestBtn, { backgroundColor: COLORS.warningSoft, borderColor: COLORS.warningBorder }]}
                          onPress={() => {
                            triggerHaptic();
                            logger.warn('Test', 'User simulated test warning.', { source: 'DiagnosticsUI' });
                            showToast(language === 'en' ? '⚠️ Test warning added to log' : 'Test uyarısı günlüğe eklendi');
                          }}
                        >
                          <Text style={[styles.diagTestBtnText, { color: COLORS.warning }]}>{t.diagSimulateWarn}</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[styles.diagTestBtn, { backgroundColor: COLORS.dangerSoft, borderColor: COLORS.dangerBorder }]}
                          onPress={() => {
                            triggerHaptic();
                            try {
                              throw new Error('User controlled simulated test error');
                            } catch (e) {
                              logger.error('Test', 'Simulated error caught.', e, { origin: 'ManualTrigger' });
                            }
                            showToast(language === 'en' ? '💥 Test error caught and logged' : '💥 Test hatası yakalandı ve kaydedildi');
                          }}
                        >
                          <Text style={[styles.diagTestBtnText, { color: COLORS.danger }]}>{t.diagSimulateError}</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>

                  {/* Filter Tabs */}
                  <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                    {(['ALL', 'ERROR', 'WARN'] as const).map(f => {
                      const count = f === 'ALL'
                        ? diagnosticsLogs.length
                        : f === 'ERROR'
                        ? diagnosticsLogs.filter(l => l.level === 'ERROR' || l.level === 'FATAL').length
                        : diagnosticsLogs.filter(l => l.level === 'WARN').length;
                      return (
                        <TouchableOpacity
                          key={f}
                          style={[
                            styles.choiceChip,
                            diagnosticsFilter === f && styles.choiceChipActive,
                            { paddingVertical: 8 }
                          ]}
                          onPress={() => {
                            triggerHaptic();
                            setDiagnosticsFilter(f);
                          }}
                        >
                          <Text style={[
                            styles.choiceChipText,
                            diagnosticsFilter === f && styles.choiceChipTextActive,
                            { fontSize: 12 }
                          ]}>
                            {f === 'ALL' ? t.diagFilterAll : f === 'ERROR' ? t.diagFilterErrors : t.diagFilterWarnings} ({count})
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  {/* Log List */}
                  {diagnosticsLogs
                    .filter(l => {
                      if (diagnosticsFilter === 'ERROR') return l.level === 'ERROR' || l.level === 'FATAL';
                      if (diagnosticsFilter === 'WARN') return l.level === 'WARN';
                      return true;
                    })
                    .length === 0 ? (
                    <View style={[styles.settingCard, { alignItems: 'center', paddingVertical: 32 }]}>
                      <Ionicons name="checkmark-circle-outline" size={44} color={COLORS.accent} />
                      <Text style={{ color: COLORS.text, fontSize: 15, fontWeight: '700', marginTop: 10 }}>
                        {t.diagCleanTitle}
                      </Text>
                      <Text style={{ color: COLORS.textSecondary, fontSize: 12, textAlign: 'center', marginTop: 4, paddingHorizontal: 20 }}>
                        {diagnosticsFilter === 'ALL'
                          ? t.diagCleanDesc
                          : (language === 'en' ? 'No records match the selected filter.' : 'Seçili filtreye uygun kayıt bulunmuyor.')}
                      </Text>
                    </View>
                  ) : (
                    diagnosticsLogs
                      .filter(l => {
                        if (diagnosticsFilter === 'ERROR') return l.level === 'ERROR' || l.level === 'FATAL';
                        if (diagnosticsFilter === 'WARN') return l.level === 'WARN';
                        return true;
                      })
                      .map(log => {
                        const isExpanded = expandedLogId === log.id;
                        const isErr = log.level === 'ERROR' || log.level === 'FATAL';
                        const isWarn = log.level === 'WARN';
                        const badgeBg = isErr ? COLORS.dangerSoft : isWarn ? COLORS.warningSoft : COLORS.surface;
                        const badgeColor = isErr ? COLORS.danger : isWarn ? COLORS.warning : COLORS.info;

                        return (
                          <TouchableOpacity
                            key={log.id}
                            style={[
                              styles.diagCard,
                              {
                                borderColor: isErr ? COLORS.dangerBorder : isWarn ? COLORS.warningBorder : COLORS.border,
                              }
                            ]}
                            onPress={() => {
                              triggerHaptic();
                              setExpandedLogId(isExpanded ? null : log.id);
                            }}
                            activeOpacity={0.75}
                          >
                            {/* Log Header Row */}
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                <View style={{ backgroundColor: badgeBg, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }}>
                                  <Text style={{ color: badgeColor, fontSize: 11, fontWeight: '800' }}>{log.level}</Text>
                                </View>
                                <Text style={{ color: COLORS.accent, fontSize: 11, fontWeight: '600' }}>[{log.tag}]</Text>
                              </View>
                              <Text style={{ color: COLORS.textMuted, fontSize: 11 }}>{log.timeStr}</Text>
                            </View>

                            {/* Log Message */}
                            <Text style={{ color: COLORS.text, fontSize: 13, fontWeight: '500', lineHeight: 18 }}>
                              {log.message}
                            </Text>

                            {/* Expandable Indicator */}
                            {(log.stack || (log.breadcrumbs && log.breadcrumbs.length > 0) || log.details) && (
                              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginTop: 8, gap: 4 }}>
                                <Text style={{ color: COLORS.textMuted, fontSize: 11 }}>
                                  {isExpanded ? (language === 'en' ? 'Hide' : 'Gizle') : (language === 'en' ? 'View Details' : 'Detayları Gör')}
                                </Text>
                                <Ionicons name={isExpanded ? 'chevron-up' : 'chevron-down'} size={12} color={COLORS.textMuted} />
                              </View>
                            )}

                            {/* Expanded Details */}
                            {isExpanded && (
                              <View style={{ marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: COLORS.border }}>
                                {log.details && (
                                  <View style={{ marginBottom: 8 }}>
                                    <Text style={{ color: COLORS.textSecondary, fontSize: 11, fontWeight: '700', marginBottom: 2 }}>{t.diagDetails}</Text>
                                    <Text style={{ color: COLORS.text, fontSize: 11, fontFamily: 'monospace' }}>
                                      {JSON.stringify(log.details, null, 2)}
                                    </Text>
                                  </View>
                                )}

                                {log.breadcrumbs && log.breadcrumbs.length > 0 && (
                                  <View style={{ marginBottom: 8 }}>
                                    <Text style={{ color: COLORS.textSecondary, fontSize: 11, fontWeight: '700', marginBottom: 3 }}>{t.diagBreadcrumbs}</Text>
                                    {log.breadcrumbs.map((b, bi) => (
                                      <Text key={bi} style={{ color: COLORS.textSecondary, fontSize: 11, fontFamily: 'monospace', marginBottom: 1 }}>
                                        {b}
                                      </Text>
                                    ))}
                                  </View>
                                )}

                                {log.stack && (
                                  <View>
                                    <Text style={{ color: COLORS.danger, fontSize: 11, fontWeight: '700', marginBottom: 2 }}>{t.diagStackTrace}</Text>
                                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                      <Text style={{ color: COLORS.danger, fontSize: 11, fontFamily: 'monospace' }}>
                                        {log.stack}
                                      </Text>
                                    </ScrollView>
                                  </View>
                                )}
                              </View>
                            )}
                          </TouchableOpacity>
                        );
                      })
                  )}
                </>
              )}

              {/* SUB PAGE 10: SIFIRLA */}
              {settingsSubPage === 'reset' && (
                <>
                  <View style={styles.settingGroupHeader}>
                    <Ionicons name="refresh-outline" size={16} color={COLORS.danger} />
                    <Text style={[styles.settingGroupTitle, { color: COLORS.danger }]}>
                      {language === 'en' ? 'DATA RESET' : 'VERİLERİ SIFIRLAMA'}
                    </Text>
                  </View>
                  <View style={styles.resetCard}>
                    <Text style={styles.resetCardText}>
                      {language === 'en'
                        ? '⚠️ This action will permanently erase all medications, history, and custom settings from this device and return to initial setup. This cannot be undone.'
                        : 'Bu işlem tüm ilaç kayıtlarınızı, geçmişinizi ve kişisel ayarlarınızı cihazdan tamamen siler ve ilk kurulum haline döndürür. Bu işlem geri alınamaz.'}
                    </Text>
                    <TouchableOpacity style={styles.resetBtn} onPress={resetAllData}>
                      <Ionicons name="trash-outline" size={18} color={COLORS.danger} />
                      <Text style={styles.resetBtnText}>
                        {language === 'en' ? 'Reset All Data and Settings' : 'Tüm Verileri ve Ayarları Sıfırla'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
            </View>
          )}
        </ScrollView>

        {/* Bottom Tab Navigation */}
        <View style={styles.bottomNav}>
          <View style={[styles.bottomNavInner, isTablet && { maxWidth: tabBarMaxWidth, alignSelf: 'center', width: '100%' }]}>
            {[
              { id: 'Bugün' as const, label: t.tabToday, icon: 'calendar' },
              { id: 'İlaçlarım' as const, label: t.tabMedicines, icon: 'medkit' },
              { id: 'Geçmiş' as const, label: t.tabHistory, icon: 'time' },
              { id: 'Ayarlar' as const, label: t.tabSettings, icon: 'settings' },
            ].map(tabItem => (
              <TouchableOpacity
                key={tabItem.id}
                style={styles.navItem}
                onPress={() => handleTabPress(tabItem.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected: tab === tabItem.id }}
              >
                <Ionicons name={(tab === tabItem.id ? tabItem.icon : `${tabItem.icon}-outline`) as any} size={24} color={tab === tabItem.id ? COLORS.accent : COLORS.textSecondary} />
                <Text style={[styles.navLabel, tab === tabItem.id && styles.navLabelActive]}>{tabItem.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Toast Notification */}
        {toastText && (
          <View style={styles.toast}>
            <Text style={styles.toastText} numberOfLines={2}>{toastText}</Text>
            {undoAction && (
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={t.undo} hitSlop={12} onPress={() => {
                const action = undoAction;
                if (toastTimer.current) clearTimeout(toastTimer.current);
                setToastText(null); setUndoAction(null); action();
              }}>
                <Text style={styles.toastUndo}>{t.undo}</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Add / Edit Modal */}
        <Modal visible={editorOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={requestCloseEditor}>
          <SafeAreaView style={styles.modalSafe}>
            <View style={[styles.modalHeader, isTablet && { maxWidth: modalMaxWidth, alignSelf: 'center', width: '100%' }]}>
              <TouchableOpacity onPress={requestCloseEditor} accessibilityRole="button" accessibilityLabel={t.cancel} hitSlop={12}>
                <Ionicons name="close" size={26} color={COLORS.text} />
              </TouchableOpacity>
              <Text style={styles.modalTitle}>{editingId ? t.modalEditTitle : t.modalAddTitle}</Text>
              <TouchableOpacity onPress={saveDose}>
                <Text style={styles.modalSaveBtn}>{t.save}</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              ref={editorKeyboard.scrollRef}
              {...editorKeyboard.scrollProps}
              style={[styles.modalScroll, { marginBottom: editorKeyboard.keyboardInset }]}
              contentContainerStyle={[styles.modalContent, isTablet && { maxWidth: modalMaxWidth, alignSelf: 'center', width: '100%' }]}
            >
              {/* Scan Barcode / Karekod Banner Button */}
              <TouchableOpacity
                style={styles.scanBarcodeBtn}
                onPress={() => {
                  triggerHaptic();
                  setScannerOpen(true);
                }}
              >
                <View style={styles.scanBarcodeIconCircle}>
                  <Ionicons name="camera" size={18} color={COLORS.onAccent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.scanBarcodeBtnTitle}>{t.scanBarcodeBanner}</Text>
                  <Text style={styles.scanBarcodeBtnSub}>{t.scanBarcodeDesc}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={COLORS.accent} />
              </TouchableOpacity>

              {/* Scanned Barcode Info Badge if available */}
              {currentGTIN && (
                <View style={styles.scannedInfoCard}>
                  <Ionicons name="shield-checkmark" size={16} color={COLORS.success} />
                  <View style={{ flex: 1, marginLeft: 8 }}>
                    <Text style={styles.scannedInfoTitle}>{t.itsMatched}</Text>
                    <Text style={styles.scannedInfoSub}>
                      {language === 'en' ? 'Barcode:' : 'Barkod:'} {currentGTIN} {currentExpiryDate ? `· ${language === 'en' ? 'EXP:' : 'SKT:'} ${currentExpiryDate}` : ''}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.scannedClearBtn}
                    onPress={() => {
                      setCurrentGTIN(null);
                      setCurrentExpiryDate(null);
                      setCurrentBatchNo(null);
                    }}
                  >
                    <Ionicons name="close-circle" size={18} color={COLORS.textSecondary} />
                  </TouchableOpacity>
                </View>
              )}

              {/* Name */}
              <Text style={styles.inputLabel}>{t.medName}</Text>
              <TextInput
                style={styles.textInput}
                value={name}
                onChangeText={setName}
                placeholder={t.medNamePlaceholder}
                placeholderTextColor={COLORS.textMuted}
              />

              {/* Amount */}
              <Text style={styles.inputLabel}>{t.doseAmount}</Text>
              <TextInput
                style={styles.textInput}
                value={amount}
                onChangeText={setAmount}
                placeholder={t.doseAmountPlaceholder}
                placeholderTextColor={COLORS.textMuted}
              />

              {/* Form & Meal */}
              <Text style={styles.inputLabel}>{t.medForm}</Text>
              <View style={styles.selectorGrid}>
                {(['tablet', 'kapsul', 'damla', 'surup'] as const).map(f => (
                  <TouchableOpacity key={f} style={[styles.selectorBtn, formType === f && styles.selectorBtnActive]} onPress={() => setFormType(f)}>
                    <Text style={[styles.selectorBtnText, formType === f && styles.selectorBtnTextActive]}>{getFormLabel(f)}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.inputLabel}>{t.mealCondition}</Text>
              <View style={styles.selectorGrid}>
                {(['tok', 'ac', 'yemekle', 'farketmez'] as const).map(m => (
                  <TouchableOpacity key={m} style={[styles.selectorBtn, mealCondition === m && styles.selectorBtnActive]} onPress={() => setMealCondition(m)}>
                    <Text style={[styles.selectorBtnText, mealCondition === m && styles.selectorBtnTextActive]}>{getMealLabel(m)}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Professional Time Selection Section */}
              <View style={styles.timeSectionBox}>
                <View style={styles.timeSectionHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.timeSectionTitle}>
                      {language === 'en' ? 'Dose Count & Times on Scheduled Days' : 'Alım Günündeki Doz Sayısı & Saatleri'}
                    </Text>
                    <Text style={styles.timeSectionSub}>
                      {language === 'en' ? 'Use quick meal times or +/- 15 min buttons' : 'Hızlı öğün saatlerini veya +/- 15 dk butonlarını kullanabilirsiniz'}
                    </Text>
                  </View>
                  <TouchableOpacity style={styles.addSlotMiniBtn} onPress={addDoseSlot}>
                    <Ionicons name="add-circle" size={16} color={COLORS.accent} />
                    <Text style={styles.addSlotMiniBtnText}>{t.addTime}</Text>
                  </TouchableOpacity>
                </View>

                {/* Dose count selector chips */}
                <View style={styles.doseCountSelectorRow}>
                  {[
                    { count: 1, title: language === 'en' ? '1 dose' : '1 doz', hint: language === 'en' ? 'Once' : 'Tek sefer' },
                    { count: 2, title: language === 'en' ? '2 doses' : '2 doz', hint: language === 'en' ? 'Morning · Evening' : 'Sabah · Akşam' },
                    { count: 3, title: language === 'en' ? '3 doses' : '3 doz', hint: language === 'en' ? '3 times a day' : 'Günde 3' },
                  ].map(item => {
                    const active = times.length === item.count;
                    return (
                      <TouchableOpacity
                        key={item.count}
                        style={[styles.doseCountChip, active && styles.doseCountChipActive]}
                        onPress={() => handleDoseCountChange(item.count)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={`${item.title}, ${item.hint}`}
                      >
                        <Text style={[styles.doseCountChipText, active && styles.doseCountChipTextActive]}>{item.title}</Text>
                        <Text style={[styles.doseCountChipHint, active && styles.doseCountChipHintActive]}>{item.hint}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Time Slots Cards */}
                {times.map((slotTime, idx) => {
                  const hour = parseInt(slotTime.split(':')[0] || '9', 10);
                  let mealHint = language === 'en' ? 'Morning' : 'Sabah';
                  if (hour >= 5 && hour < 11) mealHint = language === 'en' ? 'Morning' : 'Sabah';
                  else if (hour >= 11 && hour < 16) mealHint = language === 'en' ? 'Noon' : 'Öğle';
                  else if (hour >= 16 && hour < 22) mealHint = language === 'en' ? 'Evening' : 'Akşam';
                  else mealHint = language === 'en' ? 'Night' : 'Gece';

                  return (
                    <View key={idx} style={styles.timeSlotCard}>
                      <View style={styles.timeSlotCardHeader}>
                        <View style={styles.timeSlotBadge}>
                          <Ionicons name="time" size={12} color={COLORS.accent} />
                          <Text style={styles.timeSlotBadgeText}>
                            {language === 'en' ? `Dose ${idx + 1} · ${mealHint}` : `${idx + 1}. Doz · ${mealHint}`}
                          </Text>
                        </View>
                        {times.length > 1 && (
                          <TouchableOpacity onPress={() => removeDoseSlot(idx)} style={styles.removeSlotBtn}>
                            <Ionicons name="trash-outline" size={13} color={COLORS.danger} />
                            <Text style={styles.removeSlotBtnText}>{t.removeTime}</Text>
                          </TouchableOpacity>
                        )}
                      </View>

                      {/* Dual Clock Picker (Numatör & Kolay Fokus) */}
                      <TimeSlotPicker
                        slotTime={slotTime}
                        onChange={val => setSlotTime(idx, val)}
                        onStep={delta => stepSlotMinutes(idx, delta)}
                        lang={language}
                      />

                      {/* Quick Meal Preset Chips */}
                      <View style={styles.slotPresetsRow}>
                        {[
                          { label: language === 'en' ? 'Morning' : 'Sabah', time: '08:00' },
                          { label: language === 'en' ? 'Noon' : 'Öğle', time: '13:00' },
                          { label: language === 'en' ? 'Evening' : 'Akşam', time: '19:00' },
                          { label: language === 'en' ? 'Night' : 'Gece', time: '22:30' },
                        ].map(p => {
                          const active = slotTime === p.time;
                          return (
                            <TouchableOpacity
                              key={p.time}
                              style={[styles.slotPresetChip, active && styles.slotPresetChipActive]}
                              onPress={() => setSlotTime(idx, p.time)}
                              accessibilityRole="button"
                              accessibilityState={{ selected: active }}
                              accessibilityLabel={`${p.time} ${p.label}`}
                            >
                              <Text style={[styles.slotPresetChipTime, active && styles.slotPresetChipTextActive]} numberOfLines={1} maxFontSizeMultiplier={QUICK_TIME_CHIP_MAX_FONT_SCALE}>{p.time}</Text>
                              <Text style={[styles.slotPresetChipText, active && styles.slotPresetChipTextActive]} numberOfLines={1} maxFontSizeMultiplier={QUICK_TIME_CHIP_MAX_FONT_SCALE}>{p.label}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>

                      {/* Saate Özel Doz Miktarı */}
                      {times.length > 1 && (
                        <View style={{ marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: COLORS.border }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                            <Text style={[styles.timeInputLabel, { marginBottom: 0 }]}>{t.slotAmountLabel}</Text>
                            {slotAmounts[slotTime]?.trim() ? (
                              <TouchableOpacity onPress={() => setSlotAmountForTime(slotTime, '')}>
                                <Text style={{ fontSize: 11, color: COLORS.danger }}>{language === 'en' ? 'Reset' : 'Varsayılana Dön'}</Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>
                          <TextInput
                            style={[
                              styles.textInput,
                              {
                                backgroundColor: COLORS.bg,
                                borderColor: slotAmounts[slotTime]?.trim() ? COLORS.accent : COLORS.border,
                              },
                            ]}
                            value={slotAmounts[slotTime] ?? ''}
                            onChangeText={val => setSlotAmountForTime(slotTime, val)}
                            placeholder={slotAmountHint}
                            placeholderTextColor={COLORS.textMuted}
                          />
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>

              {/* Most medicines are daily and ongoing; the rest of the plan stays folded unless it is in use. */}
              {(() => {
                const advancedInUse = frequencyType !== 'everyday' || durationMode !== 'continuous' || muted;
                const advancedOpen = showAdvancedOptions || advancedInUse;
                return (
                  <>
                    <TouchableOpacity
                      style={styles.advancedToggle}
                      onPress={() => { triggerHaptic(); setShowAdvancedOptions(open => !open); }}
                      disabled={advancedInUse}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: advancedOpen }}
                      accessibilityLabel={language === 'en' ? 'More options' : 'Diğer seçenekler'}
                    >
                      <Text style={styles.advancedToggleText}>
                        {language === 'en' ? 'More options' : 'Diğer seçenekler'}
                      </Text>
                      <Text style={styles.advancedToggleHint} numberOfLines={2}>
                        {language === 'en'
                          ? 'Every other day, cycles, treatment length, start date, mute'
                          : 'Gün aşırı, döngü, tedavi süresi, başlangıç tarihi, sessize alma'}
                      </Text>
                      {!advancedInUse && (
                        <Ionicons name={advancedOpen ? 'chevron-up' : 'chevron-down'} size={18} color={COLORS.accent} style={styles.advancedToggleIcon} />
                      )}
                    </TouchableOpacity>
                    {advancedOpen && (
                      <>
                    {/* Schedule & Cycle */}
                    <Text style={styles.inputLabel}>
                      {language === 'en' ? 'Schedule & Regimen' : 'Kullanım Düzeni & Döngü'}
                    </Text>
                    <View style={styles.selectorGrid}>
                      {[
                        { id: 'everyday' as const, label: t.freqEveryday },
                        { id: 'alternate' as const, label: t.freqAlternate },
                        { id: 'cycle' as const, label: t.freqCycle },
                        { id: 'variable' as const, label: t.freqVariable },
                      ].map(opt => (
                        <TouchableOpacity key={opt.id} style={[styles.selectorBtn, frequencyType === opt.id && styles.selectorBtnActive]} onPress={() => setFrequencyType(opt.id)}>
                          <Text style={[styles.selectorBtnText, frequencyType === opt.id && styles.selectorBtnTextActive]}>{opt.label}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>

                    {/* Cycle config */}
                    {frequencyType === 'cycle' && (
                      <View style={styles.cycleBox}>
                        <Text style={styles.cycleBoxTitle}>
                          {language === 'en' ? 'Take & Break Cycle' : 'Alım & Ara Verme Döngüsü'}
                        </Text>
                        <View style={styles.presetRow}>
                          <TouchableOpacity style={styles.presetBtn} onPress={() => applyCyclePreset(3, amount, 4, language === 'en' ? '0 (Break)' : '0 (Ara)', 'cycle')}>
                            <Text style={styles.presetBtnText}>
                              {language === 'en' ? '3 days on / 4 days off' : '3 gün al / 4 gün ara'}
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity style={styles.presetBtn} onPress={() => applyCyclePreset(5, amount, 2, language === 'en' ? '0 (Break)' : '0 (Ara)', 'cycle')}>
                            <Text style={styles.presetBtnText}>
                              {language === 'en' ? '5 days on / 2 days off' : '5 gün al / 2 gün ara'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                        <View style={styles.twoColRow}>
                          <View style={styles.col}>
                            <Text style={styles.timeInputLabel}>
                              {language === 'en' ? 'Dose Days' : 'Alım Gün Sayısı'}
                            </Text>
                            <TextInput
                              style={styles.textInput}
                              value={cyclePhase1Days}
                              onChangeText={v => setCyclePhase1Days(v.replace(/[^0-9]/g, ''))}
                              placeholder="1"
                              placeholderTextColor={COLORS.textMuted}
                              keyboardType="numeric"
                            />
                          </View>
                          <View style={styles.col}>
                            <Text style={styles.timeInputLabel}>
                              {language === 'en' ? 'Break Days' : 'Ara Gün Sayısı'}
                            </Text>
                            <TextInput
                              style={styles.textInput}
                              value={cyclePhase2Days}
                              onChangeText={v => setCyclePhase2Days(v.replace(/[^0-9]/g, ''))}
                              placeholder="1"
                              placeholderTextColor={COLORS.textMuted}
                              keyboardType="numeric"
                            />
                          </View>
                        </View>
                      </View>
                    )}

                    {/* Variable cycle config */}
                    {frequencyType === 'variable' && (
                      <View style={styles.cycleBox}>
                        <Text style={styles.cycleBoxTitle}>
                          {language === 'en' ? 'Variable / Stepped Dose Cycle' : 'Değişken / Kademeli Doz Döngüsü'}
                        </Text>
                        <View style={styles.presetRow}>
                          <TouchableOpacity style={[styles.presetBtn, styles.presetBtnHighlight]} onPress={() => applyCyclePreset(4, '1.5 tablet', 3, '1 tablet', 'variable')}>
                            <Text style={styles.presetBtnHighlightText}>
                              {language === 'en' ? '4 days 1.5 dose / 3 days 1 dose' : '4 gün 1.5 doz / 3 gün 1 doz'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                        <View style={styles.phaseCard}>
                          <Text style={styles.phaseCardBadge}>
                            {language === 'en' ? 'PHASE 1' : '1. AŞAMA'}
                          </Text>
                          <View style={styles.twoColRow}>
                            <View style={styles.col}>
                              <Text style={styles.timeInputLabel}>
                                {language === 'en' ? 'Days' : 'Gün Sayısı'}
                              </Text>
                              <TextInput
                                style={styles.textInput}
                                value={cyclePhase1Days}
                                onChangeText={v => setCyclePhase1Days(v.replace(/[^0-9]/g, ''))}
                                placeholder="1"
                                placeholderTextColor={COLORS.textMuted}
                                keyboardType="numeric"
                              />
                            </View>
                            <View style={styles.col}>
                              <Text style={styles.timeInputLabel}>{t.doseAmount}</Text>
                              <TextInput style={styles.textInput} value={cyclePhase1Amount} onChangeText={setCyclePhase1Amount} />
                            </View>
                          </View>
                        </View>
                        <View style={styles.phaseCard}>
                          <Text style={styles.phaseCardBadge}>
                            {language === 'en' ? 'PHASE 2' : '2. AŞAMA'}
                          </Text>
                          <View style={styles.twoColRow}>
                            <View style={styles.col}>
                              <Text style={styles.timeInputLabel}>
                                {language === 'en' ? 'Days' : 'Gün Sayısı'}
                              </Text>
                              <TextInput
                                style={styles.textInput}
                                value={cyclePhase2Days}
                                onChangeText={v => setCyclePhase2Days(v.replace(/[^0-9]/g, ''))}
                                placeholder="1"
                                placeholderTextColor={COLORS.textMuted}
                                keyboardType="numeric"
                              />
                            </View>
                            <View style={styles.col}>
                              <Text style={styles.timeInputLabel}>{t.doseAmount}</Text>
                              <TextInput style={styles.textInput} value={cyclePhase2Amount} onChangeText={setCyclePhase2Amount} />
                            </View>
                          </View>
                        </View>
                      </View>
                    )}

                    {/* Cycle Start Date Picker */}
                    {frequencyType !== 'everyday' && (
                      <View style={styles.datePickerCard}>
                        <View style={styles.datePickerInfo}>
                          <Text style={styles.datePickerLabel}>
                            {language === 'en' ? 'Cycle Start Date' : 'Döngü Başlangıç Tarihi'}
                          </Text>
                          <Text style={styles.datePickerHint}>
                            {language === 'en' ? 'Reference start date for day 1 of the cycle' : 'Döngünün 1. gününün referans başlangıç tarihi'}
                          </Text>
                        </View>
                        <TouchableOpacity
                          style={styles.datePickerBtn}
                          onPress={() => openCalendarPicker('cycleStartDate', language === 'en' ? 'Cycle Start Date' : 'Döngü Başlangıç Tarihi')}
                        >
                          <Ionicons name="calendar-outline" size={18} color={COLORS.accent} />
                          <Text style={styles.datePickerBtnText}>{formatLocalizedDate(cycleStartDate, language)}</Text>
                          <View style={styles.datePickerChangeBadge}>
                            <Text style={styles.datePickerChangeBadgeText}>
                              {language === 'en' ? 'Change' : 'Değiştir'}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      </View>
                    )}

                    {/* Duration & Treatment Period */}
                    <Text style={styles.inputLabel}>
                      {language === 'en' ? 'Treatment / Usage Duration' : 'Tedavi / Kullanım Süresi'}
                    </Text>
                    <View style={styles.selectorGrid}>
                      <TouchableOpacity
                        style={[styles.selectorBtn, durationMode === 'continuous' && styles.selectorBtnActive]}
                        onPress={() => setDurationMode('continuous')}
                      >
                        <Text style={[styles.selectorBtnText, durationMode === 'continuous' && styles.selectorBtnTextActive]}>
                          {t.durationContinuous}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.selectorBtn, durationMode === 'days' && styles.selectorBtnActive]}
                        onPress={() => setDurationMode('days')}
                      >
                        <Text style={[styles.selectorBtnText, durationMode === 'days' && styles.selectorBtnTextActive]}>
                          {t.durationDays}
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {/* Treatment Start Date Picker */}
                    <View style={styles.datePickerCard}>
                      <View style={styles.datePickerInfo}>
                        <Text style={styles.datePickerLabel}>
                          {language === 'en' ? 'Treatment Start Date' : 'Tedavi Başlangıç Tarihi'}
                        </Text>
                        <Text style={styles.datePickerHint}>
                          {language === 'en' ? 'First day medication starts' : 'İlacın kullanılmaya başlandığı ilk gün'}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.datePickerBtn}
                        onPress={() => openCalendarPicker('startDate', language === 'en' ? 'Treatment Start Date' : 'Tedavi Başlangıç Tarihi')}
                      >
                        <Ionicons name="calendar-outline" size={18} color={COLORS.accent} />
                        <Text style={styles.datePickerBtnText}>{formatLocalizedDate(startDate, language)}</Text>
                        <View style={styles.datePickerChangeBadge}>
                          <Text style={styles.datePickerChangeBadgeText}>
                            {language === 'en' ? 'Change' : 'Değiştir'}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    </View>

                    {durationMode === 'days' && (
                      <View style={styles.cycleBox}>
                        <Text style={styles.cycleBoxTitle}>
                          {language === 'en' ? 'Treatment Duration & End Schedule' : 'Tedavi Süresi & Bitiş Takvimi'}
                        </Text>
                        <View style={styles.presetRow}>
                          {[
                            { days: '5', label: language === 'en' ? '5 Days' : '5 Gün' },
                            { days: '7', label: language === 'en' ? '7 Days (Antibiotic)' : '7 Gün (Antibiyotik)' },
                            { days: '10', label: language === 'en' ? '10 Days' : '10 Gün' },
                            { days: '14', label: language === 'en' ? '14 Days (2 Weeks)' : '14 Gün (2 Hafta)' },
                            { days: '30', label: language === 'en' ? '30 Days (1 Box)' : '30 Gün (1 Kutu)' },
                          ].map(p => (
                            <TouchableOpacity
                              key={p.days}
                              style={[styles.presetBtn, durationDays === p.days && styles.presetBtnHighlight]}
                              onPress={() => setDurationDays(p.days)}
                            >
                              <Text style={[styles.presetBtnText, durationDays === p.days && styles.presetBtnHighlightText]}>
                                {p.label}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>

                        <View style={{ marginTop: 8 }}>
                          <Text style={styles.timeInputLabel}>
                            {language === 'en' ? 'Total Treatment Days' : 'Toplam Tedavi Günü'}
                          </Text>
                          <TextInput
                            style={styles.textInput}
                            value={durationDays}
                            onChangeText={v => setDurationDays(v.replace(/[^0-9]/g, ''))}
                            placeholder="7"
                            placeholderTextColor={COLORS.textMuted}
                            keyboardType="numeric"
                          />
                        </View>

                        <View style={styles.durationSummaryBanner}>
                          <Ionicons name="calendar-outline" size={16} color={COLORS.accent} />
                          <Text style={styles.durationSummaryBannerText}>
                            {language === 'en'
                              ? `Starts on ${formatLocalizedDate(startDate, language)} · Last dose on ${formatLocalizedDate(calculateEndDate(startDate, Number(durationDays) || 7), language)} (${durationDays || 7} days).`
                              : `${formatLocalizedDate(startDate, language)} tarihinde başlar · ${calculateEndDate(startDate, Number(durationDays) || 7)} tarihinde son doz (${durationDays || 7} gün).`}
                          </Text>
                        </View>
                      </View>
                    )}

                    {/* Per-medicine mute: no reminders at all for this medicine */}
                    <View style={[styles.settingRow, styles.muteRow]}>
                      <View style={styles.settingRowText}>
                        <Text style={styles.settingTitle}>{language === 'en' ? 'Mute reminders' : 'Bildirimleri sessize al'}</Text>
                        <Text style={styles.settingSub}>
                          {language === 'en'
                            ? 'No notifications for this medicine. It stays on Today; mark doses yourself.'
                            : 'Bu ilaç için hiç bildirim gelmez. Bugün ekranında kalır, dozları kendin işaretlersin.'}
                        </Text>
                      </View>
                      <Switch
                        value={muted}
                        onValueChange={val => { triggerHaptic(); setMuted(val); }}
                        trackColor={{ true: COLORS.accent, false: COLORS.switchTrackOff }}
                        accessibilityLabel={language === 'en' ? 'Mute reminders' : 'Bildirimleri sessize al'}
                      />
                    </View>
                      </>
                    )}
                  </>
                );
              })()}

              {/* Stock & Box */}
              <Text style={styles.inputLabel}>{t.stockTracking}</Text>
              <View style={styles.twoColRow}>
                <View style={styles.col}>
                  <Text style={styles.timeInputLabel}>{t.stockRemainingLabel}</Text>
                  <TextInput
                    style={styles.textInput}
                    value={stock}
                    onChangeText={v => setStock(v.replace(/[^0-9]/g, ''))}
                    placeholder="0"
                    placeholderTextColor={COLORS.textMuted}
                    keyboardType="numeric"
                  />
                </View>
                <View style={styles.col}>
                  <Text style={styles.timeInputLabel}>{t.stockThresholdLabel}</Text>
                  <TextInput
                    style={styles.textInput}
                    value={stockThreshold}
                    onChangeText={v => setStockThreshold(v.replace(/[^0-9]/g, ''))}
                    placeholder="5"
                    placeholderTextColor={COLORS.textMuted}
                    keyboardType="numeric"
                  />
                </View>
              </View>

              <TouchableOpacity
                style={styles.refillBtn}
                onPress={() => {
                  setStock(s => String((Number(s) || 0) + 30));
                  showNotice(
                    language === 'en' ? 'Box Added' : 'Kutu Eklendi',
                    language === 'en' ? '+30 units added to stock.' : '+30 tablet stoğa eklendi.',
                    language,
                  );
                }}
              >
                <Ionicons name="refresh" size={16} color={COLORS.accent} />
                <Text style={styles.refillBtnText}>{t.refill30}</Text>
              </TouchableOpacity>

              {/* Delete if editing */}
              {editingId && (
                <TouchableOpacity style={styles.deleteBtn} onPress={() => deleteDose(editingId)}>
                  <Ionicons name="trash-outline" size={18} color={COLORS.danger} />
                  <Text style={styles.deleteBtnText}>{t.delete}</Text>
                </TouchableOpacity>
              )}
            </ScrollView>
          </SafeAreaView>
        </Modal>

        {/* ITS Camera Scanner Modal */}
        <CameraScannerModal
          visible={scannerOpen}
          onClose={() => setScannerOpen(false)}
          onScanResult={handleScanResult}
          learnedMeds={learnedMeds}
          // Store builds keep scanned barcodes on the phone (local catalog only).
          serverUrl={IS_STORE_BUILD ? undefined : serverUrl}
          lang={language}
        />

        {/* Modern Calendar Picker Modal */}
        <CalendarModal
          visible={calendarOpen}
          selectedDate={calendarTarget === 'startDate' ? startDate : (calendarTarget === 'cycleStartDate' ? cycleStartDate : today)}
          title={calendarTitle}
          onSelect={handleDateSelected}
          onClose={() => setCalendarOpen(false)}
          lang={language}
        />

        {/* Multi-Appointment & Lab Test Editor Modal */}
        <AppointmentEditorModal
          visible={appointmentEditorOpen}
          appointment={editingAppointment}
          onClose={() => setAppointmentEditorOpen(false)}
          onSave={handleSaveAppointment}
          onDelete={handleDeleteAppointment}
          onOpenCalendar={(target, title) => openCalendarPicker(target, title)}
          externalSelectedDate={calendarAppointmentTarget}
          lang={language}
        />
      </View>
    </SafeAreaView>
  </SafeAreaProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.bg },
  container: { flex: 1, backgroundColor: COLORS.bg },
  header: { paddingHorizontal: SPACING.page, paddingTop: SPACING.sm, paddingBottom: SPACING.lg },
  brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: SPACING.md },
  brandLogo: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  brandText: { color: COLORS.accent, fontSize: TYPE.title, fontWeight: '800', letterSpacing: -0.3 },
  avatarBtn: { width: MIN_TOUCH, height: MIN_TOUCH, alignItems: 'flex-end', justifyContent: 'center', marginRight: -SPACING.xxs },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.surfaceAlt, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: COLORS.accent, fontSize: TYPE.body, fontWeight: '700' },
  headerTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerTitleCol: { flex: 1, minWidth: 0, marginRight: 12 },
  headerTitle: { fontSize: TYPE.display, fontWeight: '700', color: COLORS.text, letterSpacing: -0.4 },
  headerSubtitle: { fontSize: TYPE.bodySmall, color: COLORS.textSecondary, marginTop: 2 },
  progressBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: COLORS.surface, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8, flexShrink: 0 },
  progressText: { fontSize: 12, color: COLORS.textSecondary },
  addBtn: { width: MIN_TOUCH, height: MIN_TOUCH, borderRadius: RADII.button, backgroundColor: COLORS.accent, justifyContent: 'center', alignItems: 'center' },
  scrollArea: { flex: 1 },
  scrollContent: { paddingHorizontal: SPACING.page, paddingBottom: 110 },

  // Hero Card
  heroCard: { backgroundColor: COLORS.surface, borderRadius: RADII.card, paddingVertical: 10, paddingHorizontal: 12, alignItems: 'center', marginVertical: 6, borderWidth: 1, borderColor: COLORS.border },
  heroEyebrow: { color: COLORS.accent, fontSize: 11, fontWeight: '600', letterSpacing: 0.5 },
  heroTime: { fontSize: 32, fontWeight: '800', color: COLORS.text, marginVertical: 1 },
  heroName: { fontSize: 18, fontWeight: '700', color: COLORS.text, textAlign: 'center', lineHeight: 22 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, justifyContent: 'center', marginVertical: 4 },
  chipMeal: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.accentSoft, paddingVertical: 2.5, paddingHorizontal: 6, borderRadius: 8, borderWidth: 1, borderColor: COLORS.accentBorder },
  chipMealText: { color: COLORS.accent, fontSize: 11, fontWeight: '600' },
  chipForm: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.surface, paddingVertical: 2.5, paddingHorizontal: 6, borderRadius: 8 },
  chipFormText: { color: COLORS.text, fontSize: 11, fontWeight: '500' },
  chipCycle: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.accentSoft, paddingVertical: 2.5, paddingHorizontal: 6, borderRadius: 8 },
  chipCycleText: { color: COLORS.accent, fontSize: 11, fontWeight: '600' },
  chipStock: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.surface, paddingVertical: 2.5, paddingHorizontal: 6, borderRadius: 8 },
  chipStockText: { color: COLORS.textSecondary, fontSize: 11, fontWeight: '500' },
  chipStockLow: { backgroundColor: COLORS.warningSoft, borderColor: COLORS.warningBorder, borderWidth: 1 },
  chipStockLowText: { color: COLORS.warning, fontWeight: '700' },
  heroAmount: { fontSize: 12, color: COLORS.textSecondary, marginTop: 1, marginBottom: 6 },
  takeBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: COLORS.accent, width: '100%', height: 40, borderRadius: RADII.button },
  takeBtnText: { color: COLORS.onAccent, fontSize: 15, fontWeight: '700' },
  heroSecondaryActions: { flexDirection: 'row', gap: 6, width: '100%', marginTop: 6 },
  heroSecBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, height: 32, borderRadius: RADII.button, borderWidth: 1, borderColor: COLORS.borderStrong },
  heroSecBtnText: { color: COLORS.textSecondary, fontSize: 12, fontWeight: '500' },

  // Off-Cycle Box
  offCycleBox: { backgroundColor: COLORS.surface, borderRadius: RADII.card, padding: 14, borderWidth: 1, borderColor: COLORS.border, marginVertical: 12 },
  offCycleHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  offCycleHeaderText: { color: COLORS.accent, fontSize: 12, fontWeight: '700', letterSpacing: 0.5 },
  offCycleItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: COLORS.surface, padding: 10, borderRadius: 8, marginTop: 6 },
  offCycleItemName: { color: COLORS.text, fontSize: 14, fontWeight: '600' },
  offCycleItemSub: { color: COLORS.textSecondary, fontSize: 11, marginTop: 2 },
  offBadge: { backgroundColor: COLORS.surfaceMuted, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  offBadgeText: { color: COLORS.textSecondary, fontSize: 11, fontWeight: '600' },

  // Remaining & List
  sectionHeader: { marginTop: 16, marginBottom: 8, paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  sectionTitle: { color: COLORS.textSecondary, fontSize: 13, fontWeight: '600', letterSpacing: 0.5 },
  doseRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.border, gap: 12 },
  doseRowTime: { color: COLORS.text, fontSize: 16, fontWeight: '600', width: 50 },
  doseRowMain: { flex: 1 },
  doseRowName: { color: COLORS.text, fontSize: 15, fontWeight: '600' },
  doseRowSub: { color: COLORS.textSecondary, fontSize: 12, marginTop: 2 },
  quickTakeBtn: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: COLORS.accentBorder, justifyContent: 'center', alignItems: 'center' },
  quietEmpty: { color: COLORS.textSecondary, fontSize: 13, paddingVertical: 12 },

  // Taken Toggle
  takenToggle: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 14, marginTop: 10 },
  takenToggleText: { color: COLORS.textSecondary, fontSize: 14, flex: 1 },
  takenList: { backgroundColor: COLORS.surface, borderRadius: RADII.card, paddingHorizontal: 12, borderWidth: 1, borderColor: COLORS.border },

  // Meds Cards
  medsHeader: { marginVertical: 12 },
  medCard: { backgroundColor: COLORS.surface, borderRadius: RADII.card, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: COLORS.border },
  medCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  medCardTime: { color: COLORS.accent, fontSize: 14, fontWeight: '600' },
  medCardBadges: { flexDirection: 'row', gap: 6 },
  cycleTag: { backgroundColor: COLORS.accentSoft, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  cycleTagText: { color: COLORS.accent, fontSize: 11, fontWeight: '600' },
  cycleTagOff: { backgroundColor: COLORS.surfaceMuted },
  cycleTagOffText: { color: COLORS.textSecondary },
  stockPill: { backgroundColor: COLORS.surface, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  stockPillText: { color: COLORS.textSecondary, fontSize: 11, fontWeight: '600' },
  stockPillLow: { backgroundColor: COLORS.warningSoft },
  stockPillLowText: { color: COLORS.warning, fontWeight: '700' },
  medCardName: { color: COLORS.text, fontSize: 16, fontWeight: '600' },
  medCardSub: { color: COLORS.textSecondary, fontSize: 12, marginTop: 3 },
  fullAddBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: COLORS.surface, height: 48, borderRadius: RADII.button, marginTop: 10, borderWidth: 1, borderColor: COLORS.borderStrong },
  fullAddBtnText: { color: COLORS.text, fontSize: 14, fontWeight: '600' },

  // Adherence History Card
  adherenceCard: { backgroundColor: COLORS.surface, borderRadius: RADII.card, padding: 16, marginBottom: 20, borderWidth: 1, borderColor: COLORS.border },
  adherencePill: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  adherencePillText: { color: COLORS.accent, fontSize: 15, fontWeight: '700' },
  adherenceSub: { color: COLORS.textSecondary, fontSize: 12, marginTop: 4, marginBottom: 14 },
  weekStrip: { flexDirection: 'row', justifyContent: 'space-between' },
  weekPill: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 8, marginHorizontal: 2, backgroundColor: COLORS.surface },
  weekPillActive: { backgroundColor: COLORS.accentSoft, borderWidth: 1, borderColor: COLORS.accent },
  weekPillLabel: { color: COLORS.textSecondary, fontSize: 11 },
  weekPillNum: { color: COLORS.text, fontSize: 14, fontWeight: '700', marginVertical: 3 },
  weekDot: { width: 5, height: 5, borderRadius: 2.5 },
  dotComplete: { backgroundColor: COLORS.accent },
  dotToday: { borderWidth: 1, borderColor: COLORS.accent },

  // Settings List Menu & Navigation
  settingsSubHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    paddingVertical: 4,
  },
  settingsBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.button,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  settingsBackBtnText: {
    color: COLORS.accent,
    fontSize: 13,
    fontWeight: '700',
  },
  settingsSubHeaderTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '700',
    marginLeft: 12,
    flex: 1,
  },
  menuListCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    marginBottom: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  menuListItem: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.card,
  },
  menuIconBox: {
    width: 40,
    height: 40,
    borderRadius: RADII.button,
    backgroundColor: COLORS.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  menuTextContainer: {
    flex: 1,
    marginRight: 8,
  },
  menuItemTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
  },
  menuItemSub: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  menuListDivider: {
    height: 1,
    backgroundColor: COLORS.surfaceMuted,
    marginLeft: 64,
  },
  resetCard: {
    backgroundColor: COLORS.dangerSoft,
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
  },
  resetCardText: {
    color: COLORS.danger,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 14,
  },

  // Settings
  settingsContainer: { paddingTop: 10 },
  settingGroupHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 16, marginBottom: 8, paddingHorizontal: 4 },
  settingGroupTitle: { color: COLORS.textSecondary, fontSize: TYPE.caption, fontWeight: '700', letterSpacing: 0.8 },
  settingCard: { backgroundColor: COLORS.surface, borderRadius: RADII.card, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: COLORS.border },
  settingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  // Long descriptions must wrap instead of sliding under the switch at the row's right edge.
  settingRowText: { flex: 1, paddingRight: 12 },
  exactAlarmBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: SPACING.lg,
    padding: SPACING.card,
    minHeight: MIN_TOUCH,
    borderRadius: RADII.card,
    backgroundColor: COLORS.warningSoft,
  },
  exactAlarmBannerTitle: { color: COLORS.text, fontSize: 15, fontWeight: '700' },
  exactAlarmBannerText: { color: COLORS.warning, fontSize: 13, marginTop: 2 },
  exactAlarmBannerAction: { color: COLORS.warning, fontSize: 13, fontWeight: '700' },
  advancedToggle: {
    marginTop: 18,
    paddingVertical: 12,
    paddingHorizontal: 14,
    paddingRight: 40,
    borderRadius: RADII.card,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
  },
  advancedToggleText: { color: COLORS.accent, fontSize: 15, fontWeight: '700' },
  advancedToggleHint: { color: COLORS.textSecondary, fontSize: 12, marginTop: 2 },
  advancedToggleIcon: { position: 'absolute', right: 14, top: 14 },
  muteRow: { marginTop: 16, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 12 },
  settingTitle: { color: COLORS.text, fontSize: 15, fontWeight: '600' },
  settingSub: { color: COLORS.textSecondary, fontSize: 12, marginTop: 2 },
  settingDivider: { height: 1, backgroundColor: COLORS.surfaceMuted, marginVertical: 14 },
  profileInputRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface, borderRadius: 8, paddingHorizontal: 12, height: 42, borderWidth: 1, borderColor: COLORS.border, marginTop: 10 },
  profileInput: { flex: 1, color: COLORS.text, fontSize: 14, fontWeight: '600' },
  profileFieldLabel: { color: COLORS.textSecondary, fontSize: 12, fontWeight: '600', marginTop: 12, marginBottom: 2 },
  doctorCallBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: COLORS.success, borderRadius: RADII.button, paddingVertical: 10, paddingHorizontal: 14, marginTop: 12 },
  doctorCallBtnText: { color: COLORS.onAccent, fontSize: 13, fontWeight: '700' },
  appointmentCard: { backgroundColor: COLORS.surface, borderRadius: RADII.card, padding: 14, borderWidth: 1, borderColor: COLORS.border, marginTop: 10 },
  appointmentRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  appointmentDateText: { color: COLORS.text, fontSize: 14, fontWeight: '700' },
  appointmentPlaceholder: { color: COLORS.textMuted, fontSize: 14 },
  appointmentBadge: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, marginTop: 10 },
  appointmentBadgeText: { fontSize: 12, fontWeight: '700' },
  profileActionBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: RADII.button, paddingVertical: 13, marginTop: 10 },
  profileSaveBtn: { backgroundColor: COLORS.accent, borderWidth: 1, borderColor: COLORS.accent },
  profileSaveBtnText: { color: COLORS.onAccent, fontSize: 14, fontWeight: '700' },
  profileShareBtn: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.accentBorder },
  profileShareBtnText: { color: COLORS.accent, fontSize: 14, fontWeight: '700' },
  selectedPillBadge: { backgroundColor: COLORS.accentSoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, borderWidth: 1, borderColor: COLORS.accentBorder },
  selectedPillBadgeText: { color: COLORS.accent, fontSize: 11, fontWeight: '700' },
  chipSelector: { flexDirection: 'row', gap: 6, marginTop: 10 },
  choiceChip: { flex: 1, paddingVertical: 8, paddingHorizontal: 4, borderRadius: 8, backgroundColor: COLORS.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border },
  choiceChipActive: { backgroundColor: COLORS.accentSoft, borderColor: COLORS.accent },
  choiceChipText: { color: COLORS.textSecondary, fontSize: 11, fontWeight: '600', textAlign: 'center' },
  choiceChipTextActive: { color: COLORS.accent, fontWeight: '700' },
  resetBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 48, borderRadius: RADII.button, borderWidth: 1, borderColor: COLORS.dangerBorder, marginTop: 8, marginBottom: 20 },
  resetBtnText: { color: COLORS.danger, fontSize: 14, fontWeight: '600' },
  permBanner: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.warningSoft, padding: 12, borderRadius: 10, marginBottom: 14, borderWidth: 1, borderColor: COLORS.warningBorder },
  permBannerText: { color: COLORS.warning, fontSize: 12, flex: 1, marginLeft: 8, marginRight: 8 },
  permBannerBtn: { backgroundColor: COLORS.warning, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6 },
  permBannerBtnText: { color: COLORS.onAccent, fontSize: 12, fontWeight: '700' },
  testNotificationBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: COLORS.accent, height: 46, borderRadius: RADII.button, marginTop: 14 },
  testNotificationBtnText: { color: COLORS.onAccent, fontSize: 14, fontWeight: '700' },
  notifPreviewCard: { backgroundColor: COLORS.surface, borderRadius: RADII.card, padding: 14, marginTop: 14, borderWidth: 1, borderColor: COLORS.border },
  notifPreviewHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 },
  notifPreviewTag: { flexShrink: 1, color: COLORS.accent, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  previewSoundBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.surface, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, borderWidth: 1, borderColor: COLORS.border },
  previewSoundBadgeText: { color: COLORS.accent, fontSize: 11, fontWeight: '600' },
  notifPreviewContent: { flexDirection: 'row', alignItems: 'center' },
  notifPreviewIconCircle: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.accentSoft, alignItems: 'center', justifyContent: 'center' },
  notifPreviewTitle: { color: COLORS.text, fontSize: 14, fontWeight: '600' },
  notifPreviewBody: { color: COLORS.textSecondary, fontSize: 12, marginTop: 2 },

  // Sound section styles
  soundSection: { marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: COLORS.border },
  soundSectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  soundSectionTitle: { color: COLORS.textSecondary, fontSize: TYPE.caption, fontWeight: '700', letterSpacing: 0.8 },
  testSoundHeaderBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.accentSoft, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, borderWidth: 1, borderColor: COLORS.accentBorder },
  testSoundHeaderBtnText: { color: COLORS.accent, fontSize: 11, fontWeight: '700' },
  soundOptionsList: { gap: 8 },
  soundOptionCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface, padding: 12, borderRadius: RADII.card, borderWidth: 1, borderColor: COLORS.border },
  soundOptionCardActive: { borderColor: COLORS.accent, backgroundColor: COLORS.surface },
  soundOptionIconCircle: { width: 34, height: 34, borderRadius: 17, backgroundColor: COLORS.surface, alignItems: 'center', justifyContent: 'center' },
  soundOptionIconCircleActive: { backgroundColor: COLORS.accent },
  soundOptionTitle: { color: COLORS.text, fontSize: 13, fontWeight: '600' },
  soundOptionTitleActive: { color: COLORS.text },
  soundOptionBadge: { backgroundColor: COLORS.surfaceMuted, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  soundOptionBadgeActive: { backgroundColor: COLORS.accentSoft },
  soundOptionBadgeText: { color: COLORS.textSecondary, fontSize: 11, fontWeight: '600' },
  soundOptionBadgeTextActive: { color: COLORS.accent },
  soundOptionSub: { color: COLORS.textSecondary, fontSize: 11, marginTop: 2 },

  deviceSoundActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    padding: 14,
    borderRadius: RADII.button,
    marginTop: 12,
    borderWidth: 1.5,
    borderColor: COLORS.accentBorder,
  },
  deviceSoundActionIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deviceSoundActionTitle: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '700',
  },
  deviceSoundActionSub: {
    color: COLORS.text,
    fontSize: 11,
    marginTop: 3,
    lineHeight: 15,
  },
  deviceSoundTipCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: COLORS.bg,
    padding: 10,
    borderRadius: 8,
    marginTop: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  deviceSoundTipText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    lineHeight: 15,
    flex: 1,
  },

  // Language Options
  languageOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 4,
  },
  languageOptionCardActive: {},
  languageOptionTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
  },
  languageOptionSub: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 3,
  },
  languageDefaultBadge: {
    backgroundColor: COLORS.accentSoft,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginLeft: 8,
  },
  languageDefaultBadgeText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: '600',
  },

  // Empty Card
  emptyCard: { backgroundColor: COLORS.surface, borderRadius: RADII.card, padding: 24, alignItems: 'center', marginVertical: 12, borderWidth: 1, borderColor: COLORS.border },
  emptyCardTitle: { color: COLORS.text, fontSize: 18, fontWeight: '700', marginTop: 10 },
  emptyCardSub: { color: COLORS.textSecondary, fontSize: 13, marginTop: 4 },

  // Bottom Navigation
  bottomNav: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 75, backgroundColor: COLORS.surface, borderTopWidth: 1, borderTopColor: COLORS.border, paddingBottom: Platform.OS === 'ios' ? 15 : 5, justifyContent: 'center' },
  bottomNavInner: { flexDirection: 'row', flex: 1, justifyContent: 'space-around', alignItems: 'center' },
  navItem: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: MIN_TOUCH },
  navLabel: { color: COLORS.textSecondary, fontSize: TYPE.micro + 1, marginTop: 4, fontWeight: '500' },
  navLabelActive: { color: COLORS.accent, fontWeight: '700' },

  // Toast
  toast: { position: 'absolute', bottom: 85, left: 16, right: 16, maxWidth: 560, alignSelf: 'center', backgroundColor: COLORS.accentSoft, padding: 12, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: COLORS.accentBorder },
  toastText: { color: COLORS.text, fontSize: 13, flex: 1, marginRight: 8 },
  toastUndo: { color: COLORS.accent, fontSize: 13, fontWeight: '700' },

  // Floating Push Banner
  notifRepeatNagBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: COLORS.accentSoft, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, marginTop: 8, alignSelf: 'flex-start', borderWidth: 1, borderColor: COLORS.accentBorder },
  notifRepeatNagBadgeText: { color: COLORS.accent, fontSize: 11, fontWeight: '600' },

  // Modal
  modalSafe: { flex: 1, backgroundColor: COLORS.bg },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  modalTitle: { color: COLORS.text, fontSize: 17, fontWeight: '700' },
  modalSaveBtn: { color: COLORS.accent, fontSize: 16, fontWeight: '700' },
  modalScroll: { flex: 1 },
  modalContent: { padding: 16, paddingBottom: 60 },
  inputLabel: { color: COLORS.textSecondary, fontSize: 13, fontWeight: '600', marginTop: 14, marginBottom: 6 },
  textInput: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, padding: 12, color: COLORS.text, fontSize: 15 },
  selectorGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  selectorBtn: { flex: 1, minWidth: '45%', backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, paddingVertical: 10, alignItems: 'center', borderRadius: RADII.button },
  selectorBtnActive: { backgroundColor: COLORS.accentSoft, borderColor: COLORS.accent },
  selectorBtnText: { color: COLORS.textSecondary, fontSize: 12 },
  selectorBtnTextActive: { color: COLORS.accent, fontWeight: '600' },
  timePickersRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  timeInputCol: { flex: 1 },
  timeInputLabel: { color: COLORS.textSecondary, fontSize: 11, marginBottom: 4 },
  timeInput: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, padding: 10, color: COLORS.text, fontSize: 15, textAlign: 'center' },
  cycleBox: { backgroundColor: COLORS.surface, borderRadius: RADII.card, padding: 12, borderWidth: 1, borderColor: COLORS.border, marginTop: 8 },
  cycleBoxTitle: { color: COLORS.accent, fontSize: 12, fontWeight: '700', marginBottom: 8 },
  presetRow: { flexDirection: 'row', gap: 6, marginBottom: 8, flexWrap: 'wrap' },
  presetBtn: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 6 },
  presetBtnHighlight: { borderColor: COLORS.accentBorder, backgroundColor: COLORS.accentSoft },
  presetBtnText: { color: COLORS.textSecondary, fontSize: 11 },
  presetBtnHighlightText: { color: COLORS.accent, fontSize: 11, fontWeight: '700' },
  twoColRow: { flexDirection: 'row', gap: 10 },
  col: { flex: 1 },
  phaseCard: { backgroundColor: COLORS.surface, borderRadius: 8, padding: 10, marginTop: 6, borderWidth: 1, borderColor: COLORS.border },
  phaseCardBadge: { color: COLORS.accent, fontSize: 11, fontWeight: '700', marginBottom: 6 },
  refillBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 42, borderRadius: RADII.button, borderWidth: 1, borderColor: COLORS.accentBorder, backgroundColor: COLORS.accentSoft, marginTop: 10 },
  refillBtnText: { color: COLORS.accent, fontSize: 13, fontWeight: '600' },
  deleteBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 46, borderRadius: RADII.button, borderWidth: 1, borderColor: COLORS.dangerBorder, marginTop: 24 },
  deleteBtnText: { color: COLORS.danger, fontSize: 14, fontWeight: '600' },

  // Professional Time Section Styles
  timeSectionBox: { backgroundColor: COLORS.surface, borderRadius: RADII.card, padding: 14, borderWidth: 1, borderColor: COLORS.border, marginTop: 14 },
  timeSectionHeader: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 10 },
  timeSectionTitle: { color: COLORS.text, fontSize: 14, fontWeight: '700' },
  timeSectionSub: { color: COLORS.textSecondary, fontSize: 11, marginTop: 2 },
  addSlotMiniBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: MIN_TOUCH, backgroundColor: COLORS.accentSoft, paddingHorizontal: 12, borderRadius: RADII.button, borderWidth: 1, borderColor: COLORS.accent },
  addSlotMiniBtnText: { color: COLORS.accent, fontSize: 12, fontWeight: '700' },
  doseCountSelectorRow: { flexDirection: 'row', gap: 6, marginBottom: 12 },
  doseCountChip: { flex: 1, minHeight: 56, paddingVertical: 6, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', borderRadius: RADII.button, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
  doseCountChipActive: { backgroundColor: COLORS.accentSoft, borderColor: COLORS.accent },
  doseCountChipText: { color: COLORS.text, fontSize: TYPE.bodySmall, fontWeight: '700', textAlign: 'center' },
  doseCountChipTextActive: { color: COLORS.accent },
  doseCountChipHint: { color: COLORS.textSecondary, fontSize: TYPE.micro, textAlign: 'center', marginTop: 2 },
  doseCountChipHintActive: { color: COLORS.accent },
  timeSlotCard: { backgroundColor: COLORS.surface, borderRadius: RADII.card, padding: 12, marginBottom: 10, borderWidth: 1, borderColor: COLORS.border },
  timeSlotCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  timeSlotBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: COLORS.accentSoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  timeSlotBadgeText: { color: COLORS.accent, fontSize: 11, fontWeight: '700' },
  removeSlotBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingVertical: 2 },
  removeSlotBtnText: { color: COLORS.danger, fontSize: 11 },
  timeStepperRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 10 },
  timeStepperStack: { gap: 10 },
  stepBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: COLORS.surfaceMuted, minHeight: MIN_TOUCH, paddingHorizontal: 4, borderRadius: RADII.button, borderWidth: 1, borderColor: COLORS.borderStrong },
  stepBtnText: { color: COLORS.accent, fontSize: 12, fontWeight: '600' },
  dualClockContainer: {
    flex: 2.2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dualClockContainerStacked: {
    flex: 0,
    alignSelf: 'stretch',
  },
  clockBox: {
    flex: 1,
    minHeight: 56,
    backgroundColor: COLORS.bg,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
    paddingHorizontal: 4,
  },
  clockBoxFocused: {
    borderColor: COLORS.accent,
    backgroundColor: COLORS.accentSoft,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.35,
    shadowRadius: 5,
    elevation: 3,
  },
  clockBoxLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: COLORS.textMuted,
    marginBottom: -2,
  },
  clockBoxLabelFocused: {
    color: COLORS.accent,
  },
  clockDigitInput: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
    minWidth: 38,
    padding: 0,
    letterSpacing: 1,
  },
  clockSeparator: {
    color: COLORS.accent,
    fontSize: 22,
    fontWeight: '900',
    marginHorizontal: 1,
    paddingBottom: 2,
  },
  slotPresetsRow: { flexDirection: 'row', gap: 6 },
  slotPresetChip: { flex: 1, minHeight: MIN_TOUCH, paddingVertical: 4, paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center', borderRadius: RADII.sm, backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
  slotPresetChipActive: { backgroundColor: COLORS.accentSoft, borderColor: COLORS.accent },
  slotPresetChipTime: { color: COLORS.text, fontSize: TYPE.caption, fontWeight: '700', textAlign: 'center' },
  slotPresetChipText: { color: COLORS.textSecondary, fontSize: TYPE.micro, textAlign: 'center' },
  slotPresetChipTextActive: { color: COLORS.accent, fontWeight: '700' },

  // Duration Badges & Boxes
  durationSummaryBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: COLORS.surface, padding: 10, borderRadius: 8, marginTop: 10, borderWidth: 1, borderColor: COLORS.border },
  durationSummaryBannerText: { color: COLORS.text, fontSize: 12, flex: 1 },
  chipDuration: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.accentSoft, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, borderWidth: 1, borderColor: COLORS.accentBorder },
  chipDurationExpired: { backgroundColor: COLORS.surface, borderColor: COLORS.borderStrong },
  chipDurationText: { color: COLORS.accent, fontSize: 11, fontWeight: '700' },
  durationTag: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.accentSoft, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  durationTagExpired: { backgroundColor: COLORS.surfaceMuted },
  durationTagText: { color: COLORS.accent, fontSize: 11, fontWeight: '700' },
  durationTagTextExpired: { color: COLORS.textSecondary },
  medCardDurationRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  medCardDurationText: { color: COLORS.accent, fontSize: 11 },
  completedBox: { backgroundColor: COLORS.successSoft, borderRadius: 10, padding: 12, borderWidth: 1, borderColor: COLORS.successBorder, marginTop: 14 },
  completedHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  completedHeaderText: { color: COLORS.success, fontSize: 12, fontWeight: '700' },
  completedItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6, borderTopWidth: 1, borderTopColor: COLORS.successBorder },
  completedItemName: { color: COLORS.text, fontSize: 13, fontWeight: '600' },
  completedItemSub: { color: COLORS.textSecondary, fontSize: 11, marginTop: 2 },
  completedBadge: { backgroundColor: COLORS.successSoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, borderWidth: 1, borderColor: COLORS.success },
  completedBadgeText: { color: COLORS.success, fontSize: 11, fontWeight: '700' },

  // Reliability & Device Protection Styles
  reliabilityStatusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.accentSoft,
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  reliabilityStatusLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  reliabilityStatusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.success,
  },
  reliabilityStatusText: {
    color: COLORS.success,
    fontSize: 12,
    fontWeight: '600',
  },
  reliabilityStatusAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  reliabilityStatusActionText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: '700',
  },
  reliabilityItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
  },
  reliabilityItemIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  reliabilityActionBtn: {
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accent,
    borderRadius: RADII.button,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  reliabilityActionBtnText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: '700',
  },
  reliabilityStatusPillActive: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.accentSoft,
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  reliabilityStatusPillActiveText: {
    color: COLORS.success,
    fontSize: 11,
    fontWeight: '700',
  },
  reliabilityTestBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.accent,
    minHeight: 46,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: RADII.button,
    marginTop: 14,
  },
  reliabilityTestBtnText: {
    color: COLORS.onAccent,
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
    textAlign: 'center',
  },
  scanBarcodeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    padding: 12,
    borderRadius: RADII.button,
    marginBottom: 16,
  },
  scanBarcodeIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanBarcodeBtnTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '700',
  },
  scanBarcodeBtnSub: {
    color: COLORS.text,
    fontSize: 11,
    marginTop: 2,
    lineHeight: 15,
  },
  scannedInfoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    borderRadius: 10,
    padding: 10,
    marginBottom: 14,
  },
  scannedInfoTitle: {
    color: COLORS.success,
    fontSize: 12,
    fontWeight: '700',
  },
  scannedInfoSub: {
    color: COLORS.accent,
    fontSize: 11,
    marginTop: 2,
  },
  scannedClearBtn: {
    padding: 4,
  },
  syncCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    marginBottom: 16,
  },
  syncCardDesc: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 12,
  },
  syncStatusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 8,
    marginVertical: 10,
  },
  syncStatusSuccess: {
    backgroundColor: COLORS.successSoft,
    borderWidth: 1,
    borderColor: COLORS.successBorder,
  },
  syncStatusError: {
    backgroundColor: COLORS.dangerSoft,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
  },
  syncStatusNeutral: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  syncStatusText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  syncActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  syncPrimaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.accent,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADII.button,
  },
  syncPrimaryBtnText: {
    color: COLORS.onAccent,
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
    textAlign: 'center',
  },
  syncSecondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADII.button,
  },
  syncSecondaryBtnText: {
    color: COLORS.accent,
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
    textAlign: 'center',
  },
  backupExportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    height: 46,
    borderRadius: RADII.button,
    marginTop: 4,
  },
  backupExportBtnText: {
    color: COLORS.accent,
    fontSize: 13.5,
    fontWeight: '700',
  },

  // Diagnostics Styles
  diagActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 42,
    borderRadius: RADII.button,
    borderWidth: 1,
  },
  diagActionBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  diagTestBtn: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: RADII.button,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  diagTestBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  diagCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.card,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },

  // Date Picker Card Styles
  datePickerCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.card,
    padding: 12,
    marginTop: 10,
    marginBottom: 4,
  },
  datePickerInfo: {
    marginBottom: 8,
  },
  datePickerLabel: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '700',
  },
  datePickerHint: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  datePickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: RADII.button,
  },
  datePickerBtnText: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  datePickerChangeBadge: {
    backgroundColor: COLORS.accentSoft,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  datePickerChangeBadgeText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: '700',
  },

  // Carousel Hero Styles
  carouselContainer: {
    marginVertical: 10,
  },
  carouselHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  carouselSessionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.surface,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  carouselSessionBadgeText: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: '700',
  },
  carouselDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  carouselDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.surfaceMuted,
  },
  carouselDotActive: {
    width: 16,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.accent,
  },
  carouselCounterText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '600',
    marginLeft: 4,
  },
  carouselScrollContent: {
    paddingVertical: 2,
  },
  heroCarouselCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    paddingVertical: 9,
    paddingHorizontal: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
    marginBottom: 2,
  },
  timingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.accentSoft,
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  timingBadgeText: {
    color: COLORS.accent,
    fontSize: 11,
    fontWeight: '700',
  },
  timingBadgeOverdue: {
    backgroundColor: COLORS.warningSoft,
    borderColor: COLORS.warningBorder,
  },
  timingBadgeTextOverdue: {
    color: COLORS.warning,
  },
  cardPageBadge: {
    backgroundColor: COLORS.surfaceMuted,
    paddingVertical: 1.5,
    paddingHorizontal: 6,
    borderRadius: 6,
  },
  cardPageBadgeText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  heroVisualPillBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: COLORS.surface,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 8,
    width: '100%',
    marginVertical: 3,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  heroVisualFormText: {
    color: COLORS.text,
    fontSize: 11,
    fontWeight: '600',
  },
  heroInstructionText: {
    color: COLORS.accent,
    fontSize: 11,
    fontStyle: 'italic',
    textAlign: 'center',
    width: '100%',
    marginBottom: 3,
  },
  takeAllSessionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.accent,
    borderRadius: RADII.button,
    height: 36,
    marginTop: 6,
  },
  takeAllSessionBtnText: {
    color: COLORS.onAccent,
    fontSize: 13,
    fontWeight: '700',
  },

  // Overdue & Meal Guidance Box Styles
  guidanceBox: {
    width: '100%',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 8,
    marginVertical: 3,
    borderWidth: 1,
  },
  guidanceBoxWarning: {
    backgroundColor: COLORS.warningSoft,
    borderColor: COLORS.warningBorder,
  },
  guidanceBoxCritical: {
    backgroundColor: COLORS.dangerSoft,
    borderColor: COLORS.dangerBorder,
  },
  guidanceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 1,
  },
  guidanceTitle: {
    fontSize: 11,
    fontWeight: '700',
  },
  guidanceTitleWarning: {
    color: COLORS.warning,
  },
  guidanceTitleCritical: {
    color: COLORS.danger,
  },
  guidanceMessage: {
    color: COLORS.text,
    fontSize: 11,
    lineHeight: 13,
    width: '100%',
  },

  updateCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.card,
    padding: 16,
    marginTop: 14,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  updateHeaderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    rowGap: 12,
  },
  updateTextBox: {
    flex: 1,
    marginLeft: 12,
    marginRight: 8,
  },
  updateIconBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  updateTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.text,
  },
  updateSub: {
    fontSize: 11,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  checkUpdateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.accent,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.button,
  },
  checkUpdateBtnStacked: {
    width: '100%',
    justifyContent: 'center',
    paddingVertical: 10,
  },
  checkUpdateBtnText: {
    color: COLORS.onAccent,
    fontSize: 12,
    fontWeight: '700',
  },
  updateAlertBox: {
    backgroundColor: COLORS.infoSoft,
    borderRadius: 10,
    padding: 12,
    marginTop: 14,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  updateAlertTitle: {
    color: COLORS.accent,
    fontSize: 13,
    fontWeight: '700',
  },
  updateAlertNotes: {
    color: COLORS.accent,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 6,
  },
  downloadUpdateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.accent,
    paddingVertical: 10,
    borderRadius: RADII.button,
    marginTop: 10,
  },
  downloadUpdateBtnText: {
    color: COLORS.onAccent,
    fontSize: 13,
    fontWeight: '700',
  },
  upToDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  upToDateText: {
    color: COLORS.success,
    fontSize: 12,
    fontWeight: '500',
  },
});
