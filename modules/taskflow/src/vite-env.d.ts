/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />
/// <reference types="vite-plugin-pwa/react" />

/**
 * الواجهة الضيقة التي يكشفها preload في تطبيق Electron.
 * غير موجودة في المتصفح (تكون undefined)، لذا تُفحص دائمًا قبل الاستخدام.
 */
interface TaskflowDesktopApi {
  isDesktop: true;
  getInfo(): Promise<{ isDesktop: boolean; platform: string; version: string; packaged: boolean }>;
  applyOtaUpdate?(): Promise<{ ok: boolean; buildId?: string; error?: string }>;
  /** الاشتراك في تقدم تنزيل التحديث الهوائي؛ يعيد دالة إلغاء الاشتراك. */
  onUpdateProgress?(callback: (data: TaskflowAndroidUpdateProgress) => void): () => void;
  /** إشعار نظام أصلي بوجود تحديث (مرة واحدة لكل نسخة). */
  notifyUpdateAvailable?(buildId: string): Promise<boolean>;
  /** يُستدعى عند ضغط المستخدم على إشعار التحديث في النظام. */
  onUpdateRequested?(callback: () => void): () => void;
}

/**
 * واجهة جسر تطبيق الأندرويد (APK) لتطبيق التحديثات الفورية في الخلفية.
 */
interface TaskflowAndroidApi {
  isAndroidApp?: boolean;
  checkVersionAsync?(): void;
  downloadAndInstallApk?(downloadUrl?: string): boolean;
  installDownloadedUpdate?(): void;
  getUpdateState?(): string;
  getInstalledVersion?(): string;
}

/** حالة تنزيل وتثبيت تحديث الأندرويد كما يرسلها التطبيق الأصلي. */
interface TaskflowAndroidUpdateProgress {
  state: 'starting' | 'pending' | 'downloading' | 'verifying' | 'ready' | 'installing' | 'permission' | 'failed';
  downloaded: number;
  total: number;
  percent: number;
  versionName?: string;
  message?: string;
  at?: number;
  /** الويندوز: عدد الملفات المُنزَّلة من إجمالي ملفات التحديث. */
  filesDone?: number;
  filesTotal?: number;
}

interface Window {
  taskflowDesktop?: TaskflowDesktopApi;
  taskflowAndroid?: TaskflowAndroidApi;
  __onTaskflowRemoteVersion?: (data: { buildId?: string; versionName?: string; android?: boolean }) => void;
  __onTaskflowUpdateProgress?: (data: TaskflowAndroidUpdateProgress) => void;
}
