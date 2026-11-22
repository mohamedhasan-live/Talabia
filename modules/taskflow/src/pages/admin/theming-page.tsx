import { useCallback, useEffect, useState } from 'react';
import { useAuth, useActor } from '@/app/auth';
import { useOrgLookups } from '@/app/lookups';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  ErrorAlert,
  LoadingBlock,
  PageHeader,
  SelectInput,
  Switch,
  TextInput,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import {
  deleteScopedSetting,
  listModules,
  loadAllSettings,
  resolveCompanySettings,
  saveSetting,
  setDeviceSetting,
  toggleModule,
} from '@/services/settings-service';
import { buildScopedSettingKey, DEFAULT_THEME, SETTING_KEYS } from '@/domain/settings';
import { useTheme } from '@/app/theme';
import {
  buildThemePalette,
  DEFAULT_GRADIENT_DARK,
  DEFAULT_GRADIENT_LIGHT,
  extractPaletteFromImage,
  FONT_PRESETS,
  THEME_PRESETS,
  type FontPreset,
  type ThemePreset,
} from '@/app/theme-presets';
import { useToast } from '@/app/toast';
import type { CompanyModule, ModuleKey, ThemeTokens } from '@/domain/types';

const MODULES: Array<{ key: ModuleKey; label: string; description: string; available: boolean }> = [
  { key: 'core_tasks', label: 'المهام الأساسية', description: 'لوحة المهام والإسناد والاعتماد.', available: true },
  { key: 'attachments', label: 'المرفقات', description: 'رفع إثباتات ومستندات مع سياسة احتفاظ.', available: true },
  { key: 'reports', label: 'التقارير', description: 'لوحات وتقارير حسب النطاق.', available: true },
  { key: 'advanced_reports', label: 'تقارير متقدمة', description: 'غير منفّذ في هذه النسخة.', available: false },
  { key: 'chat', label: 'الدردشة', description: 'غير منفّذ في هذه النسخة.', available: false },
  { key: 'integrations', label: 'التكاملات', description: 'غير منفّذ في هذه النسخة.', available: false },
];

function tokensFromPreset(preset: ThemePreset): ThemeTokens {
  const dark = preset.mode === 'dark';
  return {
    ...DEFAULT_THEME,
    primary: preset.primary,
    accent: preset.accent,
    radius: preset.radius,
    mode: preset.mode,
    fontFamily: preset.fontFamily ?? DEFAULT_THEME.fontFamily,
    sidebarTone: preset.sidebarTone,
    surfaceStyle: preset.surfaceStyle,
    bgStyle: preset.bgStyle,
    gradientLight: dark ? undefined : preset.gradientLight,
    gradientDark: dark ? preset.gradientDark : undefined,
    backgroundLight: dark ? undefined : preset.backgroundLight,
    surfaceLight: dark ? undefined : preset.surfaceLight,
    textLight: dark ? undefined : preset.textLight,
    backgroundDark: dark ? preset.backgroundDark : undefined,
    surfaceDark: dark ? preset.surfaceDark : undefined,
    textDark: dark ? preset.textDark : undefined,
  };
}

export function ThemingPage() {
  const { gateway, can, settings, refresh } = useAuth();
  const actor = useActor();
  const lookups = useOrgLookups();
  const { applyBranding, resolved, setPreference } = useTheme();
  const toast = useToast();
  const [tokens, setTokens] = useState<ThemeTokens>(settings?.theme ?? DEFAULT_THEME);
  const [scopeType, setScopeType] = useState<'user' | 'company' | 'brand' | 'branch'>('user');
  const [scopeId, setScopeId] = useState('');
  const [hasUserCustomTheme, setHasUserCustomTheme] = useState(false);
  const [modules, setModules] = useState<CompanyModule[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const records = await loadAllSettings(gateway);
      const userKey = buildScopedSettingKey(SETTING_KEYS.theme, 'user', actor.userId);
      const userRecord = records.find(
        (r) =>
          (r.scopeType === 'company' && r.scopeId === actor.companyId && r.key === userKey) ||
          (r.scopeType === 'user' && r.scopeId === actor.userId && r.key === SETTING_KEYS.theme),
      );
      setHasUserCustomTheme(Boolean(userRecord));
      const resolved = resolveCompanySettings(records, actor.companyId, { userId: actor.userId });
      setTokens(resolved.theme);
      setModules(await listModules(gateway, actor.companyId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر تحميل الإعدادات');
    } finally {
      setLoading(false);
    }
  }, [actor, gateway]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!actor) return;
    if (scopeType === 'user') setScopeId(actor.userId);
    else if (scopeType === 'company') setScopeId(actor.companyId);
    else if (scopeType === 'brand') setScopeId(lookups.brands[0]?.id ?? '');
    else setScopeId(lookups.branches[0]?.id ?? '');
  }, [actor, lookups.brands, lookups.branches, scopeType]);

  useEffect(() => {
    let active = true;
    if (!actor || !scopeId) return;
    void (async () => {
      try {
        const records = await loadAllSettings(gateway);
        if (scopeType === 'user') {
          const userKey = buildScopedSettingKey(SETTING_KEYS.theme, 'user', actor.userId);
          const userRecord = records.find(
            (r) =>
              (r.scopeType === 'company' && r.scopeId === actor.companyId && r.key === userKey) ||
              (r.scopeType === 'user' && r.scopeId === actor.userId && r.key === SETTING_KEYS.theme),
          );
          setHasUserCustomTheme(Boolean(userRecord));
          if (active && userRecord) {
            setTokens({ ...DEFAULT_THEME, ...(userRecord.value as ThemeTokens) });
          } else if (active) {
            const compResolved = resolveCompanySettings(records, actor.companyId);
            setTokens(compResolved.theme);
          }
          return;
        }
        if (scopeType === 'company') {
          if (active) setTokens(resolveCompanySettings(records, actor.companyId).theme);
          return;
        }
        const scopedKey = buildScopedSettingKey(SETTING_KEYS.theme, scopeType, scopeId);
        const record = records.find(
          (entry) =>
            (entry.scopeType === scopeType && entry.scopeId === scopeId && entry.key === SETTING_KEYS.theme) ||
            (entry.scopeType === 'company' && entry.scopeId === actor.companyId && entry.key === scopedKey),
        );
        if (active && record) setTokens({ ...DEFAULT_THEME, ...(record.value as ThemeTokens) });
        else if (active) setTokens({ ...DEFAULT_THEME });
      } catch {
        // تبقى القيم الحالية
      }
    })();
    return () => {
      active = false;
    };
  }, [actor, gateway, scopeId, scopeType]);

  function applyPreset(presetId: string) {
    const preset = THEME_PRESETS.find((entry) => entry.id === presetId);
    if (!preset) return;
    const next: ThemeTokens = {
      ...tokens,
      ...tokensFromPreset(preset),
      logoAttachmentId: tokens.logoAttachmentId,
      logoDataUrl: tokens.logoDataUrl,
    };
    const mode: 'light' | 'dark' = preset.mode === 'dark' ? 'dark' : 'light';
    setTokens(next);
    setPreference(mode);
    applyBranding(next, mode);
  }

  async function uploadLogo(file: File | undefined) {
    if (!file) return;
    setLogoBusy(true);
    setError(null);
    try {
      if (!file.type.startsWith('image/')) throw new Error('اختر ملف صورة للشعار.');
      if (file.size > 2_000_000) throw new Error('حجم الشعار كبير. اختر صورة أقل من 2 ميجابايت.');
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('تعذّر قراءة الشعار.'));
        reader.readAsDataURL(file);
      });
      if (dataUrl.length > 500_000) {
        throw new Error('الشعار كبير بعد الترميز. استخدم صورة أصغر (يفضّل PNG شفاف أقل من 300KB).');
      }
      const palette = await extractPaletteFromImage(dataUrl);
      setTokens((current) => ({
        ...current,
        logoDataUrl: dataUrl,
        primary: palette.primary,
        accent: palette.accent,
      }));
      toast.success('أُضيف الشعار واستُخرجت الألوان منه. احفظ المظهر لتطبيقه.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر معالجة الشعار.');
    } finally {
      setLogoBusy(false);
    }
  }

  const customFont = !FONT_PRESETS.some((font) => font.family === tokens.fontFamily);
  const previewPalette = buildThemePalette(
    tokens,
    tokens.mode === 'light' || tokens.mode === 'dark' ? tokens.mode : resolved,
  );

  function updateGradient(
    key: 'gradientLight' | 'gradientDark',
    index: number,
    value: string,
  ) {
    setTokens((current) => {
      const fallback = key === 'gradientLight' ? DEFAULT_GRADIENT_LIGHT : DEFAULT_GRADIENT_DARK;
      const stops = [...(current[key] ?? fallback)];
      stops[index] = value;
      return { ...current, [key]: stops };
    });
  }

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
      label: 'تدرّجات نهارية',
      icon: 'sun',
      items: THEME_PRESETS.filter(
        (entry) => entry.mode === 'light' && entry.family === 'gradient',
      ),
    },
    {
      label: 'تدرّجات ليلية',
      icon: 'moon',
      items: THEME_PRESETS.filter(
        (entry) => entry.mode === 'dark' && entry.family === 'gradient',
      ),
    },
    {
      label: 'ثيمات نهارية',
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
      label: 'ثيمات ليلية',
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

  const canManageCompany = can('company.settings.manage');
  if (loading) return <LoadingBlock />;

  return (
    <div className="page">
      <PageHeader
        title="المظهر والهوية"
        subtitle={
          canManageCompany
            ? 'ألوان ونمط المنشأة أو العلامة أو مظهرك الشخصي. الأولوية: المنصة ← المنشأة ← العلامة ← الفرع ← المستخدم.'
            : 'تخصيص مظهرك الشخصي. الثيم الذي تختاره هنا يُطبّق على حسابك وجهازك أنت فقط.'
        }
        actions={
          <Button icon="refresh" onClick={() => void load()}>
            إعادة التحميل
          </Button>
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      <div className="detail-grid">
        <div className="col" style={{ gap: 18 }}>
          <Card>
            <CardHeader title="نطاق التطبيق" />
            <div className="card-body form-grid">
              <SelectInput
                label="يُطبَّق على"
                value={scopeType}
                disabled={!canManageCompany}
                onChange={(event) =>
                  setScopeType(event.target.value as 'user' | 'company' | 'brand' | 'branch')
                }
              >
                <option value="user">حسابي فقط (مظهري الشخصي - لا يؤثر على أي مستخدم آخر) ⭐</option>
                {canManageCompany ? (
                  <>
                    <option value="company">المنشأة كاملة (لجميع موظفي المنشأة)</option>
                    <option value="brand">علامة تجارية</option>
                    <option value="branch">فرع</option>
                  </>
                ) : null}
              </SelectInput>
              {scopeType === 'user' ? (
                <div className="col full" style={{ gap: 6 }}>
                  <div className="small strong" style={{ color: 'var(--primary)' }}>
                    ✨ وضع التخصيص الشخصي مفعّل
                  </div>
                  <div className="tiny muted">
                    أي ثيم تختاره وتحفظه هنا سيُطبّق على حسابك أنت فقط ولن يتأثر به أي مستخدم آخر في المنشأة.
                  </div>
                  {hasUserCustomTheme ? (
                    <div className="row wrap" style={{ marginTop: 4, gap: 8 }}>
                      <Badge tone="success">لديك مظهر شخصي مخصص حالياً</Badge>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon="undo"
                        loading={busy}
                        onClick={async () => {
                          if (!actor) return;
                          if (!window.confirm('هل تريد إلغاء مظهرك الشخصي واستعادة مظهر المنشأة الموحد؟')) return;
                          setBusy(true);
                          try {
                            setDeviceSetting('userThemeTokens', null);
                            setDeviceSetting('userPresetId', null);
                            await deleteScopedSetting(gateway, actor, 'user', actor.userId, SETTING_KEYS.theme);
                            setHasUserCustomTheme(false);
                            await load();
                            await refresh();
                            toast.success('تمت العودة لمظهر المنشأة الموحد بنجاح.');
                          } catch (err) {
                            toast.error(err instanceof Error ? err.message : 'تعذّر إلغاء التخصيص');
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        استعادة مظهر المنشأة الموحد (إلغاء التخصيص الشخصي)
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}
              {scopeType === 'brand' ? (
                <SelectInput
                  label="العلامة"
                  value={scopeId}
                  onChange={(event) => setScopeId(event.target.value)}
                >
                  {lookups.brands.length === 0 ? <option value="">لا علامات</option> : null}
                  {lookups.brands.map((brand) => (
                    <option key={brand.id} value={brand.id}>
                      {brand.name}
                    </option>
                  ))}
                </SelectInput>
              ) : null}
              {scopeType === 'branch' ? (
                <SelectInput
                  label="الفرع"
                  value={scopeId}
                  onChange={(event) => setScopeId(event.target.value)}
                >
                  {lookups.branches.length === 0 ? <option value="">لا فروع</option> : null}
                  {lookups.branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </SelectInput>
              ) : null}
            </div>
          </Card>

          <Card>
            <CardHeader title="ثيمات جاهزة" />
            <div className="card-body col" style={{ gap: 10 }}>
              <p className="hint" style={{ margin: 0 }}>
                اختر هوية كاملة — عشرة ثيمات نهارية وعشرة ليلية، منها ستة تدرّجات متعددة
                الألوان — تتغيّر معها الخلفية والأسطح والحدود والشريط الجانبي والخط والحواف.
                تُعاين فورًا على جهازك، ثم احفظها لتثبيتها.
              </p>
              {presetGroups.map((group) => (
                <div key={group.label} className="col" style={{ gap: 8 }}>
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
                      const active =
                        tokens.primary.toLowerCase() === preset.primary.toLowerCase() &&
                        tokens.accent.toLowerCase() === preset.accent.toLowerCase() &&
                        tokens.mode === preset.mode;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          className={`theme-card ${active ? 'active' : ''}`}
                          onClick={() => applyPreset(preset.id)}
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
            <CardHeader title="الألوان والنمط" />
            <div className="card-body form-grid">
              <div className="full row wrap" style={{ gap: 10, alignItems: 'center' }}>
                {tokens.logoDataUrl ? (
                  <img
                    src={tokens.logoDataUrl}
                    alt="شعار الجهة"
                    style={{
                      height: 48,
                      maxWidth: 160,
                      objectFit: 'contain',
                      background: 'var(--surface-2)',
                      padding: 4,
                      borderRadius: 8,
                    }}
                  />
                ) : (
                  <span className="tiny muted">لا شعار بعد</span>
                )}
                <label className="btn btn-sm btn-outline" style={{ cursor: 'pointer' }}>
                  <Icon name="upload" size={14} /> {logoBusy ? 'جارٍ المعالجة…' : 'رفع شعار واستخراج الألوان'}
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
                {tokens.logoDataUrl ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="trash"
                    onClick={() => setTokens((current) => ({ ...current, logoDataUrl: null }))}
                  >
                    إزالة الشعار
                  </Button>
                ) : null}
              </div>

              <TextInput
                label="اللون الأساسي"
                type="color"
                value={tokens.primary}
                onChange={(event) => setTokens((current) => ({ ...current, primary: event.target.value }))}
              />
              <TextInput
                label="لون التمييز"
                type="color"
                value={tokens.accent}
                onChange={(event) => setTokens((current) => ({ ...current, accent: event.target.value }))}
              />
              <SelectInput
                label="انحناء الحواف"
                value={tokens.radius}
                onChange={(event) =>
                  setTokens((current) => ({ ...current, radius: event.target.value as ThemeTokens['radius'] }))
                }
              >
                <option value="sm">حاد</option>
                <option value="md">متوسط</option>
                <option value="lg">دائري</option>
              </SelectInput>
              <SelectInput
                label="نمط الخلفية"
                value={tokens.bgStyle ?? 'plain'}
                onChange={(event) => {
                  const bgStyle = event.target.value as NonNullable<ThemeTokens['bgStyle']>;
                  setTokens((current) => ({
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
                hint="اختر «تدرّج متعدد الألوان» لخلفية من ثلاث درجات لونية."
              >
                <option value="plain">سادة</option>
                <option value="gradient">تدرّج خفيف بلون الثيم</option>
                <option value="mesh">شبكة إضاءة</option>
                <option value="spectrum">تدرّج متعدد الألوان</option>
              </SelectInput>
              <SelectInput
                label="الوضع الافتراضي"
                value={tokens.mode}
                onChange={(event) => {
                  const mode = event.target.value as ThemeTokens['mode'];
                  const next = { ...tokens, mode };
                  setTokens(next);
                  if (mode === 'system') applyBranding(next);
                  else {
                    setPreference(mode);
                    applyBranding(next, mode);
                  }
                }}
                hint="تفضيل المستخدم على جهازه يتجاوز هذا الافتراضي."
              >
                <option value="system">حسب النظام</option>
                <option value="light">فاتح</option>
                <option value="dark">داكن</option>
              </SelectInput>

              <SelectInput
                label="الخط"
                value={customFont ? 'custom' : tokens.fontFamily}
                onChange={(event) => {
                  const value = event.target.value;
                  setTokens((current) => ({
                    ...current,
                    fontFamily:
                      value === 'custom'
                        ? current.fontFamily && FONT_PRESETS.every((font) => font.family !== current.fontFamily)
                          ? current.fontFamily
                          : "'Segoe UI', Tahoma, sans-serif"
                        : value,
                  }));
                }}
                hint="يُطبَّق على كامل المنصة. خطوط الويب تحتاج اتصالًا أول مرة ثم تُخزَّن في المتصفح."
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
                  value={tokens.fontFamily}
                  onChange={(event) => setTokens((current) => ({ ...current, fontFamily: event.target.value }))}
                  placeholder="'My Font', Tahoma, sans-serif"
                  dir="ltr"
                />
              ) : null}

              {tokens.bgStyle === 'spectrum' ? (
                <div className="full">
                  <div className="strong small" style={{ marginBottom: 6 }}>
                    ألوان التدرّج (من الأول إلى الأخير)
                  </div>
                  <div className="form-grid">
                    {[0, 1, 2].map((index) => (
                      <TextInput
                        key={`light-${index}`}
                        label={`نهاري ${index + 1}`}
                        type="color"
                        value={tokens.gradientLight?.[index] ?? DEFAULT_GRADIENT_LIGHT[index]}
                        onChange={(event) => updateGradient('gradientLight', index, event.target.value)}
                      />
                    ))}
                    {[0, 1, 2].map((index) => (
                      <TextInput
                        key={`dark-${index}`}
                        label={`ليلي ${index + 1}`}
                        type="color"
                        value={tokens.gradientDark?.[index] ?? DEFAULT_GRADIENT_DARK[index]}
                        onChange={(event) => updateGradient('gradientDark', index, event.target.value)}
                      />
                    ))}
                  </div>
                  <span className="tiny muted">
                    التدرّج يُطبَّق على خلفية التطبيق. الألوان الفاتحة للوضع النهاري والداكنة
                    لليلي، ويُصحَّح أي لون لا يناسب الوضع تلقائيًا.
                  </span>
                </div>
              ) : null}

              <div className="full">
                <div className="strong small" style={{ marginBottom: 6 }}>
                  ألوان متقدمة (اختياري)
                </div>
                <div className="form-grid">
                  <TextInput
                    label="خلفية فاتح"
                    type="color"
                    value={tokens.backgroundLight ?? '#f5f6f7'}
                    onChange={(event) =>
                      setTokens((current) => ({ ...current, backgroundLight: event.target.value }))
                    }
                  />
                  <TextInput
                    label="خلفية داكن"
                    type="color"
                    value={tokens.backgroundDark ?? '#0b1117'}
                    onChange={(event) =>
                      setTokens((current) => ({ ...current, backgroundDark: event.target.value }))
                    }
                  />
                  <TextInput
                    label="سطح فاتح"
                    type="color"
                    value={tokens.surfaceLight ?? '#ffffff'}
                    onChange={(event) => setTokens((current) => ({ ...current, surfaceLight: event.target.value }))}
                  />
                  <TextInput
                    label="سطح داكن"
                    type="color"
                    value={tokens.surfaceDark ?? '#121a22'}
                    onChange={(event) => setTokens((current) => ({ ...current, surfaceDark: event.target.value }))}
                  />
                  <TextInput
                    label="نص فاتح"
                    type="color"
                    value={tokens.textLight ?? '#101828'}
                    onChange={(event) => setTokens((current) => ({ ...current, textLight: event.target.value }))}
                  />
                  <TextInput
                    label="نص داكن"
                    type="color"
                    value={tokens.textDark ?? '#eef2f6'}
                    onChange={(event) => setTokens((current) => ({ ...current, textDark: event.target.value }))}
                  />
                </div>
                <div className="row" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="undo"
                    onClick={() =>
                      setTokens((current) => ({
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
                  <Icon name="info" size={12} /> الشعار يُحفظ داخل إعدادات المظهر (لا يحتاج تخزينًا
                  خارجيًا)، ويظهر في القائمة وصفحة الدخول عند تطبيقه على المنصة.
                </span>
                <div className="row" style={{ gap: 6 }}>
                  <Button
                    size="sm"
                    variant="outline"
                    icon="eye"
                    onClick={() => {
                      const mode = tokens.mode === 'system' ? undefined : tokens.mode;
                      if (mode) setPreference(mode);
                      applyBranding(tokens, mode);
                    }}
                  >
                    معاينة
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="undo"
                    onClick={() => setTokens({ ...DEFAULT_THEME })}
                  >
                    استعادة الافتراضي
                  </Button>
                  <Button
                    variant="primary"
                    icon="check"
                    loading={busy}
                    onClick={async () => {
                      if (!actor) return;
                      setBusy(true);
                      try {
                        if (scopeType === 'user') {
                          setDeviceSetting('userThemeTokens', tokens);
                        }
                        try {
                          await saveSetting(gateway, actor, {
                            scopeType,
                            scopeId,
                            key: SETTING_KEYS.theme,
                            value: tokens,
                          });
                        } catch (saveErr) {
                          if (scopeType !== 'user') throw saveErr;
                        }
                        applyBranding(tokens);
                        if (tokens.mode !== 'system') setPreference(tokens.mode);
                        if (scopeType === 'user') {
                          setHasUserCustomTheme(true);
                          toast.success('تم حفظ مظهرك الشخصي بنجاح! هذا المظهر خاص بحسابك أنت فقط ولا يؤثر على باقي المستخدمين.');
                        } else {
                          toast.success('تم حفظ مظهر المنشأة بنجاح وسيظهر لجميع المستخدمين.');
                        }
                        await refresh();
                      } catch (cause) {
                        toast.error(cause instanceof Error ? cause.message : 'تعذّر حفظ المظهر');
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    حفظ المظهر
                  </Button>
                </div>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title="وحدات النظام" />
            <div className="card-body col" style={{ gap: 10 }}>
              {MODULES.map((module) => {
                const row = modules.find((entry) => entry.moduleKey === module.key);
                const enabled = row?.enabled ?? module.key === 'core_tasks';
                return (
                  <div key={module.key} className="meta-row">
                    <div>
                      <div className="strong small">{module.label}</div>
                      <div className="tiny muted">{module.description}</div>
                    </div>
                    <div className="row">
                      {!module.available ? <Badge tone="muted">غير منفّذ</Badge> : null}
                      <Switch
                        checked={enabled}
                        disabled={!module.available || busy}
                        label={module.label}
                        showLabel={false}
                        onChange={async (checked) => {
                          if (!actor) return;
                          setBusy(true);
                          try {
                            await toggleModule(gateway, actor, actor.companyId, module.key, checked);
                            setModules(await listModules(gateway, actor.companyId));
                            toast.success('تم تحديث الوحدة.');
                          } catch (cause) {
                            toast.error(cause instanceof Error ? cause.message : 'تعذّر تحديث الوحدة');
                          } finally {
                            setBusy(false);
                          }
                        }}
                      />
                    </div>
                  </div>
                );
              })}
              <p className="hint">
                تعطيل وحدة يُخفيها من الواجهة؛ التقييد الكامل يحتاج فحصًا في طبقة البيانات. الوحدات
                غير المنفّذة معروضة بصدق ولا يمكن تمكينها.
              </p>
            </div>
          </Card>
        </div>

        <div className="col" style={{ gap: 18 }}>
          <Card>
            <CardHeader title="معاينة حية" />
            <div className="card-body" style={{ background: 'var(--surface-2)' }}>
              <div
                style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--border)',
                  borderRadius: tokens.radius === 'sm' ? 6 : tokens.radius === 'lg' ? 18 : 10,
                  padding: 16,
                }}
              >
                <div className="row" style={{ marginBottom: 12 }}>
                  <div
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 10,
                      background: previewPalette.primary,
                      color: previewPalette.primaryContrast,
                      display: 'grid',
                      placeItems: 'center',
                      fontWeight: 800,
                    }}
                  >
                    م
                  </div>
                  <div>
                    <div className="strong small">اسم المنشأة</div>
                    <div className="tiny muted">فرع رئيسي</div>
                  </div>
                </div>
                <div className="row wrap">
                  <button
                    type="button"
                    style={{
                      background: previewPalette.primary,
                      color: previewPalette.primaryContrast,
                      border: 'none',
                      borderRadius: tokens.radius === 'sm' ? 6 : tokens.radius === 'lg' ? 12 : 8,
                      padding: '8px 14px',
                      fontWeight: 600,
                      fontFamily: tokens.fontFamily,
                    }}
                  >
                    زر أساسي
                  </button>
                  <button
                    type="button"
                    style={{
                      background: 'transparent',
                      color: tokens.accent,
                      border: `1px solid ${tokens.accent}`,
                      borderRadius: tokens.radius === 'sm' ? 6 : tokens.radius === 'lg' ? 12 : 8,
                      padding: '8px 14px',
                      fontWeight: 600,
                    }}
                  >
                    زر ثانوي
                  </button>
                </div>
                <div
                  style={{
                    marginTop: 12,
                    height: 8,
                    borderRadius: 999,
                    background: tokens.accent,
                    width: '42%',
                  }}
                />
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title="أولوية الإعدادات" />
            <div className="card-body col small" style={{ gap: 6 }}>
              {['المنصة', 'المنشأة', 'العلامة', 'الفرع', 'المستخدم'].map((level, index) => (
                <div key={level} className="row">
                  <span className="badge badge-muted">{index + 1}</span>
                  <span>{level}</span>
                  {index === 0 ? <span className="tiny muted">(الأدنى أولوية)</span> : null}
                  {index === 4 ? <span className="tiny muted">(الأعلى أولوية)</span> : null}
                </div>
              ))}
              <p className="hint">
                الدمج سطحي: المستوى الأدنى يستبدل القيمة ولا يحذف بقية الحقول. الإعدادات هنا ليست
                أسرارًا؛ لا تُخزَّن مفاتيح خدمة في قاعدة البيانات.
              </p>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
