import { useCallback, useEffect, useState } from 'react';
import { useAuth, useActor } from '@/app/auth';
import { getCachedData, setCachedData, type CategoriesCachedData } from '@/app/data-cache';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorAlert,
  LoadingBlock,
  Modal,
  PageHeader,
  SelectInput,
  TextInput,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import { createCategory, listCategories, updateCategory } from '@/services/org-service';
import { useToast } from '@/app/toast';
import { registerEntityTranslation, getEntityTranslation, getLocalizedText } from '@/app/i18n';
import type { CategoryKind, TaskCategory } from '@/domain/types';

const KIND_LABELS: Record<CategoryKind, string> = {
  work: 'عمل',
  personal: 'شخصية',
  other: 'أخرى',
};

export function CategoriesPage() {
  const { gateway, can } = useAuth();
  const actor = useActor();
  const toast = useToast();

  const cacheKey = actor?.companyId ? `categories:${actor.companyId}` : '';
  const cached = cacheKey ? getCachedData<CategoriesCachedData>(cacheKey) : undefined;

  const [categories, setCategories] = useState<TaskCategory[]>(() => cached?.categories ?? []);
  const [loading, setLoading] = useState<boolean>(() => !cached);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<TaskCategory | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<{ name: string; nameEn: string; kind: CategoryKind; color: string }>({
    name: '',
    nameEn: '',
    kind: 'work',
    color: '#1f6f6b',
  });

  const load = useCallback(async (isSilent = false) => {
    if (!actor) return;
    const currentCached = cacheKey ? getCachedData<CategoriesCachedData>(cacheKey) : undefined;
    if (!isSilent && !currentCached) {
      setLoading(true);
    }
    try {
      const rows = await listCategories(gateway, actor.companyId);
      setCategories(rows);
      if (cacheKey) {
        setCachedData(cacheKey, { categories: rows });
      }
    } catch (cause) {
      if (!currentCached) {
        setError(cause instanceof Error ? cause.message : 'تعذّر تحميل الفئات');
      }
    } finally {
      setLoading(false);
    }
  }, [actor, cacheKey, gateway]);

  useEffect(() => {
    const existing = cacheKey ? getCachedData<CategoriesCachedData>(cacheKey) : undefined;
    if (existing) {
      setCategories(existing.categories);
      setLoading(false);
      void load(true);
    } else {
      void load(false);
    }
  }, [cacheKey, load]);

  if (!can('task.category.manage')) return <ErrorAlert message="لا تملك صلاحية إدارة الفئات." />;

  function openCategory(category: TaskCategory | null) {
    setEditing(category);
    setForm({
      name: category?.name ?? '',
      nameEn: (category as any)?.nameEn ?? getEntityTranslation(category?.id) ?? '',
      kind: category?.kind ?? 'work',
      color: category?.color ?? '#1f6f6b',
    });
    setOpen(true);
  }

  async function save() {
    if (!actor) return;
    setBusy(true);
    setError(null);
    try {
      if (editing) {
        await updateCategory(gateway, actor, editing.id, {
          name: form.name.trim(),
          nameEn: form.nameEn.trim() || null,
          kind: form.kind,
          color: form.color,
        });
        registerEntityTranslation(editing.id, form.nameEn.trim(), form.name.trim());
        toast.success('تم تحديث الفئة.');
      } else {
        const created = await createCategory(gateway, actor, {
          name: form.name,
          nameEn: form.nameEn.trim() || null,
          kind: form.kind,
          color: form.color,
        });
        registerEntityTranslation(created.id, form.nameEn.trim(), form.name.trim());
        toast.success('تمت إضافة الفئة.');
      }
      setOpen(false);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر حفظ الفئة');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <PageHeader
        title="فئات المهام"
        subtitle="نظّم المهام إلى عمل وشخصية ومهام أخرى. الفئات حرة وقابلة للتخصيص لكل منشأة."
        actions={
          <Button variant="primary" icon="plus" onClick={() => openCategory(null)}>
            فئة جديدة
          </Button>
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      <Card>
        <CardHeader title={`الفئات (${categories.length})`} />
        {loading && categories.length === 0 ? (
          <LoadingBlock />
        ) : categories.length === 0 ? (
          <EmptyState icon="flag" title="لا فئات" description="أضف فئة لتظهر في نموذج المهمة." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>الاسم</th>
                  <th>النوع</th>
                  <th>اللون</th>
                  <th>الحالة</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {categories.map((category) => (
                  <tr key={category.id}>
                    <td>
                      <div className="row">
                        <span
                          style={{
                            width: 12,
                            height: 12,
                            borderRadius: 3,
                            background: category.color ?? 'var(--muted)',
                          }}
                        />
                        <span className="strong">{getLocalizedText(category.name, (category as any).nameEn, undefined, category.id)}</span>
                        {category.isSystem ? <Badge tone="muted">نظامية</Badge> : null}
                      </div>
                    </td>
                    <td className="small">{KIND_LABELS[category.kind]}</td>
                    <td className="mono tiny">{category.color ?? '—'}</td>
                    <td>
                      <Badge tone={category.status === 'active' ? 'success' : 'muted'}>{category.status}</Badge>
                    </td>
                    <td>
                      <Button size="sm" icon="edit" onClick={() => openCategory(category)}>
                        تعديل
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="hint">
        <Icon name="info" size={13} /> لا تُحذف الفئات المستخدمة في مهام؛ يمكن تعطيلها أو تعديلها
        للحفاظ على تاريخ المهام.
      </div>

      <Modal
        open={open}
        title={editing ? 'تعديل الفئة' : 'فئة جديدة'}
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>إلغاء</Button>
            <Button variant="primary" loading={busy} onClick={() => void save()}>
              حفظ
            </Button>
          </>
        }
      >
        <div className="col" style={{ gap: 12 }}>
          <TextInput
            label="اسم الفئة"
            required
            value={form.name}
            onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
          />
          <TextInput
            label="الاسم بالإنجليزية (اختياري / English Name)"
            dir="ltr"
            placeholder="e.g. Operations, Maintenance"
            value={form.nameEn}
            onChange={(event) => setForm((current) => ({ ...current, nameEn: event.target.value }))}
          />
          <SelectInput
            label="النوع"
            value={form.kind}
            onChange={(event) => setForm((current) => ({ ...current, kind: event.target.value as CategoryKind }))}
          >
            <option value="work">عمل</option>
            <option value="personal">شخصية</option>
            <option value="other">أخرى</option>
          </SelectInput>
          <TextInput
            label="اللون"
            type="color"
            value={form.color}
            onChange={(event) => setForm((current) => ({ ...current, color: event.target.value }))}
          />
        </div>
      </Modal>
    </div>
  );
}
