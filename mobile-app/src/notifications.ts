let notificationIds: Record<string,string> = {};
export function setNotificationIdMap(map:Record<string,string>){ notificationIds=map; }
function notificationId(value:unknown):string|number|undefined {
 if(value===undefined)return undefined;
 return notificationIds[String(value)] ?? (typeof value==='number'?value:String(value));
}
import * as Notifications from 'expo-notifications';
import { Linking, Platform, Vibration } from 'react-native';

import { localDateKey, dateFromKey, getCycleInfo, isDoseActive, slotStatus, type Dose, type AppointmentItem } from './medicationPlan';

export type NotificationDose = Omit<Dose, 'status'> & { status?: Dose['status'] };

// Scheduling and cancellation must not interleave across rapid state changes.
let notificationQueue: Promise<unknown> = Promise.resolve();
function serializeNotifications<T>(operation: () => Promise<T>): Promise<T> {
  const result = notificationQueue.then(operation);
  notificationQueue = result.catch(() => undefined);
  return result;
}

export type DoseStatusChecker = (doseId: string | number, timeStr?: string, date?: string) => boolean;
let isDoseConfirmedTaken: DoseStatusChecker | null = null;

export function registerDoseStatusChecker(checker: DoseStatusChecker | null): void {
  isDoseConfirmedTaken = checker;
}

export type NotificationSoundType = 'default' | 'alarm' | 'gentle' | 'chime' | 'system_custom' | 'silent';

export interface SoundProfileOption {
  id: NotificationSoundType;
  title: string;
  description: string;
  icon: string;
  badge: string;
}

export const NOTIFICATION_CATEGORY_MED_ACTIONS = 'medication-reminder-actions';
export const ACTION_TAKEN = 'ACTION_TAKEN';
export const ACTION_SNOOZE = 'ACTION_SNOOZE';
export const ACTION_SKIP = 'ACTION_SKIP';

export const NOTIFICATION_CATEGORY_APPOINTMENT_ACTIONS = 'appointment-reminder-actions';
export const ACTION_APPT_SNOOZE_1H = 'ACTION_APPT_SNOOZE_1H';
export const ACTION_APPT_SNOOZE_3H = 'ACTION_APPT_SNOOZE_3H';
export const ACTION_APPT_DONE = 'ACTION_APPT_DONE';

export const mealLabels: Record<string, string> = {
  tok: 'Tok karnına',
  ac: 'Aç karnına',
  yemekle: 'Yemekle birlikte',
  farketmez: 'Aç/tok fark etmez',
};

export const mealLabelsEn: Record<string, string> = {
  tok: 'After meal',
  ac: 'Before meal',
  yemekle: 'With meal',
  farketmez: 'With or without food',
};

export const formLabels: Record<string, string> = {
  tablet: 'Tablet',
  kapsul: 'Kapsül',
  damla: 'Damla',
  surup: 'Şurup',
};

export const formLabelsEn: Record<string, string> = {
  tablet: 'Tablet',
  kapsul: 'Capsule',
  damla: 'Drops',
  surup: 'Syrup',
};

export const SOUND_PROFILE_OPTIONS: SoundProfileOption[] = [
  {
    id: 'default',
    title: 'Varsayılan Sistem Sesi',
    description: 'Cihazın standart sistem bildirim melodisi',
    icon: 'notifications',
    badge: 'Sistem',
  },
  {
    id: 'alarm',
    title: 'Alarm & Zil Tonu',
    description: 'Belirgin ve yüksek öncelikli özel alarm melodisi',
    icon: 'alarm',
    badge: 'Alarm',
  },
  {
    id: 'gentle',
    title: 'Kibar Hatırlatıcı',
    description: 'Hafif, nazik ve dinlendirici melodik ton',
    icon: 'musical-notes',
    badge: 'Nazik',
  },
  {
    id: 'chime',
    title: 'Kristal Zil',
    description: 'Net ve parlak yüksek frekanslı zil sesi',
    icon: 'sparkles',
    badge: 'Çan',
  },
  {
    id: 'system_custom',
    title: 'Cihaz Sistem Sesi (Özel)',
    description: 'Telefonunuzun kendi ses kütüphanesinden seçtiğiniz melodi',
    icon: 'phone-portrait-outline',
    badge: 'Cihazdan',
  },
  {
    id: 'silent',
    title: 'Sessiz (Titreşim)',
    description: 'Yalnızca ritmik titreşim ile sessiz uyarı',
    icon: 'volume-mute',
    badge: 'Sessiz',
  },
];

export const SOUND_CHANNELS: Record<
  NotificationSoundType,
  {
    id: string;
    name: string;
    sound: string | null;
    importance: Notifications.AndroidImportance;
    audioUsage?: Notifications.AndroidAudioUsage;
    description: string;
  }
> = {
  default: {
    id: 'medication-channel-default-v2',
    name: 'İlaç Hatırlatıcı (Varsayılan Ses)',
    sound: 'default',
    importance: Notifications.AndroidImportance.MAX,
    audioUsage: Notifications.AndroidAudioUsage.NOTIFICATION,
    description: 'Standart sistem bildirim melodisi ile uyarı',
  },
  alarm: {
    id: 'medication-channel-alarm-v2',
    name: 'İlaç Hatırlatıcı (Alarm & Zil)',
    sound: 'med_alarm.wav',
    importance: Notifications.AndroidImportance.MAX,
    audioUsage: Notifications.AndroidAudioUsage.ALARM,
    description: 'Belirgin ve yüksek öncelikli alarm tonu',
  },
  gentle: {
    id: 'medication-channel-gentle-v2',
    name: 'İlaç Hatırlatıcı (Kibar Ton)',
    sound: 'med_gentle.wav',
    importance: Notifications.AndroidImportance.HIGH,
    audioUsage: Notifications.AndroidAudioUsage.NOTIFICATION_EVENT,
    description: 'Hafif ve nazik bildirim tonu',
  },
  chime: {
    id: 'medication-channel-chime-v2',
    name: 'İlaç Hatırlatıcı (Kristal Zil)',
    sound: 'med_chime.wav',
    importance: Notifications.AndroidImportance.MAX,
    audioUsage: Notifications.AndroidAudioUsage.NOTIFICATION,
    description: 'Net ve parlak kristal zil tonu',
  },
  system_custom: {
    id: 'medication-channel-custom-v2',
    name: 'İlaç Hatırlatıcı (Cihazdan Özel Ses)',
    sound: 'default',
    importance: Notifications.AndroidImportance.MAX,
    audioUsage: Notifications.AndroidAudioUsage.NOTIFICATION,
    description: 'Telefonun Android ayarlarından seçilen zil veya bildirim sesi',
  },
  silent: {
    id: 'medication-channel-silent-v2',
    name: 'İlaç Hatırlatıcı (Sessiz)',
    sound: null,
    importance: Notifications.AndroidImportance.DEFAULT,
    description: 'Sessiz mod, yalnızca titreşim',
  },
};

export const URGENT_REPEAT_CHANNEL_ID = 'medication-channel-urgent-v2';

// Channel names show in Android's notification settings; they follow the app language.
const CHANNEL_TEXT_EN: Record<NotificationSoundType, { name: string; description: string }> = {
  default: { name: 'Medication Reminder (Default Sound)', description: 'Alert with the standard notification sound' },
  alarm: { name: 'Medication Reminder (Alarm Tone)', description: 'Distinct, high-priority alarm tone' },
  gentle: { name: 'Medication Reminder (Gentle Tone)', description: 'Soft, gentle notification tone' },
  chime: { name: 'Medication Reminder (Crystal Chime)', description: 'Clear, bright chime' },
  system_custom: { name: 'Medication Reminder (Device Sound)', description: 'Ringtone or notification sound chosen in Android settings' },
  silent: { name: 'Medication Reminder (Silent)', description: 'Silent mode, vibration only' },
};

function channelText(type: NotificationSoundType, lang: 'tr' | 'en'): { name: string; description: string } {
  return lang === 'en' ? CHANNEL_TEXT_EN[type] : SOUND_CHANNELS[type];
}

/**
 * Builds rich notification title and multiline body containing
 * medicine name, dosage, meal condition, instructions, and stock status.
 */
export function buildNotificationContent(
  dose: NotificationDose,
  options: {
    privateMode?: boolean;
    hideDoseAmount?: boolean;
    isRepeat?: boolean;
    repeatIndex?: number;
    timeStr?: string;
    lang?: 'tr' | 'en';
  }
): { title: string; body: string } {
  const { privateMode = false, hideDoseAmount = false, isRepeat = false, repeatIndex = 1, lang = 'tr' } = options;
  const isEn = lang === 'en';

  if (privateMode) {
    return {
      title: isRepeat
        ? (isEn ? '⚠️ WARNING: Medication Time (Pending Confirmation)' : '⚠️ UYARI: İlaç Vakti (Onay Bekliyor)')
        : (isEn ? '⏰ Medication Time' : '⏰ İlaç Vakti'),
      body: isRepeat
        ? (isEn ? 'Your scheduled medication has not been confirmed yet. Please take your medication.' : 'Planlı ilacınız henüz onaylanmadı. Lütfen ilacınızı alınız.')
        : (isEn ? 'It is time to take your scheduled medication.' : 'Planlı ilacınızı alma zamanı geldi.'),
    };
  }

  const title = isRepeat
    ? (isEn ? `⚠️ WARNING: ${dose.name} Not Taken Yet! (+${repeatIndex * 3} min)` : `⚠️ UYARI: ${dose.name} Henüz İçilmedi! (+${repeatIndex * 3} dk)`)
    : (isEn ? `⏰ ${dose.name} Time${hideDoseAmount ? '' : ` (${dose.amount})`}` : `⏰ ${dose.name} Vakti${hideDoseAmount ? '' : ` (${dose.amount})`}`);

  const lines: string[] = [];

  // Line 1: Dosage, meal timing & medicine form
  const mealsMap = isEn ? mealLabelsEn : mealLabels;
  const formsMap = isEn ? formLabelsEn : formLabels;
  const meal = dose.mealCondition ? (mealsMap[dose.mealCondition] ?? dose.mealCondition) : (isEn ? 'On time' : 'Zamanında');
  const form = dose.form ? (formsMap[dose.form] ?? dose.form) : '';
  const formStr = form ? ` (${form})` : '';
  const amountStr = hideDoseAmount ? (isEn ? 'Scheduled dose' : 'Planlı doz') : dose.amount;
  lines.push(isEn ? `💊 Dose: ${amountStr} · ${meal}${formStr}` : `💊 Doz: ${amountStr} · ${meal}${formStr}`);

  // Line 2: Clinical instructions / notes
  if (dose.instructions && dose.instructions.trim().length > 0) {
    lines.push(isEn ? `ℹ️ Instructions: ${dose.instructions.trim()}` : `ℹ️ Talimat: ${dose.instructions.trim()}`);
  }

  // Line 3: Stock status & critical threshold warning
  if (dose.stock !== undefined) {
    const threshold = dose.stockThreshold !== undefined ? dose.stockThreshold : 5;
    const isCritical = dose.stock <= threshold;
    const unitStr = isEn ? (dose.stock === 1 ? 'unit' : 'units') : 'adet';
    const critStr = isEn ? ' ⚠️ (Critical Level!)' : ' ⚠️ (Kritik Seviye!)';
    lines.push(isEn ? `📦 Remaining Stock: ${dose.stock} ${unitStr}${isCritical ? critStr : ''}` : `📦 Kalan Stok: ${dose.stock} adet${isCritical ? critStr : ''}`);
  }

  // Line 4: Call to action or 3-minute repeat persistent warning (always sound + vibration)
  if (isRepeat) {
    lines.push(isEn ? `⚠️ This medication has not been confirmed! You will be alerted every 3 minutes with sound and vibration until confirmed.` : `⚠️ Bu ilaç henüz onaylanmadı! Onaylanana kadar her 3 dakikada bir sesli ve titreşimli uyarılacaksınız.`);
  } else {
    lines.push(isEn ? `🔔 Please take it when it is time and confirm in the app.` : `🔔 Vakti geldiğinde alıp uygulamadan onaylayınız.`);
  }

  return {
    title,
    body: lines.join('\n'),
  };
}

/**
 * Opens Android system settings for this channel or app so the user
 * can select any device ringtone or system sound from their phone.
 */
export async function openChannelNotificationSettings(channelId?: string): Promise<boolean> {
  if (Platform.OS !== 'android') {
    await Linking.openSettings();
    return true;
  }

  const packageName = 'com.aykuttepe.rutin';
  const targetChannelId = channelId ?? 'medication-channel-custom-v2';

  try {
    await Linking.sendIntent('android.settings.CHANNEL_NOTIFICATION_SETTINGS', [
      { key: 'android.provider.extra.APP_PACKAGE', value: packageName },
      { key: 'android.provider.extra.CHANNEL_ID', value: targetChannelId },
    ]);
    return true;
  } catch {
    try {
      await Linking.sendIntent('android.settings.APP_NOTIFICATION_SETTINGS', [
        { key: 'android.provider.extra.APP_PACKAGE', value: packageName },
      ]);
      return true;
    } catch {
      await Linking.openSettings();
      return true;
    }
  }
}

/**
 * Opens Android battery optimization exemption prompt/settings so the app
 * is not killed or throttled by Android Doze Mode during sleep.
 */
export async function openBatteryOptimizationSettings(allowDirectRequest = true): Promise<boolean> {
  if (Platform.OS !== 'android') {
    await Linking.openSettings();
    return true;
  }

  const packageName = 'com.aykuttepe.rutin';
  try {
    // The one-tap exemption dialog needs REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, which store builds omit.
    if (!allowDirectRequest) throw new Error('direct battery exemption request unavailable');
    await Linking.sendIntent('android.settings.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS', [
      { key: 'android.provider.extra.APP_PACKAGE', value: packageName },
    ]);
    return true;
  } catch {
    try {
      await Linking.sendIntent('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS');
      return true;
    } catch {
      await Linking.openSettings();
      return true;
    }
  }
}

/**
 * Opens Android 12+ Exact Alarm settings page so alarms can trigger
 * with exact-second accuracy.
 */
export async function openExactAlarmSettings(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    await Linking.openSettings();
    return true;
  }

  const packageName = 'com.aykuttepe.rutin';
  try {
    await Linking.sendIntent('android.settings.REQUEST_SCHEDULE_EXACT_ALARM', [
      { key: 'android.provider.extra.APP_PACKAGE', value: packageName },
    ]);
    return true;
  } catch {
    try {
      await Linking.sendIntent('android.settings.APPLICATION_DETAILS_SETTINGS', [
        { key: 'android.provider.extra.APP_PACKAGE', value: packageName },
      ]);
      return true;
    } catch {
      await Linking.openSettings();
      return true;
    }
  }
}

const createNotificationHandler = (shouldPlaySound: boolean) => async (notif: Notifications.Notification) => {
  try {
    const data = notif.request?.content?.data as any;
    const doseId = data?.doseId !== undefined ? notificationId(data.doseId) : undefined;
    const timeStr = data?.time as string | undefined;
    const isRepeat = data?.isRepeat as boolean | undefined;

    // If this is a repeat warning notification AND the dose is ALREADY taken or skipped:
    if (isRepeat && doseId !== undefined && isDoseConfirmedTaken && isDoseConfirmedTaken(doseId, timeStr, data?.date)) {
      try {
        await Notifications.dismissNotificationAsync(notif.request.identifier);
      } catch {}
      return {
        shouldShowAlert: false,
        shouldPlaySound: false,
        shouldSetBadge: false,
        shouldShowBanner: false,
        shouldShowList: false,
        priority: Notifications.AndroidNotificationPriority.MIN,
      };
    }
  } catch {}

  return {
    shouldShowAlert: true,
    shouldPlaySound,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
    priority: Notifications.AndroidNotificationPriority.MAX,
  };
};

// Initial setup for foreground notification presentation
try {
  Notifications.setNotificationHandler({
    handleNotification: createNotificationHandler(true),
  });
} catch {
  // safe fallback
}

export function updateNotificationHandler(
  soundEnabled: boolean,
  soundType: NotificationSoundType = 'default'
): void {
  const shouldPlaySound = soundEnabled && soundType !== 'silent';
  try {
    Notifications.setNotificationHandler({
      handleNotification: createNotificationHandler(shouldPlaySound),
    });
  } catch {
    // safe fallback
  }
}

/** Registers action buttons and channels. Called again when language or snooze duration changes: Android and iOS keep
 * the ids, and only labels, channel names and descriptions are updated. */
export async function initNotifications(lang: 'tr' | 'en' = 'tr', snoozeMinutes = 3): Promise<void> {
  const isEn = lang === 'en';
  try {
    // 1. Register interactive notification category with Action buttons
    try {
      await Notifications.setNotificationCategoryAsync(NOTIFICATION_CATEGORY_MED_ACTIONS, [
        {
          identifier: ACTION_TAKEN,
          buttonTitle: isEn ? '✅ Taken' : '✅ İlaç İçildi',
          options: { opensAppToForeground: true },
        },
        {
          identifier: ACTION_SNOOZE,
          buttonTitle: isEn ? `⏱️ Snooze ${snoozeMinutes} min` : `⏱️ ${snoozeMinutes} Dk Ertele`,
          options: { opensAppToForeground: true },
        },
        {
          identifier: ACTION_SKIP,
          buttonTitle: isEn ? '❌ Skip' : '❌ Atla',
          options: { opensAppToForeground: true, isDestructive: true },
        },
      ]);

      await Notifications.setNotificationCategoryAsync(NOTIFICATION_CATEGORY_APPOINTMENT_ACTIONS, [
        // Snoozing schedules a new reminder from JS, so the app has to be started for it.
        {
          identifier: ACTION_APPT_SNOOZE_1H,
          buttonTitle: isEn ? '⏱️ Snooze 1 hour' : '⏱️ 1 Saat Ertele',
          options: { opensAppToForeground: true },
        },
        {
          identifier: ACTION_APPT_SNOOZE_3H,
          buttonTitle: isEn ? '⏱️ Snooze 3 hours' : '⏱️ 3 Saat Ertele',
          options: { opensAppToForeground: true },
        },
        {
          identifier: ACTION_APPT_DONE,
          buttonTitle: isEn ? '✅ Got it' : '✅ Anlaşıldı',
          options: { opensAppToForeground: false },
        },
      ]);
    } catch (e) {
      console.log('setNotificationCategoryAsync fallback:', e);
    }

    if (Platform.OS === 'android') {
      // 2. Clean up old v1 channels so Android removes any cached "default" sound states
      const oldChannelIds = [
        'medication-channel-default',
        'medication-channel-alarm',
        'medication-channel-gentle',
        'medication-channel-silent',
      ];
      for (const oldId of oldChannelIds) {
        try {
          await Notifications.deleteNotificationChannelAsync(oldId);
        } catch {}
      }

      // 3. Register fresh v2 channels with distinctive sound assets & custom channel
      for (const key of Object.keys(SOUND_CHANNELS) as NotificationSoundType[]) {
        const cfg = SOUND_CHANNELS[key];
        const text = channelText(key, lang);
        await Notifications.setNotificationChannelAsync(cfg.id, {
          name: text.name,
          importance: cfg.importance,
          vibrationPattern: [0, 500, 250, 500],
          lightColor: '#CD5336',
          sound: cfg.sound ?? null,
          enableVibrate: true,
          showBadge: true,
          lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
          description: text.description,
          audioAttributes: cfg.audioUsage
            ? {
                usage: cfg.audioUsage,
                contentType: Notifications.AndroidAudioContentType.SONIFICATION,
                flags: {
                  enforceAudibility: true,
                  requestHardwareAudioVideoSynchronization: false,
                },
              }
            : undefined,
        });
      }

      // 4. Register dedicated urgent repeating channel (plays via ALARM stream, always loud & vibrating)
      await Notifications.setNotificationChannelAsync(URGENT_REPEAT_CHANNEL_ID, {
        name: isEn ? 'Medication Repeat Alert (Every 3 Min)' : 'İlaç Israrcı Tekrar Uyarısı (Her 3 Dk Ses & Titreşim)',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 800, 350, 800, 350, 800],
        lightColor: '#ef4444',
        sound: 'med_alarm.wav',
        enableVibrate: true,
        showBadge: true,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        description: isEn
          ? 'Loud alert with strong vibration every 3 minutes until the dose is confirmed'
          : 'İlaç onaylanana kadar her 3 dakikada bir çalan yüksek sesli ve güçlü titreşimli acil uyarı',
        audioAttributes: {
          usage: Notifications.AndroidAudioUsage.ALARM,
          contentType: Notifications.AndroidAudioContentType.SONIFICATION,
          flags: {
            enforceAudibility: true,
            requestHardwareAudioVideoSynchronization: false,
          },
        },
      });
    }
  } catch (e) {
    console.log('initNotifications fallback:', e);
  }
}

/** Reads the current permission without showing the system prompt. */
export async function isNotificationPermissionGranted(): Promise<boolean> {
  try {
    const { status } = await Notifications.getPermissionsAsync();
    return status === 'granted';
  } catch (e) {
    console.log('isNotificationPermissionGranted failed:', e);
    return false;
  }
}

export async function requestNotificationPermissions(): Promise<boolean> {
  try {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    return finalStatus === 'granted';
  } catch {
    return false;
  }
}

export type NotificationActionResponse = {
  actionId: string;
  doseId?: string | number;
  timeStr?: string;
  date?: string;
  isRepeat?: boolean;
  isAppointment?: boolean;
  appointmentId?: string;
  appointmentDate?: string;
  appointmentTime?: string;
  leadOption?: string;
  isBloodTest?: boolean;
  title?: string;
  body?: string;
  /** Identifies one interaction so a launch response and its listener event are handled once. */
  key?: string;
};

function parseNotificationResponse(res: Notifications.NotificationResponse): NotificationActionResponse {
  const data = res.notification.request.content.data as any;
  return {
    actionId: res.actionIdentifier,
    doseId: data?.doseId !== undefined ? notificationId(data.doseId) : undefined,
    timeStr: data?.time as string | undefined,
    date: data?.date,
    isRepeat: data?.isRepeat as boolean | undefined,
    isAppointment: data?.isAppointment,
    appointmentId: data?.appointmentId,
    appointmentDate: data?.appointmentDate,
    appointmentTime: data?.appointmentTime,
    leadOption: data?.leadOption,
    isBloodTest: data?.isBloodTest,
    title: res.notification.request.content.title ?? undefined,
    body: res.notification.request.content.body ?? undefined,
    key: `${res.notification.request.identifier}|${res.actionIdentifier}|${res.notification.date}`,
  };
}

export function addNotificationResponseListener(
  listener: (response: NotificationActionResponse) => void
): () => void {
  const sub = Notifications.addNotificationResponseReceivedListener(res => {
    try {
      listener(parseNotificationResponse(res));
    } catch (err) {
      console.log('Notification response listener error:', err);
    }
  });

  return () => {
    sub.remove();
  };
}

/** Returns and clears the response that launched the app, so a later launch cannot replay it. */
export function takeLaunchNotificationResponse(): NotificationActionResponse | null {
  try {
    const res = Notifications.getLastNotificationResponse();
    if (!res) return null;
    Notifications.clearLastNotificationResponse();
    return parseNotificationResponse(res);
  } catch (err) {
    console.log('Launch notification response unavailable:', err);
    return null;
  }
}

/** Holds action responses until stored doses are loaded. A notification action that cold-starts
 * the app arrives before hydration and would otherwise find no dose and be dropped. */
export function createNotificationResponseGate(handle: (response: NotificationActionResponse) => void) {
  const seen = new Set<string>();
  let queue: NotificationActionResponse[] | null = [];
  return {
    push(response: NotificationActionResponse) {
      if (response.key) {
        if (seen.has(response.key)) return;
        seen.add(response.key);
      }
      if (queue) queue.push(response);
      else handle(response);
    },
    open() {
      const pending = queue ?? [];
      queue = null;
      pending.forEach(handle);
    },
  };
}

export async function playTestSound(
  soundType: NotificationSoundType,
  soundEnabled: boolean = true,
  lang: 'tr' | 'en' = 'tr',
): Promise<void> {
  const isSilent = !soundEnabled || soundType === 'silent';
  const channel = SOUND_CHANNELS[isSilent ? 'silent' : soundType];
  const channelName = channelText(isSilent ? 'silent' : soundType, lang).name;
  const isEn = lang === 'en';

  try {
    Vibration.vibrate([0, 200, 100, 200]);

    await Notifications.scheduleNotificationAsync({
      content: {
        title: isSilent
          ? (isEn ? '🔕 Silent Reminder Test' : '🔕 Sessiz Hatırlatıcı Testi')
          : (isEn ? `🔔 Sound Test: ${channelName}` : `🔔 Ses Testi: ${channelName}`),
        body: isSilent
          ? (isEn ? 'Notification sound is off; vibration only.' : 'Bildirim sesi sessize ayarlandı, yalnızca titreşim verildi.')
          : soundType === 'system_custom'
          ? (isEn ? 'Plays the sound you chose in device settings.' : 'Cihaz ayarlarından seçtiğiniz melodiyi çalar.')
          : (isEn ? `${channelName} sound tested.` : `${channelName} sesi test edildi.`),
        sound: isSilent ? undefined : (channel.sound ? channel.sound : 'default'),
        priority: Notifications.AndroidNotificationPriority.MAX,
        vibrate: [0, 200, 100, 200],
      },
      trigger: { channelId: channel.id },
    });
  } catch (err) {
    console.log('playTestSound fallback:', err);
  }
}

/**
 * Cancels all scheduled repeat warning notifications for a specific dose slot.
 * Also dismisses any already delivered notifications from the notification tray.
 * Called immediately when the dose is confirmed (taken or skipped).
 */
/** Clears a medicine's reminders already shown in the shade; planning drops its future ones on deletion. */
export function dismissDoseNotifications(doseId: string | number): Promise<void> {
  return serializeNotifications(async () => {
    try {
      const presented = await Notifications.getPresentedNotificationsAsync();
      for (const item of presented) {
        const data = item.request?.content?.data;
        if (data?.doseId !== undefined && String(notificationId(data.doseId)) === String(doseId)) {
          await Notifications.dismissNotificationAsync(item.request.identifier);
        }
      }
    } catch (err) {
      console.log('dismissDoseNotifications error:', err);
    }
  });
}

export function cancelDoseRepeatNotifications(doseId: string | number, timeStr?: string, date = localDateKey()): Promise<void> {
  return serializeNotifications(async () => {
    try {
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      for (const item of scheduled) {
        const d = item.content?.data;
        if (d && (notificationId(d.doseId) === doseId || String(notificationId(d.doseId)) === String(doseId) || d.isTest)) {
          if (!timeStr || d.time === timeStr || d.isTest) {
            if ((d.isRepeat && (!d.date || d.date === date)) || d.isTest) {
              await Notifications.cancelScheduledNotificationAsync(item.identifier);
            }
          }
        }
      }

      // Dismiss active notifications currently sitting in the status bar/drawer
      try {
        const presented = await Notifications.getPresentedNotificationsAsync();
        for (const item of presented) {
          const d = item.request?.content?.data;
          if (d && (notificationId(d.doseId) === doseId || String(notificationId(d.doseId)) === String(doseId) || d.isTest)) {
            if ((!timeStr || d.time === timeStr || d.isTest) && (!d.date || d.date === date)) {
              await Notifications.dismissNotificationAsync(item.request.identifier);
            }
          }
        }
      } catch {}
    } catch (err) {
      console.log('cancelDoseRepeatNotifications error:', err);
      throw err;
    }
  });
}

/**
 * Cancels and dismisses ALL repeat, snooze, and test warnings across all doses.
 * Used when all medicines for today have been completed.
 */
export function cancelAllRepeatNotifications(): Promise<void> {
  return serializeNotifications(async () => {
    try {
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      for (const item of scheduled) {
        const d = item.content?.data;
        if ((d?.isRepeat && (!d.date || d.date === localDateKey())) || d?.isTest) {
          await Notifications.cancelScheduledNotificationAsync(item.identifier);
        }
      }
      const presented = await Notifications.getPresentedNotificationsAsync();
      for (const item of presented) {
        const d = item.request?.content?.data;
        if (d?.isRepeat || item.request.identifier.includes('repeat') || item.request.identifier.includes('snooze') || item.request.identifier.includes('test-med')) {
          await Notifications.dismissNotificationAsync(item.request.identifier);
        }
      }
    } catch (err) {
      console.log('cancelAllRepeatNotifications error:', err);
    }
  });
}

export interface SyncNotificationOptions {
  enabled: boolean;
  privateMode: boolean;
  soundEnabled?: boolean;
  soundType?: NotificationSoundType;
  leadTimeMinutes?: number;
  hideDoseAmount?: boolean;
  repeatNagEnabled?: boolean;
  repeatNagCount?: number;
  lang?: 'tr' | 'en';
  /** False while Android denies exact alarms; alarms set then are late, so they are redone once allowed. */
  exactAlarms?: boolean;
}

export type ScheduleSummary = { count: number; incompleteCount: number; refreshAfter: string | null };

/** Date-based plans cover the next 30 days, bounded by the pending request budget.
 * Refilled at launch, foreground, midnight and whenever the plan changes. */
export function buildMedicationSchedule(
  doses: NotificationDose[], options: SyncNotificationOptions, now = new Date(),
  snoozedSlots = new Set<string>(),
): Notifications.NotificationRequestInput[] {
  if (!options.enabled) return [];
  const requests: Notifications.NotificationRequestInput[] = [];
  const today = localDateKey(now);
  const isSilent = options.soundEnabled === false || options.soundType === 'silent';
  const channel = SOUND_CHANNELS[isSilent ? 'silent' : (options.soundType ?? 'default')];
  const repeats = options.repeatNagEnabled === false ? 0 : Math.max(1, Math.min(10, options.repeatNagCount ?? 5));
  // Include yesterday for repeats/snoozes that cross midnight, and tomorrow's lead time.
  for (let offset = -1; offset <= 30; offset++) {
    const day = dateFromKey(today);
    day.setDate(day.getDate() + offset);
    const date = localDateKey(day);
    for (const input of doses) {
      const dose: Dose = { ...input, status: input.status ?? 'pending' };
      if (!isDoseActive(dose, date) || dose.muted) continue;
      for (const time of new Set(dose.times?.length ? dose.times : [dose.time])) {
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) continue;
        if (slotStatus(dose, time, date) !== 'pending') continue;
        // Correcting yesterday must not generate a new cross-midnight reminder today.
        if (date < today && dose.doseRecords?.[date]?.[time]?.status === 'pending') continue;
        if (snoozedSlots.has(`${dose.id}|${date}|${time}`)) continue;
        const slotAmount = (dose.slotAmounts?.[time]?.trim()) || getCycleInfo(dose, date).todayAmount;
        const [hour, minute] = time.split(':').map(Number);
        const due = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute);
        // Repeat nag reminders (every 3 minutes) are only critical for the immediate window:
        // yesterday (for overnight crossing), today, and tomorrow (offset <= 1).
        // For future days (> 1), we schedule only the main dose reminder (repeatIndex === 0).
        // As time advances or when the app opens, the schedule automatically refreshes upcoming repeat nags.
        const maxRepeatForDay = offset <= 1 ? repeats : 0;
        const earlyAt = due.getTime() - (options.leadTimeMinutes ?? 0) * 60000;
        // A dose added or edited after its heads-up moment never got that heads-up; remind at the dose
        // time instead of letting a "not taken yet" repeat be the first alert. Doses planned earlier
        // already fired the heads-up, so they keep skipping it.
        const mainAt = earlyAt <= now.getTime() && due > now && (dose.updatedAt ?? 0) >= earlyAt
          ? due.getTime() : earlyAt;
        for (let repeatIndex = 0; repeatIndex <= maxRepeatForDay; repeatIndex++) {
          // Repeat reminders are measured from the dose time, not its early heads-up.
          const fireAt = new Date(repeatIndex ? due.getTime() + repeatIndex * 3 * 60000 : mainAt);
          if (fireAt <= now) continue;
          const isRepeat = repeatIndex > 0;
          const content = buildNotificationContent({ ...dose, amount: slotAmount }, { ...options, isRepeat, repeatIndex, timeStr: time });
          requests.push({
            identifier: `dose-${dose.id}-${date}-${time}-${isRepeat ? `repeat-${repeatIndex}` : 'main'}`,
            content: {
              ...content,
              sound: isSilent ? undefined : (isRepeat ? (channel.sound ?? 'med_alarm.wav') : (channel.sound ?? 'default')),
              priority: Notifications.AndroidNotificationPriority.MAX,
              vibrate: isRepeat ? [0, 800, 350, 800, 350, 800] : [0, 500, 250, 500],
              categoryIdentifier: NOTIFICATION_CATEGORY_MED_ACTIONS,
              data: { doseId: dose.id, time, date, isRepeat, repeatIndex, fireAt: fireAt.getTime() },
            },
            trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: fireAt,
              channelId: isRepeat && !isSilent ? URGENT_REPEAT_CHANNEL_ID : channel.id },
          });
        }
      }
    }
  }
  return requests.sort((a, b) => Number(a.content.data?.fireAt) - Number(b.content.data?.fireAt));
}

export function syncMedicationNotifications(doses: NotificationDose[], options: SyncNotificationOptions): Promise<ScheduleSummary> {
  return serializeNotifications(async () => {
    const now = new Date();
    const existing = await Notifications.getAllScheduledNotificationsAsync();
    if (!options.enabled) {
      for (const item of existing.filter(item => item.identifier.startsWith('test-med'))) {
        await Notifications.cancelScheduledNotificationAsync(item.identifier);
      }
    }
    const owned = existing.filter(item => item.identifier.startsWith('dose-'));
    const snoozes = owned.filter(item => {
      const data = item.content.data;
      if (!options.enabled || !data?.isSnooze) return false;
      const input = doses.find(d => d.id === notificationId(data.doseId));
      if (!input || input.muted || typeof data.date !== 'string' || Number(data.fireAt) <= now.getTime()) return false;
      const dose: Dose = { ...input, status: input.status ?? 'pending' };
      return (dose.times?.length ? dose.times : [dose.time]).includes(String(data.time)) && isDoseActive(dose, data.date) && slotStatus(dose, String(data.time), data.date) === 'pending';
    });
    const snoozedSlots = new Set(snoozes.map(item => {
      const d = item.content.data!;
      return `${notificationId(d.doseId)}|${d.date}|${d.time}`;
    }));
    const planned = buildMedicationSchedule(doses, options, now, snoozedSlots);
    // Platform budget: iOS hard limit is 64 (we use 60).
    // Android AlarmManager has a system-wide hard ceiling of 500 concurrent alarms per UID.
    // Setting Android budget to 180 provides 1-2+ weeks of coverage with plenty of safety margin (>300 free slots),
    // preventing "Maximum limit of concurrent alarms 500 reached" crashes.
    const platformBudget = Platform.OS === 'ios' ? 60 : 180;
    const budget = Math.max(0, platformBudget - snoozes.length - (existing.length - owned.length));
    const desired = [
      ...snoozes.map(item => {
        const data = item.content.data!;
        const dose = doses.find(d => d.id === notificationId(data.doseId))!;
        return buildSnoozeRequest({ ...dose, time: String(data.time), statusDate: String(data.date),
          amount: getCycleInfo({ ...dose, status: dose.status ?? 'pending' }, String(data.date)).todayAmount }, Number(data.fireAt), options);
      }),
      ...planned.slice(0, budget),
    ];
    const keep = new Set(desired.map(r => r.identifier));
    for (const item of owned) {
      if (!keep.has(item.identifier)) {
        try {
          await Notifications.cancelScheduledNotificationAsync(item.identifier);
        } catch {}
      }
    }
    // Proactively cancel any already-expired alarms (fireAt in the past) to free Android AlarmManager slots
    for (const item of existing) {
      const fireAt = Number(item.content?.data?.fireAt);
      if (fireAt && fireAt < now.getTime() - 60000 && !keep.has(item.identifier)) {
        try {
          await Notifications.cancelScheduledNotificationAsync(item.identifier);
        } catch {}
      }
    }
    // Compare our own signature: native APIs may normalize returned content/trigger values. Alarms set
    // without exact-alarm access carry a marker, so granting access later re-registers them on time.
    const planSignature = (content: unknown) =>
      JSON.stringify(content) + (options.exactAlarms === false ? '|inexact' : '');
    // Count unchanged requests too, including those after a failed scheduling attempt.
    const confirmed = new Set(desired.filter(request =>
      owned.some(item => item.identifier === request.identifier &&
        item.content.data?.planSignature === planSignature(request.content))
    ).map(request => request.identifier));
    for (const request of desired) {
      const signature = planSignature(request.content);
      if (confirmed.has(request.identifier)) continue;
      try {
        await Notifications.scheduleNotificationAsync({ ...request,
          content: { ...request.content, data: { ...request.content.data, planSignature: signature } },
        });
        confirmed.add(request.identifier);
      } catch (scheduleError) {
        console.warn('Notifications: Failed to schedule single alarm, quota or OS restriction:', scheduleError);
        break; // Stop scheduling further alarms to prevent cascade errors if system cap is reached
      }
    }
    const horizon = dateFromKey(localDateKey(now));
    horizon.setDate(horizon.getDate() + 30);
    const incompleteCount = desired.length - confirmed.size;
    return { count: confirmed.size, incompleteCount,
      refreshAfter: !incompleteCount && options.enabled && planned.length ? new Date(Number(planned[budget]?.content.data?.fireAt ?? horizon.getTime())).toISOString() : null };
  });
}

function buildSnoozeRequest(
  dose: NotificationDose, fireAt: number,
  options: { soundEnabled?: boolean; soundType?: NotificationSoundType; privateMode?: boolean; hideDoseAmount?: boolean; lang?: 'tr' | 'en' } = {},
): Notifications.NotificationRequestInput {
  const isSilent = options.soundEnabled === false || options.soundType === 'silent';
  const channel = SOUND_CHANNELS[isSilent ? 'silent' : (options.soundType ?? 'default')];
  const content = buildNotificationContent(dose, { ...options, isRepeat: false, timeStr: dose.time });
  return {
    identifier: `dose-${dose.id}-${dose.statusDate ?? localDateKey()}-${dose.time}-snooze`,
    content: {
      title: `${options.lang === 'en' ? '⏱️ Snoozed' : '⏱️ Erteleme'}: ${content.title}`, body: content.body,
      sound: isSilent ? undefined : (channel.sound ?? 'med_alarm.wav'),
      priority: Notifications.AndroidNotificationPriority.MAX,
      vibrate: [0, 800, 350, 800, 350, 800],
      categoryIdentifier: NOTIFICATION_CATEGORY_MED_ACTIONS,
      data: { doseId: dose.id, time: dose.time, date: dose.statusDate ?? localDateKey(), fireAt, isRepeat: true, isSnooze: true },
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(fireAt),
      channelId: isSilent ? SOUND_CHANNELS.silent.id : URGENT_REPEAT_CHANNEL_ID },
  };
}

/** Key of one dose slot in the snooze map shown on Today. */
export function snoozeSlotKey(doseId: string | number, date: string, time: string): string {
  return `${doseId}|${date}|${time}`;
}

/** Local HH:MM of a moment, as shown in snooze messages. */
export function clockText(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

const MIN_SNOOZE_SECONDS = 10;

/** Snoozing postpones the dose, so the alarm never fires before the dose's own time. Counting from
 * "now" moved a dose snoozed ahead of time earlier and dropped its on-time reminder. */
export function snoozeFireAt(date: string, time: string, minutes: number, now = Date.now()): number {
  const [hour, minute] = time.split(':').map(Number);
  const day = dateFromKey(date);
  const due = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute).getTime();
  return Math.max(now, Number.isFinite(due) ? due : now) + Math.max(MIN_SNOOZE_SECONDS, minutes * 60) * 1000;
}

/** Resolves to the snooze alarm time, or null when the medicine is muted and nothing was scheduled. */
export function snoozeNotification(
  dose: NotificationDose, minutes = 3,
  soundOptions?: { soundEnabled?: boolean; soundType?: NotificationSoundType; privateMode?: boolean; hideDoseAmount?: boolean; lang?: 'tr' | 'en' },
): Promise<number | null> {
  return serializeNotifications(async () => {
    if (dose.muted) return null;
    const existing = await Notifications.getAllScheduledNotificationsAsync();
    const fireAt = snoozeFireAt(dose.statusDate ?? localDateKey(), dose.time, minutes);
    const request = buildSnoozeRequest(dose, fireAt, soundOptions);
    // Do not remove the user's existing reminders until the new alarm is accepted.
    // Keep scheduling and slot cleanup in one queue operation so resync cannot interleave.
    await Notifications.scheduleNotificationAsync(request);
    const matchesSlot = (data: Record<string, unknown> | undefined) => !!data && (data.isTest || (
      data.doseId !== undefined && String(notificationId(data.doseId)) === String(dose.id) &&
      data.time === dose.time && data.date === request.content.data?.date
    ));
    for (const item of existing) {
      if (item.identifier !== request.identifier && matchesSlot(item.content.data)) {
        await Notifications.cancelScheduledNotificationAsync(item.identifier);
      }
    }
    try {
      for (const item of await Notifications.getPresentedNotificationsAsync()) {
        if (matchesSlot(item.request.content.data)) {
          await Notifications.dismissNotificationAsync(item.request.identifier);
        }
      }
    } catch (error) {
      // Dismissing a visible notification is best effort; the new alarm is already scheduled.
      console.warn('Snooze notification dismissal failed:', error);
    }
    return fireAt;
  });
}

/** Pending medication snoozes by slot, read from the OS schedule so Today survives restarts. */
export async function getScheduledSnoozes(): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  for (const item of await Notifications.getAllScheduledNotificationsAsync()) {
    const data = item.content.data;
    const doseId = notificationId(data?.doseId);
    if (!data?.isSnooze || data.isAppointment || doseId === undefined) continue;
    result[snoozeSlotKey(doseId, String(data.date), String(data.time))] = Number(data.fireAt);
  }
  return result;
}

export async function scheduleTestNotification(
  privateMode: boolean,
  firstDose: NotificationDose | undefined,
  soundOptions?: {
    soundEnabled?: boolean;
    soundType?: NotificationSoundType;
    hideDoseAmount?: boolean;
    repeatNagEnabled?: boolean;
    lang?: 'tr' | 'en';
  }
): Promise<void> {
  const soundEnabled = soundOptions?.soundEnabled ?? true;
  const soundType = soundOptions?.soundType ?? 'default';
  const hideDoseAmount = soundOptions?.hideDoseAmount ?? false;
  const repeatNagEnabled = soundOptions?.repeatNagEnabled ?? true;
  const lang = soundOptions?.lang ?? 'tr';
  const isSilent = !soundEnabled || soundType === 'silent';
  const channel = SOUND_CHANNELS[isSilent ? 'silent' : soundType];

  const mockDose: NotificationDose = firstDose ?? {
    id: 999,
    name: lang === 'en' ? 'Sample Medicine' : 'Örnek İlaç',
    amount: lang === 'en' ? '1 tablet' : '1 tablet',
    time: '09:00',
    mealCondition: 'tok',
    instructions: lang === 'en' ? 'Take according to directions.' : 'Kullanım talimatına göre alınız.',
    stock: 30,
    stockThreshold: 5,
    form: 'tablet',
  };

  const primaryContent = buildNotificationContent(mockDose, {
    privateMode,
    hideDoseAmount,
    isRepeat: false,
    timeStr: mockDose.time,
    lang,
  });

  // 1. Native OS-Level Primary Notification (3 seconds)
  try {
    await Notifications.scheduleNotificationAsync({
      identifier: 'test-med-main',
      content: {
        title: primaryContent.title,
        body: primaryContent.body,
        sound: isSilent ? undefined : (channel.sound ? channel.sound : 'default'),
        priority: Notifications.AndroidNotificationPriority.MAX,
        vibrate: [0, 500, 250, 500],
        categoryIdentifier: NOTIFICATION_CATEGORY_MED_ACTIONS,
        data: { doseId: mockDose.id, time: mockDose.time, isRepeat: false, isTest: true },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: 3,
        channelId: channel.id,
      },
    });

    // 2. If nagging enabled, schedule follow-up repeat notification (+180s = 3 minutes)
    // ALWAYS with high priority alarm sound and strong 3-pulse vibration!
    if (repeatNagEnabled) {
      const repeatContent = buildNotificationContent(mockDose, {
        privateMode,
        hideDoseAmount,
        isRepeat: true,
        repeatIndex: 1,
        timeStr: mockDose.time,
        lang,
      });

      const repeatSound = isSilent
        ? undefined
        : channel.sound
        ? channel.sound
        : 'med_alarm.wav';
      const targetRepeatChannel = isSilent
        ? SOUND_CHANNELS.silent.id
        : URGENT_REPEAT_CHANNEL_ID;

      await Notifications.scheduleNotificationAsync({
        identifier: 'test-med-repeat-1',
        content: {
          title: repeatContent.title,
          body: repeatContent.body,
          sound: repeatSound,
          priority: Notifications.AndroidNotificationPriority.MAX,
          vibrate: [0, 800, 350, 800, 350, 800],
          categoryIdentifier: NOTIFICATION_CATEGORY_MED_ACTIONS,
          data: { doseId: mockDose.id, time: mockDose.time, isRepeat: true, repeatIndex: 1, isTest: true },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
          seconds: 180, // 3 minutes later
          channelId: targetRepeatChannel,
        },
      });
    }
  } catch (err) {
    console.log('Native test notification schedule fallback:', err);
  }
}

export interface DoctorAppointmentScheduleParams {
  appointments?: AppointmentItem[];
  lang?: 'tr' | 'en';
}

export function cancelDoctorAppointmentNotifications(): Promise<void> {
  return serializeNotifications(async () => {
    try {
      const existing = await Notifications.getAllScheduledNotificationsAsync();
      for (const item of existing) {
        if (item.identifier.startsWith('appt-')) {
          await Notifications.cancelScheduledNotificationAsync(item.identifier);
        }
      }
    } catch (err) {
      console.log('cancelDoctorAppointmentNotifications fallback:', err);
    }
  });
}

export function snoozeDoctorAppointmentNotification(
  minutes: number,
  source: { title?: string; body?: string; appointmentId?: string; appointmentDate?: string;
    appointmentTime?: string; leadOption?: string; isBloodTest?: boolean },
): Promise<void> {
  return serializeNotifications(async () => {
    try {
      const fireAt = Date.now() + Math.max(10, minutes * 60) * 1000;
      // The appointment id lets resync keep this snooze only while the appointment is still active.
      await Notifications.scheduleNotificationAsync({
        identifier: `appt-snooze-${source.appointmentId ?? 'unknown'}-${Date.now()}`,
        content: {
          title: source.title || '🗓️ Randevu Hatırlatması (Ertelendi)',
          body: source.body || 'Randevunuz için erteleme süresi doldu.',
          sound: 'default',
          priority: Notifications.AndroidNotificationPriority.HIGH,
          categoryIdentifier: NOTIFICATION_CATEGORY_APPOINTMENT_ACTIONS,
          data: { isAppointment: true, isSnooze: true, fireAt, appointmentId: source.appointmentId,
            appointmentDate: source.appointmentDate, appointmentTime: source.appointmentTime,
            leadOption: source.leadOption, isBloodTest: source.isBloodTest },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(fireAt),
          channelId: SOUND_CHANNELS.default.id,
        },
      });
    } catch (err) {
      console.log('snoozeDoctorAppointmentNotification error:', err);
      throw err;
    }
  });
}

export function syncDoctorAppointmentNotifications(
  params: DoctorAppointmentScheduleParams
): Promise<void> {
  return serializeNotifications(async () => {
    try {
      const { lang = 'tr' } = params;
      const isEn = lang === 'en';

      // 2. Build list of active appointments to schedule
      const itemsToSchedule: AppointmentItem[] = (params.appointments ?? []).filter(
        a => !a.completed && a.date && /^\d{4}-\d{2}-\d{2}$/.test(a.date)
      );

      // Rebuild lead and lab reminders from scratch; a snooze the user chose stays while its appointment is active.
      const activeIds = new Set(itemsToSchedule.map(item => String(item.id)));
      const existing = await Notifications.getAllScheduledNotificationsAsync();
      for (const item of existing) {
        if (!item.identifier.startsWith('appt-')) continue;
        const snoozedAppointment = item.identifier.startsWith('appt-snooze-') ? item.content?.data?.appointmentId : undefined;
        if (snoozedAppointment !== undefined && activeIds.has(String(snoozedAppointment))) continue;
        try {
          await Notifications.cancelScheduledNotificationAsync(item.identifier);
        } catch {}
      }

      // 3. Schedule for each appointment
      for (const item of itemsToSchedule) {
        const {
          id: apptId,
          date: appointmentDate,
          time: appointmentTime = '13:00',
          leadOptions = ['1d', '0d'],
          doctorName = '',
          hospital = '',
          specialty = '',
          hasBloodTest,
          bloodTestDate,
          bloodTestFasting = true,
          bloodTestTime = '08:30',
        } = item;

        const docLabel = doctorName.trim()
          ? (doctorName.startsWith('Dr') ? doctorName.trim() : `Dr. ${doctorName.trim()}`)
          : (specialty.trim() ? `${specialty.trim()} ${isEn ? 'Doctor' : 'Hekimi'}` : (isEn ? 'your doctor' : 'doktorunuz'));
        const hospLabel = hospital.trim() ? ` (${hospital.trim()})` : '';

        const [year, month, day] = appointmentDate.split('-').map(Number);
        const [hour = 13, minute = 0] = appointmentTime.split(':').map(Number);

        const effectiveLeads = Array.isArray(leadOptions) ? [...leadOptions] : ['1d', '0d'];
        if (!effectiveLeads.includes('0d') && !effectiveLeads.includes('same_day')) {
          effectiveLeads.push('0d');
        }

        for (const lead of effectiveLeads) {
          let triggerDate: Date | null = null;
          let title = '';
          let body = '';

          if (lead === '3d') {
            triggerDate = new Date(year, month - 1, day - 3, 20, 0, 0, 0);
            title = isEn ? '🗓️ Yaklaşan Randevu (3 Gün Kaldı)' : '🗓️ Yaklaşan Doktor Randevusu (3 Gün Kaldı)';
            body = isEn
              ? `In 3 days (${appointmentDate} ${appointmentTime}), you have an appointment with ${docLabel}${hospLabel}.`
              : `3 gün sonra (${appointmentDate} ${appointmentTime}) ${docLabel}${hospLabel} ile randevunuz var.`;
          } else if (lead === '2d') {
            triggerDate = new Date(year, month - 1, day - 2, 20, 0, 0, 0);
            title = isEn ? '🗓️ Yaklaşan Randevu (2 Gün Kaldı)' : '🗓️ Yaklaşan Doktor Randevusu (2 Gün Kaldı)';
            body = isEn
              ? `In 2 days (${appointmentDate} ${appointmentTime}), you have an appointment with ${docLabel}${hospLabel}.`
              : `2 gün sonra (${appointmentDate} ${appointmentTime}) ${docLabel}${hospLabel} ile randevunuz var.`;
          } else if (lead === '1d') {
            triggerDate = new Date(year, month - 1, day - 1, 20, 0, 0, 0);
            title = isEn ? '🗓️ Tomorrow: Doctor Appointment!' : '🗓️ Yarın Doktor Randevunuz Var!';
            body = isEn
              ? `Tomorrow at ${appointmentTime}, you have an appointment with ${docLabel}${hospLabel}. Don't forget your med list and lab results!`
              : `Yarın saat ${appointmentTime}'de ${docLabel}${hospLabel} ile randevunuz var. İlaç listenizi ve tahlil sonuçlarınızı yanınıza almayı unutmayın!`;
          } else if (lead === '0d' || lead === 'same_day') {
            // Randevu sabahı saat 05:00'te son onay bildirimi
            triggerDate = new Date(year, month - 1, day, 5, 0, 0, 0);
            title = isEn ? '🗓️ Today: Doctor Appointment!' : '🗓️ Bugün Doktor Randevunuz Var!';
            body = isEn
              ? `Today at ${appointmentTime}, you have an appointment with ${docLabel}${hospLabel}. Don't forget your med list and lab results!`
              : `Bugün saat ${appointmentTime}'de ${docLabel}${hospLabel} ile randevunuz var. İlaç listenizi ve tahlil sonuçlarınızı yanınıza almayı unutmayın!`;
          } else if (lead === '2h') {
            triggerDate = new Date(year, month - 1, day, hour - 2, minute, 0, 0);
            title = isEn ? '⏰ Appointment in 2 Hours!' : '⏰ Randevuya 2 Saat Kaldı!';
            body = isEn
              ? `Your appointment with ${docLabel}${hospLabel} is at ${appointmentTime}. Time to get ready and head out!`
              : `Saat ${appointmentTime}'deki ${docLabel}${hospLabel} randevunuza 2 saat kaldı. Hazırlanıp yola çıkma vakti!`;
          }

          if (triggerDate && triggerDate.getTime() > Date.now() + 15000) {
            try {
              await Notifications.scheduleNotificationAsync({
                identifier: `appt-${apptId}-lead-${lead}`,
                content: {
                  title,
                  body,
                  sound: 'default',
                  priority: Notifications.AndroidNotificationPriority.HIGH,
                  vibrate: [0, 500, 250, 500],
                  categoryIdentifier: NOTIFICATION_CATEGORY_APPOINTMENT_ACTIONS,
                  data: {
                    isAppointment: true,
                    appointmentId: apptId,
                    appointmentDate,
                    appointmentTime,
                    leadOption: lead,
                    doctorName,
                    hospital,
                  },
                },
                trigger: {
                  type: Notifications.SchedulableTriggerInputTypes.DATE,
                  date: triggerDate,
                  channelId: SOUND_CHANNELS.default.id,
                },
              });
            } catch (err) {
              console.log(`Failed to schedule appt lead ${lead}:`, err);
            }
          }
        }

        // Blood Test / Lab Reminder for this specific appointment
        if (hasBloodTest && bloodTestDate && /^\d{4}-\d{2}-\d{2}$/.test(bloodTestDate)) {
          const [bYear, bMonth, bDay] = bloodTestDate.split('-').map(Number);
          const [bHour = 8, bMin = 30] = (bloodTestTime || '08:30').split(':').map(Number);
          const bloodTriggerDate = new Date(bYear, bMonth - 1, bDay, bHour, bMin, 0, 0);

          if (bloodTriggerDate.getTime() > Date.now() + 15000) {
            const bTitle = isEn
              ? (bloodTestFasting ? '🧪 Fasting Blood Test Reminder' : '🧪 Lab Test Reminder')
              : (bloodTestFasting ? '🧪 Aç Karnına Kan Tahlili Hatırlatıcısı' : '🧪 Tahlil Günü Hatırlatıcısı');
            const bBody = isEn
              ? `Today is your lab test day before your appointment with ${docLabel}! ${bloodTestFasting ? 'Please remember to go fasting.' : ''}`
              : `${docLabel} randevunuz öncesinde bugün tahlil gününüz! ${bloodTestFasting ? 'Lütfen aç karnına tahlilinizi yaptırmayı unutmayın.' : ''}`;

            try {
              await Notifications.scheduleNotificationAsync({
                identifier: `appt-${apptId}-blood-${bloodTestDate}`,
                content: {
                  title: bTitle,
                  body: bBody,
                  sound: 'default',
                  priority: Notifications.AndroidNotificationPriority.HIGH,
                  vibrate: [0, 500, 250, 500],
                  categoryIdentifier: NOTIFICATION_CATEGORY_APPOINTMENT_ACTIONS,
                  data: {
                    isAppointment: true,
                    isBloodTest: true,
                    appointmentId: apptId,
                    bloodTestDate,
                    doctorName,
                    hospital,
                  },
                },
                trigger: {
                  type: Notifications.SchedulableTriggerInputTypes.DATE,
                  date: bloodTriggerDate,
                  channelId: SOUND_CHANNELS.default.id,
                },
              });
            } catch (err) {
              console.log('Failed to schedule blood test reminder:', err);
            }
          }

          // Evening before blood test warning for fasting (20:00)
          if (bloodTestFasting) {
            const eveTriggerDate = new Date(bYear, bMonth - 1, bDay - 1, 20, 0, 0, 0);
            if (eveTriggerDate.getTime() > Date.now() + 15000) {
              try {
                await Notifications.scheduleNotificationAsync({
                  identifier: `appt-${apptId}-blood-eve-${bloodTestDate}`,
                  content: {
                    title: isEn ? '🧪 Tomorrow: Fasting Blood Test' : '🧪 Yarın Aç Karnına Kan Tahlili',
                    body: isEn
                      ? `Tomorrow you have lab tests for ${docLabel}. Remember not to eat after midnight.`
                      : `Yarın ${docLabel} randevunuz öncesi kan tahliliniz var. Gece 24:00\'ten sonra su dışında bir şey tüketmeyiniz.`,
                    sound: 'default',
                    priority: Notifications.AndroidNotificationPriority.DEFAULT,
                    data: {
                      isAppointment: true,
                      isBloodTest: true,
                      appointmentId: apptId,
                      bloodTestDate,
                    },
                  },
                  trigger: {
                    type: Notifications.SchedulableTriggerInputTypes.DATE,
                    date: eveTriggerDate,
                    channelId: SOUND_CHANNELS.default.id,
                  },
                });
              } catch (err) {
                console.log('Failed to schedule blood test eve reminder:', err);
              }
            }
          }
        }
      }
    } catch (outerErr) {
      console.log('syncDoctorAppointmentNotifications error:', outerErr);
    }
  });
}
