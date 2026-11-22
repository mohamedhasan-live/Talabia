/**
 * محرك الصوت والتنبيهات المتقدم (TaskFlow Pro Audio Engine)
 * يجمع بين ملفات صوتية استوديو عالية الجودة (Studio Mastered WAV)
 * ومضخم كسب إلكتروني (Web Audio Boost Engine) لإنتاج أقصى علو وجودة ممكنة.
 */

import { useSyncExternalStore } from 'react';
import { getDeviceSetting, setDeviceSetting } from '@/services/settings-service';

export type SoundEvent = 'assignment' | 'completion' | 'alert' | 'step_check';

export interface SoundPreferences {
  enabled: boolean;
  /** مستوى الصوت من 0.1 إلى 2.5 (1.0 = 100% عادي، 2.0 = 200% مضاعف، 2.5 = أقصى تضخيم ⚡) */
  volume: number;
  choices: Record<SoundEvent, string>;
  /** صوت مخصص (data URL) لكل حدث، إن وُجد يتقدّم على النغمة المختارة. */
  custom: Partial<Record<SoundEvent, string>>;
  /** تفعيل التنبيه الصوتي المسبق قبل موعد الجولة/المهمة */
  upcomingReminderEnabled: boolean;
  /** عدد الدقائق للتنبيه قبل الموعد (افتراضياً 15 دقيقة) */
  upcomingReminderMinutes: number;
  /** النغمة الخاصة بالتنبيه المسبق */
  upcomingReminderSound: string;
}

interface Tone {
  freq: number;
  start: number;
  duration: number;
  type?: OscillatorType;
  gain?: number;
}

export interface SoundPreset {
  id: string;
  label: string;
  tones: Tone[];
  sampleUrl?: string;
}

export const SOUND_PRESETS: SoundPreset[] = [
  {
    id: 'chime',
    label: 'رنّة استوديو مزدوجة واضحة 🔔',
    sampleUrl: '/sounds/assignment.wav',
    tones: [
      { freq: 1046.5, start: 0, duration: 0.28, gain: 1.0, type: 'triangle' },
      { freq: 2093.0, start: 0, duration: 0.22, gain: 0.75, type: 'sine' },
      { freq: 1567.98, start: 0.14, duration: 0.45, gain: 1.0, type: 'triangle' },
      { freq: 3135.96, start: 0.14, duration: 0.38, gain: 0.75, type: 'sine' },
    ],
  },
  {
    id: 'bell',
    label: 'جرس رنان جهوري قوي 🛎️',
    sampleUrl: '/sounds/reminder.wav',
    tones: [
      { freq: 880, start: 0, duration: 0.65, gain: 1.0, type: 'triangle' },
      { freq: 1760, start: 0, duration: 0.55, gain: 0.85, type: 'sine' },
      { freq: 2640, start: 0, duration: 0.45, gain: 0.65, type: 'triangle' },
    ],
  },
  {
    id: 'step-pop',
    label: 'تكة إنجاز خطوة مميزة ✨',
    sampleUrl: '/sounds/step-check.wav',
    tones: [
      { freq: 880, start: 0, duration: 0.12, gain: 1.0, type: 'triangle' },
      { freq: 1760, start: 0.04, duration: 0.20, gain: 0.95, type: 'sine' },
    ],
  },
  {
    id: 'success',
    label: 'إنجاز رنان استوديو عالي وممتد 🎉',
    sampleUrl: '/sounds/completion.wav',
    tones: [
      { freq: 523.25, start: 0, duration: 0.18, gain: 0.95, type: 'triangle' },
      { freq: 1046.5, start: 0, duration: 0.18, gain: 0.75, type: 'sine' },
      { freq: 659.25, start: 0.12, duration: 0.18, gain: 0.95, type: 'triangle' },
      { freq: 1318.5, start: 0.12, duration: 0.18, gain: 0.75, type: 'sine' },
      { freq: 783.99, start: 0.24, duration: 0.22, gain: 1.0, type: 'triangle' },
      { freq: 1567.98, start: 0.24, duration: 0.22, gain: 0.8, type: 'sine' },
      { freq: 1046.5, start: 0.36, duration: 0.65, gain: 1.0, type: 'triangle' },
      { freq: 2093.0, start: 0.36, duration: 0.55, gain: 0.85, type: 'sine' },
    ],
  },
  {
    id: 'alert',
    label: 'تنبيه قوي مرتفع (3 نبضات) ⚠️',
    sampleUrl: '/sounds/alert.wav',
    tones: [
      { freq: 1046.5, start: 0, duration: 0.22, gain: 1.0, type: 'triangle' },
      { freq: 2093.0, start: 0, duration: 0.18, gain: 0.65, type: 'sine' },
      { freq: 1318.5, start: 0.28, duration: 0.22, gain: 1.0, type: 'triangle' },
      { freq: 2637.0, start: 0.28, duration: 0.18, gain: 0.65, type: 'sine' },
      { freq: 1568.0, start: 0.56, duration: 0.38, gain: 1.0, type: 'triangle' },
      { freq: 3136.0, start: 0.56, duration: 0.30, gain: 0.65, type: 'sine' },
    ],
  },
  {
    id: 'loud-alarm',
    label: 'إنذار فائق القوة والجهارة 🚨',
    sampleUrl: '/sounds/alarm.wav',
    tones: [
      { freq: 1175, start: 0, duration: 0.22, gain: 1.0, type: 'triangle' },
      { freq: 2350, start: 0, duration: 0.18, gain: 0.6, type: 'sine' },
      { freq: 1568, start: 0.28, duration: 0.22, gain: 1.0, type: 'triangle' },
      { freq: 3136, start: 0.28, duration: 0.18, gain: 0.6, type: 'sine' },
      { freq: 1175, start: 0.58, duration: 0.22, gain: 1.0, type: 'triangle' },
      { freq: 2350, start: 0.58, duration: 0.18, gain: 0.6, type: 'sine' },
      { freq: 1760, start: 0.88, duration: 0.26, gain: 1.0, type: 'triangle' },
      { freq: 3520, start: 0.88, duration: 0.20, gain: 0.6, type: 'sine' },
    ],
  },
  {
    id: 'digital',
    label: 'رقمي مرتفع وثاقب ⚡',
    tones: [
      { freq: 1500, start: 0, duration: 0.12, gain: 0.95, type: 'triangle' },
      { freq: 3000, start: 0, duration: 0.08, gain: 0.5, type: 'sine' },
      { freq: 2200, start: 0.10, duration: 0.20, gain: 0.95, type: 'triangle' },
      { freq: 4400, start: 0.10, duration: 0.14, gain: 0.5, type: 'sine' },
    ],
  },
  {
    id: 'soft',
    label: 'ناعم وواضح',
    tones: [
      { freq: 784, start: 0, duration: 0.25, gain: 0.9, type: 'sine' },
      { freq: 1175, start: 0.20, duration: 0.38, gain: 0.9, type: 'sine' },
    ],
  },
  { id: 'none', label: 'صامت', tones: [] },
];

export const PRESET_IDS = new Set(SOUND_PRESETS.map((preset) => preset.id));

const DEFAULT_PREFERENCES: SoundPreferences = {
  enabled: true,
  volume: 2.0, // افتراضياً 200% (ضعف الصوت لأقصى وضوح)
  choices: { assignment: 'chime', completion: 'success', alert: 'loud-alarm', step_check: 'step-pop' },
  custom: {},
  upcomingReminderEnabled: true,
  upcomingReminderMinutes: 15,
  upcomingReminderSound: 'loud-alarm',
};

const STORAGE_KEY = 'sounds';

function sanitize(value: unknown): SoundPreferences {
  if (!value || typeof value !== 'object') return { ...DEFAULT_PREFERENCES };
  const raw = value as Partial<SoundPreferences>;
  const volume = typeof raw.volume === 'number' ? Math.min(2.5, Math.max(0.1, raw.volume)) : 2.0;
  const choices = { ...DEFAULT_PREFERENCES.choices };
  for (const event of ['assignment', 'completion', 'alert', 'step_check'] as SoundEvent[]) {
    const choice = raw.choices?.[event];
    if (typeof choice === 'string' && PRESET_IDS.has(choice)) choices[event] = choice;
  }
  const custom: Partial<Record<SoundEvent, string>> = {};
  for (const event of ['assignment', 'completion', 'alert', 'step_check'] as SoundEvent[]) {
    const dataUrl = raw.custom?.[event];
    if (typeof dataUrl === 'string' && dataUrl.startsWith('data:audio/')) custom[event] = dataUrl;
  }
  const upcomingReminderMinutes =
    typeof raw.upcomingReminderMinutes === 'number' && raw.upcomingReminderMinutes >= 0
      ? raw.upcomingReminderMinutes
      : 15;
  const upcomingReminderSound =
    typeof raw.upcomingReminderSound === 'string' && PRESET_IDS.has(raw.upcomingReminderSound)
      ? raw.upcomingReminderSound
      : 'loud-alarm';

  return {
    enabled: raw.enabled !== false,
    volume,
    choices,
    custom,
    upcomingReminderEnabled: raw.upcomingReminderEnabled !== false,
    upcomingReminderMinutes,
    upcomingReminderSound,
  };
}

let current: SoundPreferences | null = null;
const listeners = new Set<() => void>();

export function getSoundPreferences(): SoundPreferences {
  if (!current) current = sanitize(getDeviceSetting<unknown>(STORAGE_KEY, null));
  return current;
}

export function saveSoundPreferences(next: Partial<SoundPreferences>): SoundPreferences {
  const merged = sanitize({ ...getSoundPreferences(), ...next });
  current = merged;
  setDeviceSetting(STORAGE_KEY, merged);
  for (const listener of listeners) listener();
  return merged;
}

export function resetSoundPreferences(): SoundPreferences {
  current = { ...DEFAULT_PREFERENCES, custom: {} };
  setDeviceSetting(STORAGE_KEY, current);
  for (const listener of listeners) listener();
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSoundPreferences(): SoundPreferences {
  return useSyncExternalStore(subscribe, getSoundPreferences, getSoundPreferences);
}

/* --------------------------------- التشغيل الصوتي المزدوج (Dual Audio Engine) -------------------------------- */

let audioContext: AudioContext | null = null;
let masterLimiter: DynamicsCompressorNode | null = null;
let audioUnlocked = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioContext) audioContext = new Ctor();
  if (audioContext.state === 'suspended' || (audioContext as unknown as { state: string }).state === 'interrupted') {
    void audioContext.resume().catch(() => {});
  }
  return audioContext;
}

/**
 * محدد إشارة ديناميكي احترافي (Master Dynamics Compressor & Brickwall Limiter)
 * يضمن أعلى جودة ممكنة ويمنع حدوث أي تشويه رقمي (Digital Clipping / Overdrive)
 * أو تكسير صوتي يشبه الماس الكهربائي عند رفع مستوى الصوت.
 */
function getMasterLimiter(context: AudioContext): DynamicsCompressorNode {
  if (masterLimiter && masterLimiter.context === context) {
    return masterLimiter;
  }
  const compressor = context.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-3.5, context.currentTime); // سقف الديناميكية قبل التشبع
  compressor.knee.setValueAtTime(6, context.currentTime);
  compressor.ratio.setValueAtTime(16, context.currentTime); // حماية صارمة لمنع التشويه
  compressor.attack.setValueAtTime(0.002, context.currentTime); // استجابة فورية 2ms
  compressor.release.setValueAtTime(0.12, context.currentTime);
  compressor.connect(context.destination);
  masterLimiter = compressor;
  return compressor;
}

/** تحويل المسار إلى عنوان URL مطلق مرتبط بجذر النطاق وليس بالمسار الفرعي للصفحة الحالية */
function resolveSoundUrl(url: string): string {
  if (!url) return '';
  if (url.startsWith('data:') || url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }
  // التأكد من أن المسار يبدأ بـ / ليرتبط بجذر النطاق وليس بالمسارات الفرعية (مثل /tasks/...)
  const rootPath = url.startsWith('/') ? url : '/' + url;
  try {
    if (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null') {
      return new URL(rootPath, window.location.origin).href;
    }
  } catch {}
  return rootPath;
}

const AUDIO_BUFFER_CACHE = new Map<string, AudioBuffer>();

/** تحميل مسبق لكافة الملفات الصوتية في الذاكرة لضمان الاستجابة الفورية الصفرية ودعم الهواتف */
export function preloadSoundSamples(): void {
  const ctx = getAudioContext();
  if (!ctx || typeof window === 'undefined') return;

  const sampleUrls = [
    '/sounds/step-check.wav',
    '/sounds/completion.wav',
    '/sounds/alarm.wav',
    '/sounds/alert.wav',
    '/sounds/assignment.wav',
    '/sounds/reminder.wav',
  ];

  for (const rawUrl of sampleUrls) {
    const url = resolveSoundUrl(rawUrl);
    if (AUDIO_BUFFER_CACHE.has(url)) continue;
    fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((buf) => ctx.decodeAudioData(buf))
      .then((decoded) => {
        AUDIO_BUFFER_CACHE.set(url, decoded);
      })
      .catch(() => {
        // يتم التجاهل بأمان؛ مولد النغمات التوافقية يعمل كبديل فوري كامل
      });
  }
}

/** تُستدعى بعد أول تفاعل من المستخدم لفكّ حظر التشغيل التلقائي في متصفحات الجوال والويب. */
export function unlockAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  if (ctx.state === 'suspended' || (ctx as unknown as { state: string }).state === 'interrupted') {
    void ctx.resume().catch(() => {});
  }

  if (!audioUnlocked) {
    audioUnlocked = true;
    try {
      // بث عينة صامتة لفك قفل محرك Web Audio في Safari و Chrome على الجوال
      const silentBuf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = silentBuf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // ignore
    }

    try {
      // تهيئة عنصر Audio القياسي للهواتف القديمة
      const silentAudio = new Audio('data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA');
      void silentAudio.play().then(() => silentAudio.pause()).catch(() => {});
    } catch {
      // ignore
    }

    preloadSoundSamples();
  }
}

// تثبيت مستمعات فك الحظر عالمياً على مستوى النافذة فوراً
if (typeof window !== 'undefined') {
  const unlockEvents = ['touchstart', 'touchend', 'pointerdown', 'mousedown', 'keydown', 'click'];
  const handleInteraction = () => {
    unlockAudio();
  };
  for (const ev of unlockEvents) {
    window.addEventListener(ev, handleInteraction, { capture: true, passive: true });
  }

  // إعادة تنشيط محرك الصوت فور عودة المستخدم إلى التطبيق بعد قفل الشاشة أو التبديل بين التطبيقات
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      const ctx = getAudioContext();
      if (ctx && (ctx.state === 'suspended' || (ctx as unknown as { state: string }).state === 'interrupted')) {
        void ctx.resume().catch(() => {});
      }
    }
  });

  // بدء التحميل المسبق في وقت الخمول لعدم التأثير على سرعة التحميل الأولى
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => preloadSoundSamples(), { timeout: 3000 });
  } else {
    setTimeout(preloadSoundSamples, 1000);
  }
}

/** تشغيل مباشر فوري بدون انتظار لأي ملف صوتي مُحمّل ومُفكّك مسبقاً في الذاكرة */
function playDecodedSampleSync(context: AudioContext, rawUrl: string, gain: number): boolean {
  const url = resolveSoundUrl(rawUrl);
  const buffer = AUDIO_BUFFER_CACHE.get(url);
  if (!buffer) return false;

  if (context.state === 'suspended' || (context as unknown as { state: string }).state === 'interrupted') {
    void context.resume().catch(() => {});
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  const gainNode = context.createGain();
  gainNode.gain.setValueAtTime(gain, context.currentTime);
  source.connect(gainNode);
  gainNode.connect(getMasterLimiter(context));
  source.start(0);
  return true;
}

async function playDecodedSample(context: AudioContext, rawUrl: string, gain: number): Promise<boolean> {
  const url = resolveSoundUrl(rawUrl);
  let buffer = AUDIO_BUFFER_CACHE.get(url);
  if (!buffer) {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const arrayBuf = await resp.arrayBuffer();
    buffer = await context.decodeAudioData(arrayBuf);
    AUDIO_BUFFER_CACHE.set(url, buffer);
  }
  if (context.state === 'suspended' || (context as unknown as { state: string }).state === 'interrupted') {
    await context.resume();
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  const gainNode = context.createGain();
  gainNode.gain.setValueAtTime(gain, context.currentTime);
  source.connect(gainNode);
  gainNode.connect(getMasterLimiter(context));
  source.start(0);
  return true;
}

function playAudioDirect(rawUrl: string, volume: number): void {
  try {
    const directUrl = resolveSoundUrl(rawUrl);
    const audio = new Audio(directUrl);
    audio.volume = Math.min(1.0, Math.max(0.1, volume > 1 ? 1.0 : volume));
    void audio.play().catch(() => {});
  } catch {}
}

function playPresetTones(context: AudioContext, tones: Tone[], gainMultiplier: number): void {
  if (tones.length === 0) return;
  if (context.state === 'suspended' || (context as unknown as { state: string }).state === 'interrupted') {
    void context.resume().catch(() => {});
  }
  const masterGain = context.createGain();
  masterGain.gain.setValueAtTime(gainMultiplier, context.currentTime);
  masterGain.connect(getMasterLimiter(context));

  const now = context.currentTime + 0.01;
  for (const tone of tones) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = tone.type ?? 'triangle';
    oscillator.frequency.setValueAtTime(tone.freq, now + tone.start);

    const peak = Math.max(0.01, (tone.gain ?? 1.0));
    gain.gain.setValueAtTime(0.001, now + tone.start);
    gain.gain.linearRampToValueAtTime(peak, now + tone.start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + tone.start + tone.duration);

    oscillator.connect(gain);
    gain.connect(masterGain);

    oscillator.start(now + tone.start);
    oscillator.stop(now + tone.start + tone.duration + 0.05);
  }
}

export function playSound(event: SoundEvent | 'reminder', force = false): void {
  const preferences = getSoundPreferences();
  if (!force && !preferences.enabled) return;

  const eventChoice =
    event === 'reminder'
      ? preferences.upcomingReminderSound
      : preferences.choices[event as SoundEvent] ?? 'chime';

  if (eventChoice === 'none') return;

  // 1. إذا كان هناك صوت مخصص رفعه المستخدم
  const custom = event === 'reminder' ? undefined : preferences.custom[event as SoundEvent];
  if (custom) {
    try {
      const audio = new Audio(custom);
      audio.volume = Math.min(1, Math.max(0, preferences.volume > 1 ? 1 : preferences.volume));
      void audio.play().catch(() => undefined);
      return;
    } catch {
      // نكمل إلى النغمة المدمجة
    }
  }

  // العثور على النغمة المختارة بدقة من قائمة الأنماط
  const preset = SOUND_PRESETS.find((entry) => entry.id === eventChoice) ?? SOUND_PRESETS[0];
  if (!preset || preset.id === 'none') return;

  const context = getAudioContext();
  if (context && (context.state === 'suspended' || (context as unknown as { state: string }).state === 'interrupted')) {
    void context.resume().catch(() => {});
  }

  // تحجيم ذكي متزن للصوت لمنع أي تشويه رقمي:
  // 100% -> 0.85, 200% (الافتراضي العالي) -> 1.45, 250% (أقصى علو) -> 1.7
  const effectiveGain = Math.min(1.75, Math.max(0.2, preferences.volume * 0.72));

  // 2. إذا كان النمط المختار مرتبطًا بملف استوديو حقيقي عالي الدقة (WAV)
  if (preset.sampleUrl) {
    if (context && context.state !== 'closed') {
      // محاولة التشغيل الفوري المتزامن من الذاكرة (0ms تأخير)
      const playedSync = playDecodedSampleSync(context, preset.sampleUrl, effectiveGain);
      if (!playedSync) {
        // إذا لم يكن الملف في الذاكرة بعد: نُشغّل النغمات التوافقية فوراً بدون صمت أو انتظار
        if (preset.tones.length > 0) {
          playPresetTones(context, preset.tones, effectiveGain);
        } else {
          playAudioDirect(preset.sampleUrl, preferences.volume);
        }
        // ونبدأ تحميل وفك الملف بالخلفية ليكون متاحاً للمرات القادمة
        void playDecodedSample(context, preset.sampleUrl, effectiveGain).catch(() => {});
      }
    } else {
      playAudioDirect(preset.sampleUrl, preferences.volume);
    }
    return;
  }

  // 3. إذا كان النمط توليدي إلكتروني (نغمات هارمونية نقية واضحة)
  if (context && preset.tones.length > 0) {
    playPresetTones(context, preset.tones, effectiveGain);
  }
}

/** يعيد صوتًا مناسبًا لنوع الإشعار. */
export function soundForNotification(type: string): SoundEvent {
  switch (type) {
    case 'task.assigned':
    case 'task.awaiting_approval':
    case 'membership.added':
      return 'assignment';
    case 'task.completed':
    case 'task.approved':
      return 'completion';
    default:
      return 'alert';
  }
}
