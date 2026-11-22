import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/app/auth';
import { useTheme } from '@/app/theme';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ErrorAlert,
  LoadingBlock,
  PageHeader,
  SelectInput,
  SwitchField,
  TextArea,
  TextInput,
} from '@/components/ui';
import { BrandIcon } from '@/components/BrandIcon';
import { Icon } from '@/components/Icons';
import { useToast } from '@/app/toast';
import {
  buildThemePalette,
  contrastRatio,
  DEFAULT_GRADIENT_DARK,
  DEFAULT_GRADIENT_LIGHT,
  extractPaletteFromImage,
  FONT_PRESETS,
  sanitizeThemeTokens,
  type FontPreset,
} from '@/app/theme-presets';
import {
  PLATFORM_THEME_GROUPS,
  PLATFORM_THEME_PRESETS,
  platformThemeFromPreset,
  themeMatchesPlatformPreset,
} from '@/app/platform-theme-presets';
import { publishPlatformBranding } from '@/app/platform-branding';
import { DEFAULT_THEME } from '@/domain/settings';
import { DEFAULT_PLATFORM_BRANDING, type PlatformBranding } from '@/data/types';
import type { ThemeTokens } from '@/domain/types';
import {
  DEFAULT_PLATFORM_OPERATIONS_SETTINGS,
  type PlatformOperationsSettings,
  type SubscriptionPlan,
} from '@/domain/billing';
import {
  listSubscriptionPlans,
  loadPlatformOperationsSettings,
  savePlatformOperationsSettings,
} from '@/services/billing-service';
import { toUserMessage } from '@/domain/errors';

const GRADIENT_LIGHT_FALLBACK = [...DEFAULT_GRADIENT_LIGHT, '#f8fafc'];
const GRADIENT_DARK_FALLBACK = [...DEFAULT_GRADIENT_DARK, '#020617'];

const COLOR_DEFAULTS = {
  backgroundLight: '#f5f6f7',
  backgroundDark: '#0b1117',
  surfaceLight: '#ffffff',
  surfaceDark: '#121a22',
  textLight: '#101828',
  textDark: '#eef2f6',
} as const;

type GradientKey = 'gradientLight' | 'gradientDark';

export function PlatformSettingsPage() {
  const { gateway, snapshot, can } = useAuth();
  const { applyBranding, resetPreference, resolved, setPreference } = useTheme();
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showBootstrapLink, setShowBootstrapLink] = useState(true);
  const [savingBootstrapLink, setSavingBootstrapLink] = useState(false);
  const [branding, setBranding] = useState<PlatformBranding>(DEFAULT_PLATFORM_BRANDING);
  const [theme, setTheme] = useState<ThemeTokens>(DEFAULT_THEME);
  const [saving, setSaving] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [commercial, setCommercial] = useState<PlatformOperationsSettings>(
    DEFAULT_PLATFORM_OPERATIONS_SETTINGS,
  );
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [savingCommercial, setSavingCommercial] = useState(false);
  const isPlatformOwner = Boolean(snapshot?.isPlatformOwner);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const status = await gateway.commands.bootstrapStatus();
      setShowBootstrapLink(status.showBootstrapLink);
      setBranding(status.branding);
      setTheme(sanitizeThemeTokens(status.theme ?? DEFAULT_THEME));
      if (isPlatformOwner) {
        const [operations, planRows] = await Promise.all([
          loadPlatformOperationsSettings(gateway),
          listSubscriptionPlans(gateway),
        ]);
        setCommercial(operations);
        setPlans(planRows);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر تحميل إعدادات المنصة');
    } finally {
      setLoading(false);
    }
  }, [gateway, isPlatformOwner]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveCommercialSettings() {
    setSavingCommercial(true);
    setError(null);
    try {
      const saved = await savePlatformOperationsSettings(gateway, {
        selfRegistrationEnabled: commercial.selfRegistrationEnabled,
        subscriptionsEnabled: commercial.subscriptionsEnabled,
        paymentsEnabled: commercial.paymentsEnabled,
        defaultTrialDays: commercial.defaultTrialDays,
        defaultPlanId: commercial.defaultPlanId,
      });
      setCommercial(saved);
      toast.success('تم حفظ إعدادات التسجيل والاشتراكات والمدفوعات.');
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setSavingCommercial(false);
    }
  }

  const previewMode: 'light' | 'dark' =
    theme.mode === 'light' || theme.mode === 'dark' ? theme.mode : resolved;
  const previewPalette = useMemo(
    () => buildThemePalette(theme, previewMode),
    [previewMode, theme],
  );
  const textContrast = contrastRatio(previewPalette.text, previewPalette.surface);
  const actionContrast = contrastRatio(previewPalette.primaryContrast, previewPalette.primary);

  if (!can('platform.settings.manage') && !snapshot?.isPlatformOwner) {
    return (
      <ErrorAlert message="إعدادات المنصة متاحة لمالك المنصة أو من يملك صلاحية إدارة إعدادات المنصة." />
    );
  }

  if (loading) return <LoadingBlock label="جارٍ تحميل إعدادات المنصة…" />;

  const customFont = !FONT_PRESETS.some((font) => font.family === theme.fontFamily);

  function selectPreset(presetId: string) {
    const preset = PLATFORM_THEME_PRESETS.find((entry) => entry.id === presetId);
    if (!preset) return;
    setTheme({
      ...platformThemeFromPreset(preset),
      logoAttachmentId: theme.logoAttachmentId,
      logoDataUrl: theme.logoDataUrl ?? null,
    });
  }

  function updateGradient(key: GradientKey, index: number, value: string) {
    setTheme((current) => {
      const fallback = key === 'gradientLight' ? GRADIENT_LIGHT_FALLBACK : GRADIENT_DARK_FALLBACK;
      const stops = [...(current[key] ?? fallback)];
      while (stops.length < 4) stops.push(fallback[stops.length] ?? fallback[fallback.length - 1]!);
      stops[index] = value;
      return { ...current, [key]: stops.slice(0, 4) };
    });
  }

  function gradientValue(key: GradientKey, index: number): string {
    const fallback = key === 'gradientLight' ? GRADIENT_LIGHT_FALLBACK : GRADIENT_DARK_FALLBACK;
    return theme[key]?.[index] ?? fallback[index] ?? fallback[fallback.length - 1]!;
  }

  function previewOnApp() {
    const mode = theme.mode === 'light' || theme.mode === 'dark' ? theme.mode : resolved;
    applyBranding(theme, mode, 'platform');
    if (theme.mode === 'system') resetPreference('platform');
    else setPreference(theme.mode, 'platform');
    toast.success('تمت معاينة الثيم على مساحة المنصة. احفظ التغييرات لتثبيته.');
  }

  async function uploadLogo(file: File | undefined) {
    if (!file) return;
    setLogoBusy(true);
    setError(null);
    try {
      if (!file.type.startsWith('image/')) throw new Error('اختر ملف صورة للشعار.');
      if (file.size > 2_000_000) {
        throw new Error('حجم الشعار كبير. اختر صورة أقل من 2 ميجابايت.');
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('تعذّر قراءة الشعار.'));
        reader.readAsDataURL(file);
      });
      if (dataUrl.length > 500_000) {
        throw new Error(
          'الشعار كبير بعد الترميز. استخدم صورة أصغر (يفضّل PNG شفاف أقل من 300KB).',
        );
      }
      const palette = await extractPaletteFromImage(dataUrl);
      setTheme((current) => ({
        ...current,
        logoDataUrl: dataUrl,
        primary: palette.primary,
        accent: palette.accent,
      }));
      toast.success('أُضيف الشعار واستُخرجت الألوان منه. احفظ التغييرات لتطبيقه.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر معالجة الشعار.');
    } finally {
      setLogoBusy(false);
    }
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const savedBranding: PlatformBranding = {
        productName: branding.productName.trim() || DEFAULT_PLATFORM_BRANDING.productName,
        eyebrow: branding.eyebrow.trim(),
        headline: branding.headline.trim(),
        body: branding.body.trim(),
        footer: branding.footer.trim() || DEFAULT_PLATFORM_BRANDING.footer,
      };
      const savedTheme = sanitizeThemeTokens(theme);
      await gateway.commands.setPlatformBranding({
        branding: savedBranding,
        theme: savedTheme,
      });
      setBranding(savedBranding);
      setTheme(savedTheme);
      publishPlatformBranding({ branding: savedBranding, theme: savedTheme });
      applyBranding(
        savedTheme,
        savedTheme.mode === 'system' ? undefined : savedTheme.mode,
        'platform',
      );
      if (savedTheme.mode === 'system') resetPreference('platform');
      else setPreference(savedTheme.mode, 'platform');
      toast.success('تم حفظ هوية المنصة وثيمها.');
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'تعذّر حفظ الإعدادات');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page">
      <PageHeader
        title="إعدادات المنصة"
        subtitle="هوية المنصة وصفحة الدخول وثيمات مستقلة تمامًا عن إعدادات المنشآت."
        actions={
          <div className="row wrap" style={{ gap: 8 }}>
            <Button icon="refresh" disabled={saving} onClick={() => void load()}>
              إعادة التحميل
            </Button>
            <Button variant="primary" icon="check" loading={saving} onClick={() => void save()}>
              حفظ التغييرات
            </Button>
          </div>
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      <div className="detail-grid">
        <div className="col" style={{ gap: 18 }}>
          <Card>
            <CardHeader
              title="التسجيل والاشتراكات والمدفوعات"
              actions={
                <Badge tone={commercial.selfRegistrationEnabled ? 'success' : 'muted'}>
                  {commercial.selfRegistrationEnabled ? 'التسجيل مفتوح' : 'التسجيل مغلق'}
                </Badge>
              }
            />
            <div className="card-body col" style={{ gap: 14 }}>
              {isPlatformOwner ? (
                <>
                  <p className="hint" style={{ margin: 0 }}>
                    إعدادات مستقلة على مستوى المنصة. تعطيل التسجيل يمنع التسجيل الذاتي عبر الواجهة
                    وعبر الـAPI، ولا يمنع الإنشاء اليدوي للمنشآت أو إدارة الاشتراكات.
                  </p>
                  <SwitchField
                    label="تفعيل التسجيل الذاتي للمنشآت"
                    hint="يسمح للزائر بإنشاء منشأة وحساب مسؤول لها. عند الإغلاق تبقى دعوة المسؤول والإنشاء اليدوي متاحين."
                    checked={commercial.selfRegistrationEnabled}
                    onChange={(checked) =>
                      setCommercial((current) => ({ ...current, selfRegistrationEnabled: checked }))
                    }
                    disabled={savingCommercial}
                  />
                  <SwitchField
                    label="تفعيل الاشتراكات التجارية"
                    hint="يُظهر الباقات والاشتراكات ويربط المنشآت الجديدة بالباقة الافتراضية إن وُجدت. لا يغيّر حالة المنشأة."
                    checked={commercial.subscriptionsEnabled}
                    onChange={(checked) =>
                      setCommercial((current) => ({ ...current, subscriptionsEnabled: checked }))
                    }
                    disabled={savingCommercial}
                  />
                  <SwitchField
                    label="تفعيل تحصيل المدفوعات"
                    hint="يسمح بتسجيل حالات الدفع الإدارية. لا توجد بوابة دفع في هذه المرحلة، وتسجيل دفعة لا يفعّل المنشأة ولا يغيّر الاشتراك تلقائيًا."
                    checked={commercial.paymentsEnabled}
                    onChange={(checked) =>
                      setCommercial((current) => ({ ...current, paymentsEnabled: checked }))
                    }
                    disabled={savingCommercial}
                  />
                  <div className="form-grid">
                    <TextInput
                      label="مدة التجربة الافتراضية (أيام)"
                      type="number"
                      min={0}
                      max={365}
                      value={String(commercial.defaultTrialDays)}
                      onChange={(event) =>
                        setCommercial((current) => ({
                          ...current,
                          defaultTrialDays: Math.max(
                            0,
                            Math.min(365, Number(event.target.value) || 0),
                          ),
                        }))
                      }
                    />
                    <SelectInput
                      label="الباقة الافتراضية للتسجيل الذاتي"
                      value={commercial.defaultPlanId ?? ''}
                      onChange={(event) =>
                        setCommercial((current) => ({
                          ...current,
                          defaultPlanId: event.target.value || null,
                        }))
                      }
                    >
                      <option value="">بلا باقة تلقائية</option>
                      {plans
                        .filter((plan) => plan.isActive)
                        .map((plan) => (
                          <option key={plan.id} value={plan.id}>
                            {plan.name}
                          </option>
                        ))}
                    </SelectInput>
                  </div>
                  <div className="row wrap" style={{ justifyContent: 'space-between', gap: 10 }}>
                    <Link to="/platform/billing" className="small">
                      إدارة الباقات والاشتراكات والمدفوعات
                    </Link>
                    <Button
                      variant="primary"
                      icon="check"
                      loading={savingCommercial}
                      onClick={() => void saveCommercialSettings()}
                    >
                      حفظ الإعدادات التجارية
                    </Button>
                  </div>
                </>
              ) : (
                <p className="small muted" style={{ margin: 0 }}>
                  هذه الإعدادات متاحة لمالك المنصة فقط، حتى لو مُنحت صلاحية إدارة إعدادات المنصة.
                </p>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="هوية المنصة وصفحة الدخول" />
            <div className="card-body form-grid">
              <p className="hint full" style={{ margin: 0 }}>
                نصوص وسمة تظهر للزائر قبل تسجيل الدخول، وتُستخدم أيضًا في مساحة المنصة.
                لا تكتب معلومات حساسة هنا فهي عامة.
              </p>
              <div className="full">
                <SwitchField
                  label="إظهار رابط «تهيئة المنصة» في صفحة تسجيل الدخول"
                  hint="بعد اكتمال التهيئة لا حاجة للرابط. إخفاؤه يمنع ظهوره للمستخدمين فقط، ويمكن إعادة إظهاره من هنا في أي وقت."
                  checked={showBootstrapLink}
                  disabled={savingBootstrapLink}
                  onChange={async (visible) => {
                    setSavingBootstrapLink(true);
                    try {
                      await gateway.commands.setBootstrapLinkVisibility({ visible });
                      setShowBootstrapLink(visible);
                      toast.success(
                        visible
                          ? 'أصبح رابط التهيئة ظاهرًا في صفحة الدخول.'
                          : 'تم إخفاء رابط التهيئة.',
                      );
                    } catch (cause) {
                      toast.error(
                        cause instanceof Error ? cause.message : 'تعذّر حفظ الإعداد',
                      );
                    } finally {
                      setSavingBootstrapLink(false);
                    }
                  }}
                />
              </div>
              <TextInput
                label="اسم المنتج"
                value={branding.productName}
                maxLength={80}
                onChange={(event) =>
                  setBranding((current) => ({ ...current, productName: event.target.value }))
                }
              />
              <TextInput
                label="السطر التعريفي القصير"
                value={branding.eyebrow}
                maxLength={160}
                onChange={(event) =>
                  setBranding((current) => ({ ...current, eyebrow: event.target.value }))
                }
              />
              <div className="full">
                <TextInput
                  label="العنوان الرئيسي"
                  value={branding.headline}
                  maxLength={200}
                  onChange={(event) =>
                    setBranding((current) => ({ ...current, headline: event.target.value }))
                  }
                />
              </div>
              <div className="full">
                <TextArea
                  label="النص التعريفي"
                  value={branding.body}
                  maxLength={500}
                  onChange={(event) =>
                    setBranding((current) => ({ ...current, body: event.target.value }))
                  }
                />
              </div>
              <div className="full">
                <TextInput
                  label="ملاحظة أسفل نموذج الدخول"
                  value={branding.footer}
                  maxLength={240}
                  onChange={(event) =>
                    setBranding((current) => ({ ...current, footer: event.target.value }))
                  }
                />
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title="ثيمات المنصة الجاهزة" />
            <div className="card-body col" style={{ gap: 16 }}>
              <p className="hint" style={{ margin: 0 }}>
                عشرون هوية مصمّمة لإدارة المنصة: خمس نهارية، وخمس ليلية، وخمس بتدرّج
                نهاري، وخمس بتدرّج ليلي. كل ثيم يغيّر الخلفية والأسطح والحدود والشريط
                الجانبي والخط والحواف — وليس اللون الأساسي فقط.
              </p>
              {PLATFORM_THEME_GROUPS.map((group) => (
                <div key={group.id} className="col" style={{ gap: 8 }}>
                  <div className="row wrap tiny muted" style={{ gap: 6, fontWeight: 700 }}>
                    <Icon name={group.icon} size={13} />
                    {group.label}
                    <span style={{ fontWeight: 400 }}>— {group.hint}</span>
                  </div>
                  <div className="theme-grid">
                    {group.items.map((preset) => {
                      const palette = buildThemePalette(
                        platformThemeFromPreset(preset),
                        preset.mode === 'dark' ? 'dark' : 'light',
                      );
                      const active = themeMatchesPlatformPreset(theme, preset);
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          className={`theme-card ${active ? 'active' : ''}`}
                          onClick={() => selectPreset(preset.id)}
                          aria-pressed={active}
                          title={preset.hint}
                        >
                          <span
                            className="theme-preview"
                            style={{
                              backgroundColor: palette.bg,
                              backgroundImage:
                                palette.bgImage === 'none' ? undefined : palette.bgImage,
                              borderColor: palette.border,
                            }}
                          >
                            <span
                              className="theme-preview-side"
                              style={{
                                backgroundColor: palette.sidebarBg,
                                backgroundImage:
                                  palette.sidebarImage === 'none'
                                    ? undefined
                                    : palette.sidebarImage,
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
                                style={{
                                  background: palette.surface,
                                  borderColor: palette.border,
                                }}
                              >
                                <i style={{ background: palette.text }} />
                                <i style={{ background: palette.muted }} />
                                <em style={{ background: palette.primary }} />
                              </span>
                            </span>
                          </span>
                          <span className="theme-card-name">
                            <span className="small strong">{preset.name}</span>
                            <span className="tiny muted">{preset.hint}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader title="محرر الثيم الكامل" />
            <div className="card-body form-grid">
              <div className="full row wrap" style={{ gap: 10, alignItems: 'center' }}>
                {theme.logoDataUrl ? (
                  <img
                    src={theme.logoDataUrl}
                    alt="شعار المنصة"
                    style={{
                      height: 52,
                      maxWidth: 170,
                      objectFit: 'contain',
                      background: 'var(--surface-2)',
                      padding: 4,
                      borderRadius: 8,
                    }}
                  />
                ) : (
                  <>
                    <BrandIcon size={52} />
                    <span className="tiny muted">تُستخدم أيقونة المنصة الافتراضية</span>
                  </>
                )}
                <label className="btn btn-sm btn-outline" style={{ cursor: 'pointer' }}>
                  <Icon name="upload" size={14} />{' '}
                  {logoBusy ? 'جارٍ المعالجة…' : 'رفع شعار واستخراج الألوان'}
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    disabled={logoBusy}
                    onChange={(event) => {
                      void uploadLogo(event.target.files?.[0]);
                      event.target.value = '';
                    }}
                  />
                </label>
                {theme.logoDataUrl ? (
                  <Button
                    size="sm"
                    variant="danger"
                    icon="trash"
                    disabled={logoBusy}
                    onClick={() =>
                      setTheme((current) => ({ ...current, logoDataUrl: null }))
                    }
                  >
                    حذف شعار المنصة
                  </Button>
                ) : null}
              </div>

              <TextInput
                label="اللون الأساسي"
                type="color"
                value={theme.primary}
                onChange={(event) =>
                  setTheme((current) => ({ ...current, primary: event.target.value }))
                }
              />
              <TextInput
                label="لون التمييز"
                type="color"
                value={theme.accent}
                onChange={(event) =>
                  setTheme((current) => ({ ...current, accent: event.target.value }))
                }
              />
              <SelectInput
                label="انحناء الحواف"
                value={theme.radius}
                onChange={(event) =>
                  setTheme((current) => ({
                    ...current,
                    radius: event.target.value as ThemeTokens['radius'],
                  }))
                }
              >
                <option value="sm">حاد</option>
                <option value="md">متوسط</option>
                <option value="lg">دائري</option>
              </SelectInput>
              <SelectInput
                label="الوضع الافتراضي"
                value={theme.mode}
                hint="تفضيل المستخدم على جهازه يتجاوز هذا الافتراضي."
                onChange={(event) =>
                  setTheme((current) => ({
                    ...current,
                    mode: event.target.value as ThemeTokens['mode'],
                  }))
                }
              >
                <option value="system">حسب النظام</option>
                <option value="light">فاتح</option>
                <option value="dark">داكن</option>
              </SelectInput>
              <SelectInput
                label="نمط الخلفية"
                value={theme.bgStyle ?? 'plain'}
                hint="اختر «تدرّج متعدد الألوان» للتحكم في ثلاث أو أربع درجات لونية."
                onChange={(event) => {
                  const bgStyle = event.target.value as NonNullable<ThemeTokens['bgStyle']>;
                  setTheme((current) => ({
                    ...current,
                    bgStyle,
                    gradientLight:
                      bgStyle === 'spectrum'
                        ? current.gradientLight ?? [...DEFAULT_GRADIENT_LIGHT]
                        : current.gradientLight,
                    gradientDark:
                      bgStyle === 'spectrum'
                        ? current.gradientDark ?? [...DEFAULT_GRADIENT_DARK]
                        : current.gradientDark,
                  }));
                }}
              >
                <option value="plain">سادة</option>
                <option value="gradient">تدرّج خفيف بلون الثيم</option>
                <option value="mesh">شبكة إضاءة</option>
                <option value="spectrum">تدرّج متعدد الألوان</option>
              </SelectInput>
              <SelectInput
                label="نغمة الشريط الجانبي"
                value={theme.sidebarTone ?? 'surface'}
                onChange={(event) =>
                  setTheme((current) => ({
                    ...current,
                    sidebarTone: event.target.value as NonNullable<ThemeTokens['sidebarTone']>,
                  }))
                }
              >
                <option value="surface">لون السطح</option>
                <option value="tinted">مصبوغ باللون الأساسي</option>
                <option value="primary">داكن باللون الأساسي</option>
              </SelectInput>
              <SelectInput
                label="عمق الأسطح"
                value={theme.surfaceStyle ?? 'soft'}
                onChange={(event) =>
                  setTheme((current) => ({
                    ...current,
                    surfaceStyle: event.target.value as NonNullable<
                      ThemeTokens['surfaceStyle']
                    >,
                  }))
                }
              >
                <option value="soft">ناعم بظلال</option>
                <option value="flat">مسطّح بلا ظلال</option>
                <option value="outlined">محدد بإطار واضح</option>
                <option value="glass">زجاجي شفاف</option>
              </SelectInput>
              <SelectInput
                label="الخط"
                value={customFont ? 'custom' : theme.fontFamily}
                hint="يُطبَّق على كامل مساحة المنصة وصفحة الدخول."
                onChange={(event) => {
                  const value = event.target.value;
                  setTheme((current) => ({
                    ...current,
                    fontFamily:
                      value === 'custom'
                        ? current.fontFamily &&
                          FONT_PRESETS.every((font) => font.family !== current.fontFamily)
                          ? current.fontFamily
                          : "'Segoe UI', Tahoma, sans-serif"
                        : value,
                  }));
                }}
              >
                {FONT_PRESETS.map((font: FontPreset) => (
                  <option key={font.id} value={font.family}>
                    {font.name}
                  </option>
                ))}
                <option value="custom">خط مخصص…</option>
              </SelectInput>
              {customFont ? (
                <TextInput
                  label="عائلة الخط المخصصة"
                  value={theme.fontFamily}
                  onChange={(event) =>
                    setTheme((current) => ({ ...current, fontFamily: event.target.value }))
                  }
                  placeholder="'My Font', Tahoma, sans-serif"
                  dir="ltr"
                />
              ) : null}

              {theme.bgStyle === 'spectrum' ? (
                <div className="full">
                  <div className="strong small" style={{ marginBottom: 6 }}>
                    ألوان التدرّج (من الأول إلى الأخير)
                  </div>
                  <div className="form-grid">
                    {[0, 1, 2, 3].map((index) => (
                      <TextInput
                        key={`light-${index}`}
                        label={`نهاري ${index + 1}`}
                        type="color"
                        value={gradientValue('gradientLight', index)}
                        onChange={(event) =>
                          updateGradient('gradientLight', index, event.target.value)
                        }
                      />
                    ))}
                    {[0, 1, 2, 3].map((index) => (
                      <TextInput
                        key={`dark-${index}`}
                        label={`ليلي ${index + 1}`}
                        type="color"
                        value={gradientValue('gradientDark', index)}
                        onChange={(event) =>
                          updateGradient('gradientDark', index, event.target.value)
                        }
                      />
                    ))}
                  </div>
                  <span className="tiny muted">
                    التدرّج يُطبَّق على خلفية التطبيق والشريط الجانبي. الألوان الفاتحة
                    للوضع النهاري والداكنة لليلي، ويُصحَّح أي لون لا يناسب الوضع تلقائيًا.
                  </span>
                </div>
              ) : null}

              <div className="full">
                <div className="strong small" style={{ marginBottom: 6 }}>
                  ألوان متقدمة (اختياري)
                </div>
                <div className="form-grid">
                  {(
                    [
                      ['backgroundLight', 'خلفية فاتح'],
                      ['backgroundDark', 'خلفية داكن'],
                      ['surfaceLight', 'سطح فاتح'],
                      ['surfaceDark', 'سطح داكن'],
                      ['textLight', 'نص فاتح'],
                      ['textDark', 'نص داكن'],
                    ] as const
                  ).map(([key, label]) => (
                    <TextInput
                      key={key}
                      label={label}
                      type="color"
                      value={theme[key] ?? COLOR_DEFAULTS[key]}
                      onChange={(event) =>
                        setTheme((current) => ({ ...current, [key]: event.target.value }))
                      }
                    />
                  ))}
                </div>
                <div className="row" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="undo"
                    onClick={() =>
                      setTheme((current) => ({
                        ...current,
                        backgroundLight: undefined,
                        backgroundDark: undefined,
                        surfaceLight: undefined,
                        surfaceDark: undefined,
                        textLight: undefined,
                        textDark: undefined,
                      }))
                    }
                  >
                    مسح الألوان المخصصة
                  </Button>
                </div>
              </div>

              <div className="full row wrap" style={{ justifyContent: 'space-between', gap: 8 }}>
                <span className="tiny muted">
                  <Icon name="info" size={12} /> كل القيم تُحفظ داخل هوية المنصة، ولا
                  تغيّر أي إعداد لأي منشأة.
                </span>
                <div className="row wrap" style={{ gap: 6 }}>
                  <Button size="sm" variant="outline" icon="eye" onClick={previewOnApp}>
                    معاينة على الواجهة
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="undo"
                    onClick={() =>
                      setTheme((current) => ({
                        ...DEFAULT_THEME,
                        logoAttachmentId: current.logoAttachmentId,
                        logoDataUrl: current.logoDataUrl ?? null,
                      }))
                    }
                  >
                    استعادة الافتراضي
                  </Button>
                  <Button variant="primary" icon="check" loading={saving} onClick={() => void save()}>
                    حفظ التغييرات
                  </Button>
                </div>
              </div>
            </div>
          </Card>
        </div>

        <div className="col" style={{ gap: 18 }}>
          <Card>
            <CardHeader title="معاينة حية" />
            <div className="card-body col" style={{ gap: 12 }}>
              <div
                className="platform-preview"
                style={{
                  backgroundColor: previewPalette.bg,
                  backgroundImage:
                    previewPalette.bgImage === 'none' ? undefined : previewPalette.bgImage,
                  borderColor: previewPalette.border,
                  fontFamily: theme.fontFamily,
                }}
              >
                <div
                  className="platform-preview-side"
                  style={{
                    backgroundColor: previewPalette.sidebarBg,
                    backgroundImage:
                      previewPalette.sidebarImage === 'none'
                        ? undefined
                        : previewPalette.sidebarImage,
                    borderColor: previewPalette.sidebarBorder,
                  }}
                >
                  <div className="platform-preview-brand">
                    <span
                      className="platform-preview-logo"
                      style={{
                        background: previewPalette.primary,
                        color: previewPalette.primaryContrast,
                      }}
                    >
                      {theme.logoDataUrl ? (
                        <img src={theme.logoDataUrl} alt="" />
                      ) : (
                        <BrandIcon size={24} />
                      )}
                    </span>
                    <span className="col" style={{ gap: 0 }}>
                      <strong style={{ color: previewPalette.sidebarText }}>
                        {branding.productName || 'إدارة المنصة'}
                      </strong>
                      <small style={{ color: previewPalette.sidebarMuted }}>
                        مساحة مستقلة
                      </small>
                    </span>
                  </div>
                  <span
                    className="platform-preview-nav active"
                    style={{
                      background: previewPalette.sidebarActiveBg,
                      color: previewPalette.sidebarActiveText,
                    }}
                  >
                    نظرة عامة
                  </span>
                  <span
                    className="platform-preview-nav"
                    style={{ color: previewPalette.sidebarLink }}
                  >
                    المنشآت
                  </span>
                  <span
                    className="platform-preview-nav"
                    style={{ color: previewPalette.sidebarLink }}
                  >
                    إعدادات المنصة
                  </span>
                </div>
                <div className="platform-preview-main">
                  <div
                    className="platform-preview-top"
                    style={{
                      background: previewPalette.topbarBg,
                      borderColor: previewPalette.border,
                      color: previewPalette.text,
                    }}
                  >
                    <span>إعدادات المنصة</span>
                    <span
                      className="platform-preview-dot"
                      style={{ background: previewPalette.accent }}
                    />
                  </div>
                  <div className="platform-preview-body">
                    <div
                      className="platform-preview-card"
                      style={{
                        background: previewPalette.surface,
                        borderColor: previewPalette.border,
                      }}
                    >
                      <strong style={{ color: previewPalette.text }}>هوية المنصة</strong>
                      <span style={{ color: previewPalette.muted }}>
                        تحكم كامل في الألوان والأسطح والتدرجات
                      </span>
                      <div className="row wrap" style={{ gap: 6, marginTop: 3 }}>
                        <span
                          className="platform-preview-button"
                          style={{
                            background: previewPalette.primary,
                            color: previewPalette.primaryContrast,
                          }}
                        >
                          حفظ
                        </span>
                        <span
                          className="platform-preview-button ghost"
                          style={{
                            color: previewPalette.primaryStrong,
                            borderColor: previewPalette.border,
                          }}
                        >
                          معاينة
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="row wrap" style={{ gap: 6 }}>
                <Badge tone={textContrast >= 7 ? 'success' : 'warning'}>
                  تباين النص {textContrast.toFixed(1)}:1
                </Badge>
                <Badge tone={actionContrast >= 4.5 ? 'success' : 'warning'}>
                  تباين الأزرار {actionContrast.toFixed(1)}:1
                </Badge>
                <Badge tone="muted">
                  {theme.bgStyle === 'spectrum'
                    ? 'تدرّج متعدد الألوان'
                    : theme.bgStyle === 'mesh'
                      ? 'شبكة إضاءة'
                      : theme.bgStyle === 'gradient'
                        ? 'تدرّج خفيف'
                        : 'خلفية سادة'}
                </Badge>
              </div>
              <p className="hint" style={{ margin: 0 }}>
                المعاينة تتحدّث فور أي تغيير. زر «معاينة على الواجهة» يطبّق الثيم
                مؤقتًا على مساحة المنصة، و«حفظ التغييرات» يثبّته لصفحة الدخول ولكل
                صفحات المنصة.
              </p>
            </div>
          </Card>

          <Card>
            <CardHeader title="حرية التحكم" />
            <div className="card-body col small" style={{ gap: 9 }}>
              <div className="row" style={{ gap: 8 }}>
                <Icon name="theme" size={15} />
                <span>20 ثيمًا جاهزًا + محرر كامل لكل قيمة بصرية.</span>
              </div>
              <div className="row" style={{ gap: 8 }}>
                <Icon name="layers" size={15} />
                <span>تحكم في الأسطح والحدود والظلال ونغمة الشريط الجانبي.</span>
              </div>
              <div className="row" style={{ gap: 8 }}>
                <Icon name="sparkles" size={15} />
                <span>تدرجات من 3 أو 4 ألوان للوضعين النهاري والليلي.</span>
              </div>
              <div className="row" style={{ gap: 8 }}>
                <Icon name="shield" size={15} />
                <span>استقلال تام: لا تتأثر ثيمات المنشآت أو العضويات بأي تغيير هنا.</span>
              </div>
            </div>
          </Card>

          <div className="hint">
            <Icon name="shield" size={13} /> إعدادات المنصة لا تغيّر إعدادات أي منشأة.
            إعدادات كل منشأة تُدار من «إعدادات المنشأة» داخل مساحتها.
          </div>
        </div>
      </div>
    </div>
  );
}
