import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth, useActor } from '@/app/auth';
import { useTheme } from '@/app/theme';
import { useI18n, LanguageSelector } from '@/app/i18n';
import { useToast } from '@/app/toast';
import { APP_VERSION } from '@/app/app-version';
import {
  THEME_PRESETS,
  buildThemePalette,
  tokensFromPreset,
  type ThemePreset,
} from '@/app/theme-presets';
import {
  getDeviceSetting,
  setDeviceSetting,
  saveSetting,
  deleteScopedSetting,
} from '@/services/settings-service';
import { SETTING_KEYS } from '@/domain/settings';
import type { ThemeTokens } from '@/domain/types';
import {
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  ErrorAlert,
  PageHeader,
  SelectInput,
  Switch,
} from '@/components/ui';
import { Icon, type IconName } from '@/components/Icons';
import {
  playSound,
  resetSoundPreferences,
  saveSoundPreferences,
  SOUND_PRESETS,
  useSoundPreferences,
  type SoundEvent,
} from '@/app/sound';
import {
  allNavItems,
  moveNavItemTo,
  resetNavPrefs,
  setNavItemHidden,
  useNavPrefs,
  type NavCatalogItem,
} from '@/app/nav-prefs';

export function SettingsPage({ scope = 'company' }: { scope?: 'company' | 'platform' }) {
  const { snapshot, settings, gateway, signOut, canAny } = useAuth();
  const actor = useActor();
  const toast = useToast();
  const { t } = useI18n();
  const { preference, setPreference, applyBranding } = useTheme();
  const navigate = useNavigate();
  const platformScope = scope === 'platform';
  const [resetOpen, setResetOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentCustomTheme, setCurrentCustomTheme] = useState<ThemeTokens | null>(() =>
    getDeviceSetting<ThemeTokens | null>('userThemeTokens', null),
  );

  const canCustomizeNav =
    !platformScope &&
    (snapshot?.isPlatformOwner ||
      canAny([
        'company.manage',
        'branch.manage',
        'brand.manage',
        'company.settings.manage',
        'role.view',
        'supervision.manage',
        'task.template.manage',
        'report.view',
      ]));

  type SettingsTab = 'theme' | 'sounds' | 'account' | 'language' | 'system' | 'nav';

  const [searchParams, setSearchParams] = useSearchParams();
  const urlTab = searchParams.get('tab') as SettingsTab | null;
  const validTabs: SettingsTab[] = [
    ...(!platformScope ? ['sounds' as const] : []),
    'system',
    ...(canCustomizeNav ? ['nav' as const] : []),
  ];

  const [activeTab, setActiveTab] = useState<SettingsTab>(() => {
    if (urlTab && validTabs.includes(urlTab)) {
      return urlTab;
    }
    return validTabs[0];
  });

  useEffect(() => {
    if (urlTab && validTabs.includes(urlTab) && urlTab !== activeTab) {
      setActiveTab(urlTab);
    }
  }, [urlTab]);

  const handleSelectTab = (tab: SettingsTab) => {
    setActiveTab(tab);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('tab', tab);
        return next;
      },
      { replace: true },
    );
  };

  const tabDefs: Array<{ key: SettingsTab; label: string; icon: IconName }> = [
    ...(!platformScope ? [{ key: 'sounds' as const, label: t('الأصوات والتنبيهات'), icon: 'bell' as IconName }] : []),
    { key: 'system', label: t('التطبيق والبيانات'), icon: 'info' },
    ...(canCustomizeNav ? [{ key: 'nav' as const, label: t('ترتيب القوائم'), icon: 'list' as IconName }] : []),
  ];

  const modes: Array<{ key: 'light' | 'dark' | 'system'; label: string; icon: 'sun' | 'moon' | 'monitor' }> = [
    { key: 'light', label: 'فاتح', icon: 'sun' },
    { key: 'dark', label: 'داكن', icon: 'moon' },
    { key: 'system', label: 'حسب النظام', icon: 'monitor' },
  ];

  const presetGroups: Array<{ label: string; icon: 'sun' | 'moon' | 'sparkles'; items: ThemePreset[] }> = [
    {
      label: '🌤️ ثيمات مهدئة ووسط (مريحة للعين)',
      icon: 'sun',
      items: THEME_PRESETS.filter((entry) => entry.family === 'intermediate'),
    },
    {
      label: '🌆 تدرجات الغسق والوسط',
      icon: 'sparkles',
      items: THEME_PRESETS.filter((entry) => entry.family === 'gradient-intermediate'),
    },
    {
      label: '☀️ ثيمات نهارية',
      icon: 'sun',
      items: THEME_PRESETS.filter(
        (entry) =>
          entry.mode === 'light' &&
          entry.family !== 'gradient' &&
          entry.family !== 'intermediate' &&
          entry.family !== 'gradient-intermediate',
      ),
    },
    {
      label: '🌙 ثيمات ليلية',
      icon: 'moon',
      items: THEME_PRESETS.filter(
        (entry) =>
          entry.mode === 'dark' &&
          entry.family !== 'gradient' &&
          entry.family !== 'intermediate' &&
          entry.family !== 'gradient-intermediate',
      ),
    },
  ];

  const isPresetActive = (preset: ThemePreset) => {
    const activeTokens = currentCustomTheme ?? settings?.theme;
    if (!activeTokens) return false;
    return (
      activeTokens.primary.toLowerCase() === preset.primary.toLowerCase() &&
      activeTokens.accent.toLowerCase() === preset.accent.toLowerCase() &&
      activeTokens.mode === preset.mode
    );
  };

  const handleSelectPreset = async (preset: ThemePreset) => {
    const nextTokens = tokensFromPreset(preset);
    const mode = preset.mode === 'dark' ? 'dark' : 'light';
    applyBranding(nextTokens, mode);
    setPreference(mode);
    setDeviceSetting('userThemeTokens', nextTokens);
    setDeviceSetting('userPresetId', preset.id);
    setCurrentCustomTheme(nextTokens);
    toast.success(`تم تفعيل ثيم "${preset.name}" بنجاح!`);

    if (actor) {
      try {
        await saveSetting(gateway, actor, {
          scopeType: 'user',
          scopeId: actor.userId,
          key: SETTING_KEYS.theme,
          value: nextTokens,
        });
      } catch {
        // إذا كانت الصلاحيات تمنع الحفظ السحابي، فالحفظ المحلي يضمن بقاء الثيم مفعلاً دائماً
      }
    }
  };

  const handleResetTheme = async () => {
    setDeviceSetting('userThemeTokens', null);
    setDeviceSetting('userPresetId', null);
    setCurrentCustomTheme(null);
    if (settings?.theme) {
      applyBranding(settings.theme, undefined, 'company');
      if (settings.theme.mode !== 'system') setPreference(settings.theme.mode);
    }
    toast.success('تمت العودة لمظهر المنشأة الموحد بنجاح.');

    if (actor) {
      try {
        await deleteScopedSetting(gateway, actor, 'user', actor.userId, SETTING_KEYS.theme);
      } catch {
        // ignore
      }
    }
  };

  return (
    <div className="page">
      <PageHeader
        title={platformScope ? 'إعدادات الحساب' : 'الإعدادات'}
        subtitle={
          platformScope
            ? 'تفضيلات جهازك وحسابك الشخصي. إعدادات المنصة والمنشآت منفصلة تمامًا.'
            : 'تفضيلاتك الشخصية، المظهر، الأصوات، وتجربة الاستخدام على هذا الجهاز.'
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      <div
        className="tabs"
        role="tablist"
        style={{
          marginBottom: 20,
          gap: 6,
          borderBottom: '1px solid var(--border)',
          paddingBottom: 2,
          overflowX: 'auto',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        {tabDefs.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`tab ${isActive ? 'active' : ''}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 18px',
                fontWeight: isActive ? 700 : 500,
                borderBottom: isActive ? '2px solid var(--primary)' : '2px solid transparent',
                color: isActive ? 'var(--primary-strong)' : 'var(--text-2)',
                background: isActive ? 'var(--surface-2)' : 'transparent',
                borderRadius: '8px 8px 0 0',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                transition: 'all 150ms ease',
              }}
              onClick={() => handleSelectTab(tab.key)}
            >
              <Icon name={tab.icon} size={16} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'theme' && (
        <div className="col" style={{ gap: 18, maxWidth: 960 }}>
          <Card>
            <CardHeader
              title="المظهر والثيمات الجاهزة"
              actions={
                <Button
                  variant="ghost"
                  size="sm"
                  icon="theme"
                  onClick={() => navigate('/theming')}
                >
                  المحرر المتقدم
                </Button>
              }
            />
            <div className="card-body col" style={{ gap: 14 }}>
              <div>
                <div className="label">وضع الألوان الأساسي</div>
                <div className="row wrap" style={{ marginTop: 6, gap: 8 }}>
                  {modes.map((mode) => (
                    <Button
                      key={mode.key}
                      variant={preference === mode.key ? 'soft' : 'outline'}
                      icon={mode.icon}
                      onClick={() => setPreference(mode.key)}
                    >
                      {mode.label}
                    </Button>
                  ))}
                </div>
              </div>

              {!platformScope ? (
                <div className="col" style={{ gap: 10, marginTop: 8 }}>
                  <div className="row between wrap" style={{ gap: 8 }}>
                    <div>
                      <div className="strong small">معرض الثيمات المريحة للعين</div>
                      <div className="tiny muted">
                        اختر الثيم المفضل لك ليُطبَّق فوراً على جهازك وحسابك الشخصي.
                      </div>
                    </div>
                    {currentCustomTheme ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon="undo"
                        onClick={() => void handleResetTheme()}
                      >
                        استعادة مظهر المنشأة الموحد
                      </Button>
                    ) : null}
                  </div>

                  {presetGroups.map((group) => (
                    <div key={group.label} className="col" style={{ gap: 8, marginTop: 6 }}>
                      <div className="row tiny muted" style={{ gap: 6, fontWeight: 700 }}>
                        <Icon name={group.icon} size={13} />
                        {group.label}
                      </div>
                      <div className="theme-grid">
                        {group.items.map((preset) => {
                          const palette = buildThemePalette(
                            tokensFromPreset(preset),
                            preset.mode === 'dark' ? 'dark' : 'light',
                          );
                          const active = isPresetActive(preset);
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              className={`theme-card ${active ? 'active' : ''}`}
                              onClick={() => void handleSelectPreset(preset)}
                              aria-pressed={active}
                              title={preset.hint}
                            >
                              <span
                                className="theme-preview"
                                style={{
                                  backgroundColor: palette.bg,
                                  backgroundImage: palette.bgImage === 'none' ? undefined : palette.bgImage,
                                  borderColor: palette.border,
                                }}
                              >
                                <span
                                  className="theme-preview-side"
                                  style={{
                                    backgroundColor: palette.sidebarBg,
                                    backgroundImage:
                                      palette.sidebarImage === 'none' ? undefined : palette.sidebarImage,
                                    borderColor: palette.sidebarBorder,
                                  }}
                                >
                                  <i style={{ background: palette.sidebarText }} />
                                  <i style={{ background: palette.sidebarLink }} />
                                  <i style={{ background: palette.sidebarActiveBg }} />
                                  <i style={{ background: palette.sidebarMuted }} />
                                </span>
                                <span className="theme-preview-main">
                                  <span
                                    className="theme-preview-card"
                                    style={{ background: palette.surface, borderColor: palette.border }}
                                  >
                                    <i style={{ background: palette.text }} />
                                    <i style={{ background: palette.muted }} />
                                    <em style={{ background: palette.primary }} />
                                  </span>
                                </span>
                              </span>
                              <span className="theme-card-name">
                                <span className="small strong">{preset.name}</span>
                                {active ? (
                                  <span style={{ color: 'var(--primary)', marginLeft: 4 }}>✓</span>
                                ) : null}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              {!platformScope ? (
                <div className="meta-row" style={{ marginTop: 8 }}>
                  <span className="meta-label">المنطقة الزمنية</span>
                  <span className="meta-value">{settings?.timeZone ?? 'Asia/Riyadh'}</span>
                </div>
              ) : null}
              <div className="meta-row">
                <span className="meta-label">اللغة</span>
                <span className="meta-value">العربية (RTL)</span>
              </div>
            </div>
          </Card>
        </div>
      )}

      {activeTab === 'sounds' && !platformScope && (
        <div className="col" style={{ gap: 18, maxWidth: 960 }}>
          <SoundSettingsCard />
        </div>
      )}

      {activeTab === 'account' && (
        <div className="col" style={{ gap: 18, maxWidth: 960 }}>
          <Card>
            <CardHeader title="الجلسة والحساب" />
            <div className="card-body col" style={{ gap: 12 }}>
              <div className="small">
                <div className="strong">{platformScope ? snapshot?.profile?.fullName : snapshot?.membershipProfile?.fullName}</div>
                <div className="muted" dir="ltr">
                  {snapshot?.session.email}
                </div>
              </div>
              <div>
                <Button
                  icon="logout"
                  onClick={async () => {
                    await signOut();
                    navigate('/login');
                  }}
                >
                  تسجيل الخروج
                </Button>
              </div>
              <p className="hint">
                تسجيل الخروج لا يمسح البيانات المحلية، حفاظًا على أي تغييرات بانتظار المزامنة.
              </p>
            </div>
          </Card>

          {!platformScope ? (
            <Card>
              <CardHeader title="سياسات المنشأة الموروثة (للقراءة فقط)" />
              <div className="card-body col" style={{ gap: 10 }}>
                <div className="meta-row">
                  <span className="meta-label">تذكير قبل الاستحقاق</span>
                  <span className="meta-value">
                    {settings ? `${settings.notifications.dueSoonLeadMinutes} دقيقة` : '—'}
                  </span>
                </div>
                <div className="meta-row">
                  <span className="meta-label">تنبيه المتأخرة</span>
                  <span className="meta-value">
                    {settings?.notifications.overdueEnabled ? 'مفعّل' : 'معطّل'}
                  </span>
                </div>
                <div className="meta-row">
                  <span className="meta-label">تصعيد للمشرف</span>
                  <span className="meta-value">
                    {settings?.notifications.escalateToSupervisor
                      ? `بعد ${settings.notifications.escalateAfterHours} ساعة`
                      : 'غير مفعّل'}
                  </span>
                </div>
                <div className="meta-row">
                  <span className="meta-label">المهام الشخصية</span>
                  <span className="meta-value">
                    {settings?.personal.enabledForAllMembers ? 'مسموحة للأعضاء' : 'مقيّدة بصلاحية'}
                  </span>
                </div>
                <p className="hint">
                  هذه سياسات المنشأة ولا تُعدَّل من الإعدادات الشخصية. تُدار من مساحة إعدادات
                  المنشأة، والإشعارات داخل التطبيق أولًا.
                </p>
              </div>
            </Card>
          ) : null}
        </div>
      )}

      {activeTab === 'language' && (
        <div className="col" style={{ gap: 18, maxWidth: 960 }}>
          <Card>
            <CardHeader
              title={t('لغة الواجهة')}
              subtitle={t('اختر لغة الواجهة المفضلة لك، حيث سيتم تفعيل التخطيط والاتجاه المناسب تلقائيًا (RTL / LTR).')}
            />
            <div className="card-body">
              <LanguageSelector />
            </div>
          </Card>
        </div>
      )}

      {activeTab === 'system' && (
        <div className="col" style={{ gap: 18, maxWidth: 960 }}>
          <Card>
            <CardHeader
              title={t('لغة الواجهة')}
              subtitle={t('تحديد لغة التطبيق والعرض لجميع الشاشات والقوائم.')}
            />
            <div className="card-body">
              <LanguageSelector />
            </div>
          </Card>

          <Card>
            <CardHeader title="التطبيق" />
            <div className="card-body col" style={{ gap: 10 }}>
              <div className="meta-row">
                <span className="meta-label">الإصدار</span>
                <span className="meta-value">{APP_VERSION}</span>
              </div>
              <div className="meta-row">
                <span className="meta-label">المنصة</span>
                <span className="meta-value">
                  {navigator.userAgent.includes('Electron') ? 'سطح المكتب (Electron)' : 'ويب / PWA'}
                </span>
              </div>
              <div className="meta-row">
                <span className="meta-label">حالة الشبكة</span>
                <span className="meta-value">{navigator.onLine ? 'متصل' : 'دون اتصال'}</span>
              </div>
              <p className="hint">
                التحديثات التلقائية مفعّلة: يفحص التطبيق وجود أي تحديثات جديدة عبر السحابة تلقائياً.
              </p>
            </div>
          </Card>

          <Card>
            <CardHeader title="البيانات والخصوصية" />
            <div className="card-body col" style={{ gap: 10 }}>
              <div className="meta-row">
                <span className="meta-label">وضع البيانات</span>
                <span className="meta-value">
                  {gateway.kind === 'local' ? 'محلي (IndexedDB على هذا الجهاز)' : 'Supabase (سحابي)'}
                </span>
              </div>
              <div className="meta-row">
                <span className="meta-label">دعم العمل دون اتصال</span>
                <span className="meta-value">{gateway.supportsOffline ? 'قراءة كاملة وكتابات محدودة' : 'غير مفعّل'}</span>
              </div>
              <p className="hint">
                <Icon name="lock" size={12} />{' '}
                {platformScope
                  ? 'هذه المساحة تعرض تفضيلات الحساب والجهاز فقط؛ لا تعرض بيانات منشأة أو مهامًا.'
                  : 'بياناتك الشخصية محفوظة على هذا الجهاز. سياسات المنشأة تظهر أعلاه للقراءة فقط.'}
              </p>
            </div>
          </Card>

          {gateway.kind === 'local' && gateway.resetLocalState ? (
            <Card>
              <CardHeader title="منطقة خطر" />
              <div className="card-body col" style={{ gap: 10 }}>
                <p className="small">
                  مسح كل البيانات المحلية على هذا الجهاز، بما فيها الحسابات والمنشآت والمهام
                  والمرفقات. لا يمكن التراجع. صدّر نسخة احتياطية أولًا إن كنت تحتاجها.
                </p>
                <div>
                  <Button variant="danger" icon="trash" onClick={() => setResetOpen(true)}>
                    مسح البيانات المحلية
                  </Button>
                </div>
              </div>
            </Card>
          ) : null}
        </div>
      )}

      {activeTab === 'nav' && canCustomizeNav && (
        <div className="col" style={{ gap: 18, maxWidth: 960 }}>
          <NavOrderCard />
        </div>
      )}

      <ConfirmDialog
        open={resetOpen}
        title="مسح كل البيانات المحلية"
        message={
          <div className="col">
            <p className="danger-text strong">
              هذا الإجراء نهائي على هذا الجهاز. اكتب «مسح» للتأكيد.
            </p>
            <input
              className="input"
              value={confirmText}
              onChange={(event) => setConfirmText(event.target.value)}
              placeholder="مسح"
              aria-label="تأكيد المسح"
            />
          </div>
        }
        confirmLabel="مسح نهائي"
        danger
        loading={busy}
        onClose={() => {
          setResetOpen(false);
          setConfirmText('');
        }}
        onConfirm={async () => {
          if (confirmText.trim() !== 'مسح') {
            setError('اكتب «مسح» حرفيًا للتأكيد.');
            return;
          }
          if (!gateway.resetLocalState) return;
          setBusy(true);
          try {
            await gateway.resetLocalState();
            await signOut();
            navigate('/login');
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'تعذّر مسح البيانات');
          } finally {
            setBusy(false);
            setResetOpen(false);
          }
        }}
      />
    </div>
  );
}

const SOUND_EVENTS: Array<{ key: SoundEvent; label: string; hint: string }> = [
  { key: 'assignment', label: 'إسناد مهمة', hint: 'عند وصول إشعار مهمة جديدة إليك.' },
  { key: 'completion', label: 'اكتمال مهمة', hint: 'عند إكمال مهمة أو اعتمادها.' },
  { key: 'step_check', label: 'التأشير على خطوة فحص ✨', hint: 'صوت تفاعلي يصدر فور وضع علامة صح على أي خطوة داخل الجولة.' },
  { key: 'alert', label: 'تنبيه', hint: 'للمهام المتأخرة أو القريبة من الاستحقاق أو المُرجعة.' },
];

function SoundSettingsCard() {
  const preferences = useSoundPreferences();
  const [error, setError] = useState<string | null>(null);

  function upload(event: SoundEvent, file: File | undefined) {
    setError(null);
    if (!file) return;
    if (!file.type.startsWith('audio/')) {
      setError('اختر ملفًا صوتيًا (mp3، wav، ogg، m4a).');
      return;
    }
    if (file.size > 1_500_000) {
      setError('حجم الملف كبير. اختر صوتًا قصيرًا أقل من 1.5 ميجابايت.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : null;
      if (!result) return;
      saveSoundPreferences({ custom: { ...preferences.custom, [event]: result } });
      playSound(event, true);
    };
    reader.onerror = () => setError('تعذّر قراءة الملف الصوتي.');
    reader.readAsDataURL(file);
  }

  return (
    <Card>
      <CardHeader title="الأصوات" />
      <div className="card-body col" style={{ gap: 14 }}>
        <div className="row wrap" style={{ justifyContent: 'space-between', gap: 10 }}>
          <Switch
            checked={preferences.enabled}
            onChange={(enabled) => saveSoundPreferences({ enabled })}
            label="تشغيل أصوات التنبيهات"
          />
          <Button size="sm" variant="ghost" icon="undo" onClick={() => { resetSoundPreferences(); }}>
            استعادة الافتراضي
          </Button>
        </div>

        {error ? <ErrorAlert message={error} /> : null}

        <div>
          <div className="row between" style={{ alignItems: 'center' }}>
            <div className="label">مستوى الصوت والتضخيم</div>
            <span className="small strong" style={{ color: preferences.volume > 1.2 ? 'var(--primary)' : undefined }}>
              {Math.round(preferences.volume * 100)}% {preferences.volume > 1.5 ? '⚡ أضعاف مضاعفة' : preferences.volume > 1.0 ? '🔥 مضاعف' : ''}
            </span>
          </div>
          <div className="row" style={{ gap: 10, marginTop: 6, alignItems: 'center' }}>
            <input
              type="range"
              min={20}
              max={250}
              step={10}
              value={Math.round(preferences.volume * 100)}
              onChange={(event) =>
                saveSoundPreferences({ volume: Number(event.target.value) / 100 })
              }
              style={{ accentColor: 'var(--primary)', flex: 1 }}
              aria-label="مستوى الصوت"
            />
          </div>
          <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
            <Button
              size="sm"
              variant={Math.round(preferences.volume * 100) === 100 ? 'soft' : 'ghost'}
              onClick={() => {
                saveSoundPreferences({ volume: 1.0 });
                setTimeout(() => playSound('assignment', true), 30);
              }}
            >
              100% عادي
            </Button>
            <Button
              size="sm"
              variant={Math.round(preferences.volume * 100) === 200 ? 'soft' : 'ghost'}
              onClick={() => {
                saveSoundPreferences({ volume: 2.0 });
                setTimeout(() => playSound('assignment', true), 30);
              }}
            >
              200% ضعف الصوت 🔥
            </Button>
            <Button
              size="sm"
              variant={Math.round(preferences.volume * 100) === 250 ? 'soft' : 'ghost'}
              onClick={() => {
                saveSoundPreferences({ volume: 2.5 });
                setTimeout(() => playSound('assignment', true), 30);
              }}
            >
              250% أقصى تضخيم ⚡
            </Button>
          </div>
        </div>

        <div className="col" style={{ gap: 12 }}>
          {SOUND_EVENTS.map((entry) => {
            const custom = preferences.custom[entry.key];
            return (
              <div key={entry.key} className="col" style={{ gap: 6 }}>
                <div className="row wrap" style={{ gap: 8, alignItems: 'flex-end' }}>
                  <div className="grow" style={{ minWidth: 170 }}>
                    <SelectInput
                      label={entry.label}
                      value={preferences.choices[entry.key]}
                      onChange={(event) => {
                        const val = event.target.value;
                        saveSoundPreferences({
                          choices: { ...preferences.choices, [entry.key]: val },
                        });
                        setTimeout(() => playSound(entry.key, true), 30);
                      }}
                      hint={entry.hint}
                    >
                      {SOUND_PRESETS.map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.label}
                        </option>
                      ))}
                    </SelectInput>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    icon="bell"
                    onClick={() => playSound(entry.key, true)}
                  >
                    تجربة
                  </Button>
                  <label className="btn btn-sm btn-ghost" style={{ cursor: 'pointer' }}>
                    <Icon name="upload" size={14} /> صوت مخصص
                    <input
                      type="file"
                      accept="audio/*"
                      hidden
                      onChange={(event) => {
                        upload(entry.key, event.target.files?.[0]);
                        event.target.value = '';
                      }}
                    />
                  </label>
                  {custom ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon="trash"
                      onClick={() => {
                        const next = { ...preferences.custom };
                        delete next[entry.key];
                        saveSoundPreferences({ custom: next });
                      }}
                    >
                      إزالة المخصص
                    </Button>
                  ) : null}
                </div>
                {custom ? <span className="tiny muted">يُستخدم الصوت المخصص بدلًا من النغمة.</span> : null}
              </div>
            );
          })}
        </div>

        <div style={{ padding: 14, background: 'var(--surface-2)', borderRadius: 10, border: '1px solid var(--border)' }}>
          <div className="row wrap between" style={{ gap: 10 }}>
            <div>
              <div className="strong small">⏰ التنبيه الصوتي المسبق قبل موعد الجولة / المهمة</div>
              <div className="tiny muted">
                إصدار تنبيه صوتي عالي وإشعار مرئي قبل حلول موعد الجولة المجدولة لتجهيز نفسك.
              </div>
            </div>
            <Switch
              checked={preferences.upcomingReminderEnabled}
              onChange={(upcomingReminderEnabled) => saveSoundPreferences({ upcomingReminderEnabled })}
              label="تفعيل التنبيه المسبق"
            />
          </div>

          {preferences.upcomingReminderEnabled ? (
            <div className="row wrap" style={{ gap: 10, marginTop: 12, alignItems: 'flex-end' }}>
              <div className="grow" style={{ minWidth: 160 }}>
                <SelectInput
                  label="وقت التنبيه قبل الموعد"
                  value={String(preferences.upcomingReminderMinutes)}
                  onChange={(event) =>
                    saveSoundPreferences({ upcomingReminderMinutes: Number(event.target.value) })
                  }
                >
                  <option value="5">قبل الموعد بـ 5 دقائق</option>
                  <option value="10">قبل الموعد بـ 10 دقائق</option>
                  <option value="15">قبل الموعد بـ 15 دقيقة (الموصى به)</option>
                  <option value="30">قبل الموعد بـ 30 دقيقة</option>
                  <option value="45">قبل الموعد بـ 45 دقيقة</option>
                  <option value="60">قبل الموعد بساعة (60 دقيقة)</option>
                </SelectInput>
              </div>
              <div className="grow" style={{ minWidth: 160 }}>
                <SelectInput
                  label="نغمة التنبيه المسبق"
                  value={preferences.upcomingReminderSound}
                  onChange={(event) => {
                    const val = event.target.value;
                    saveSoundPreferences({ upcomingReminderSound: val });
                    setTimeout(() => playSound('reminder', true), 30);
                  }}
                >
                  {SOUND_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                    </option>
                  ))}
                </SelectInput>
              </div>
              <Button
                size="sm"
                variant="outline"
                icon="bell"
                onClick={() => playSound('reminder', true)}
              >
                تجربة الصوت
              </Button>
            </div>
          ) : null}
        </div>

        <p className="hint" style={{ margin: 0 }}>
          <Icon name="bell" size={12} /> تعمل الأصوات بعد أول تفاعل مع الصفحة (سياسة المتصفحات).
          التفضيلات محفوظة على هذا الجهاز فقط. إشعارات المهام تُفحص كل 30 ثانية وتصدر صوتًا
          للمهام الجديدة وعند اكتمالها.
        </p>
      </div>
    </Card>
  );
}

function NavOrderCard() {
  const prefs = useNavPrefs();
  const items = allNavItems(prefs);
  const [dragFrom, setDragFrom] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);

  const groups = new Map<string, NavCatalogItem[]>();
  for (const item of items) {
    const list = groups.get(item.group) ?? [];
    list.push(item);
    groups.set(item.group, list);
  }

  function moveWithinGroup(item: NavCatalogItem, direction: -1 | 1) {
    const groupItems = groups.get(item.group) ?? [];
    const index = groupItems.findIndex((entry) => entry.to === item.to);
    const target = groupItems[index + direction];
    if (target) moveNavItemTo(prefs, item.to, target.to);
  }

  function resetDrag() {
    setDragFrom(null);
    setDragOver(null);
  }

  return (
    <Card>
      <CardHeader title="ترتيب القائمة والشاشات" />
      <div className="card-body col" style={{ gap: 12 }}>
        <p className="hint" style={{ margin: 0 }}>
          اسحب العنصر من المقبض ⠿ لترتيبه داخل قسمه، وبدّل المفتاح لإظهاره أو إخفائه. التفضيل لهذا
          الجهاز فقط، وإخفاء عنصر لا يلغي صلاحيتك ولا يمنع الوصول عبر الرابط المباشر.
        </p>
        {[...groups.entries()].map(([group, groupItems]) => (
          <div key={group} className="col" style={{ gap: 2 }}>
            <div className="tiny muted" style={{ padding: '4px 8px', fontWeight: 700 }}>
              {group}
            </div>
            {groupItems.map((item) => {
              const hidden = prefs.hidden.includes(item.to);
              const dragging = dragFrom === item.to;
              const over = dragOver === item.to && dragFrom !== null && dragFrom !== item.to;
              return (
                <div
                  key={item.to}
                  className={`nav-pref-row${dragging ? ' dragging' : ''}${over ? ' drag-over' : ''}`}
                  onDragOver={(event) => {
                    if (!dragFrom || dragFrom === item.to) return;
                    const source = items.find((entry) => entry.to === dragFrom);
                    if (!source || source.group !== item.group) return;
                    event.preventDefault();
                    setDragOver(item.to);
                  }}
                  onDragLeave={() => setDragOver((current) => (current === item.to ? null : current))}
                  onDrop={(event) => {
                    event.preventDefault();
                    if (dragFrom) moveNavItemTo(prefs, dragFrom, item.to);
                    resetDrag();
                  }}
                >
                  <span
                    className="nav-drag-handle"
                    role="button"
                    tabIndex={0}
                    draggable
                    aria-label={`اسحب ${item.label} لترتيبه`}
                    title="اسحب للترتيب، أو استخدم السهمين لأعلى/لأسفل"
                    onDragStart={(event) => {
                      setDragFrom(item.to);
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData('text/plain', item.to);
                    }}
                    onDragEnd={resetDrag}
                    onKeyDown={(event) => {
                      if (event.key === 'ArrowUp') {
                        event.preventDefault();
                        moveWithinGroup(item, -1);
                      }
                      if (event.key === 'ArrowDown') {
                        event.preventDefault();
                        moveWithinGroup(item, 1);
                      }
                    }}
                  >
                    <Icon name="menu" size={16} />
                  </span>
                  <span className={`grow small ${hidden ? 'muted' : ''}`}>{item.label}</span>
                  <Switch
                    checked={!hidden}
                    showLabel={false}
                    onChange={(visible) => setNavItemHidden(prefs, item.to, !visible)}
                    label={`إظهار ${item.label}`}
                  />
                </div>
              );
            })}
          </div>
        ))}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button size="sm" variant="ghost" icon="undo" onClick={() => resetNavPrefs()}>
            استعادة الافتراضي
          </Button>
        </div>
      </div>
    </Card>
  );
}
