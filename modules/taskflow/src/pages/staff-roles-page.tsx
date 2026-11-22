import { useCallback, useEffect, useMemo, useState } from 'react';
import { useActor, useAuth } from '@/app/auth';
import { useToast } from '@/app/toast';
import { getCachedData, setCachedData, type StaffRolesCachedData } from '@/app/data-cache';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  Field,
  IconButton,
  LoadingBlock,
  Modal,
  PageHeader,
  SearchInput,
  SelectInput,
  SwitchField,
  TextArea,
  TextInput,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import { formatDateTime } from '@/lib/format';
import type { Brand } from '@/domain/types';
import { listBrands } from '@/services/org-service';
import {
  createStaffRole,
  deleteStaffRole,
  listStaffRoles,
  toggleStaffRoleStatus,
  updateStaffRole,
  type CreateStaffRoleInput,
  type StaffRoleRecord,
} from '@/services/store-manual-service';

export function StaffRolesPage() {
  const { gateway, snapshot, settings, canAny } = useAuth();
  const actor = useActor();
  const toast = useToast();
  const activeCompanyId = snapshot?.activeCompanyId;

  const cacheKey = activeCompanyId ? `staff-roles:${activeCompanyId}` : '';
  const cached = cacheKey ? getCachedData<StaffRolesCachedData>(cacheKey) : undefined;

  const [loading, setLoading] = useState<boolean>(() => !cached);
  const [error, setError] = useState<string | null>(null);

  const [brands, setBrands] = useState<Brand[]>(() => cached?.brands ?? []);
  const [staffRoles, setStaffRoles] = useState<StaffRoleRecord[]>(() => cached?.staffRoles ?? []);

  // تصفيات البحث والحالة والبراند
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');
  const [brandFilter, setBrandFilter] = useState<string>('all');

  // النوافذ المنبثقة
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<StaffRoleRecord | null>(null);
  const [roleForm, setRoleForm] = useState<CreateStaffRoleInput>({
    title: '',
    responsibilities: '',
    scope: 'shared',
    brandId: null,
    status: 'active',
    sortOrder: 0,
  });
  const [saving, setSaving] = useState(false);

  // تأكيد الحذف
  const [deleteConfirm, setDeleteConfirm] = useState<{
    open: boolean;
    id: string;
    title: string;
  }>({
    open: false,
    id: '',
    title: '',
  });

  const isCompanyOwner = Boolean(
    snapshot?.memberships.some(
      (m) => m.companyId === activeCompanyId && m.isCompanyOwner,
    ),
  );
  const canManage =
    isCompanyOwner ||
    canAny([
      'company.manage',
      'company.settings.manage',
      'brand.manage',
      'task.template.manage',
    ]);

  const loadData = useCallback(async (isSilent = false) => {
    if (!activeCompanyId) return;
    const currentCached = cacheKey ? getCachedData<StaffRolesCachedData>(cacheKey) : undefined;
    if (!isSilent && !currentCached) {
      setLoading(true);
    }
    setError(null);
    try {
      const [brandList, roles] = await Promise.all([
        listBrands(gateway, activeCompanyId).catch(() => [] as Brand[]),
        listStaffRoles(gateway, activeCompanyId),
      ]);
      setBrands(brandList);
      setStaffRoles(roles);
      if (cacheKey) {
        setCachedData(cacheKey, { brands: brandList, staffRoles: roles });
      }
    } catch (err: unknown) {
      if (!currentCached) {
        setError(err instanceof Error ? err.message : 'تعذّر تحميل أدوار ومسؤوليات الموظفين');
      }
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, cacheKey, gateway]);

  useEffect(() => {
    const existing = cacheKey ? getCachedData<StaffRolesCachedData>(cacheKey) : undefined;
    if (existing) {
      setBrands(existing.brands);
      setStaffRoles(existing.staffRoles);
      setLoading(false);
      void loadData(true);
    } else {
      void loadData(false);
    }
  }, [cacheKey, loadData]);

  // التحقق من ميزة التعطيل من الإعدادات
  if (settings && settings.operationalFeatures.manualEnabled === false) {
    return (
      <div className="page">
        <PageHeader
          title={
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Icon name="users" size={24} /> دور كل موظف
            </span>
          }
        />
        <Card>
          <div
            className="col"
            style={{ padding: 48, alignItems: 'center', textAlign: 'center', gap: 14 }}
          >
            <span style={{ color: 'var(--muted)' }}>
              <Icon name="lock" size={44} />
            </span>
            <h2 style={{ fontSize: 20 }}>ميزة دور كل موظف معطلة</h2>
            <p className="small muted" style={{ maxWidth: 440 }}>
              تم تعطيل التبويبة من إعدادات المنشأة. إذا كنت تملك صلاحية إدارة الإعدادات، يمكنك تفعيلها مجددًا من صفحة إعدادات المنشأة.
            </p>
          </div>
        </Card>
      </div>
    );
  }

  // فرز وتصفية الوظائف
  const filteredRoles = useMemo(() => {
    let list = staffRoles;

    if (statusFilter !== 'all') {
      list = list.filter((r) => r.status === statusFilter);
    }

    if (brandFilter !== 'all') {
      if (brandFilter === 'shared') {
        list = list.filter((r) => r.scope === 'shared');
      } else {
        list = list.filter((r) => r.scope === 'brand' && r.brandId === brandFilter);
      }
    }

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          r.responsibilities.toLowerCase().includes(q),
      );
    }

    return list;
  }, [staffRoles, statusFilter, brandFilter, searchQuery]);

  // فتح نافذة دور جديد
  const handleOpenNewRole = () => {
    setEditingRole(null);
    setRoleForm({
      title: '',
      responsibilities: '',
      scope: 'shared',
      brandId: null,
      status: 'active',
      sortOrder: 0,
    });
    setModalOpen(true);
  };

  // فتح نافذة تعديل دور
  const handleOpenEditRole = (role: StaffRoleRecord) => {
    setEditingRole(role);
    setRoleForm({
      title: role.title,
      responsibilities: role.responsibilities,
      scope: role.scope,
      brandId: role.brandId,
      status: role.status,
      sortOrder: role.sortOrder,
    });
    setModalOpen(true);
  };

  // حفظ دور وظيفي
  const handleSaveRole = async () => {
    if (!actor) {
      toast.error('الجلسة غير صالحة');
      return;
    }
    if (roleForm.title.trim().length < 2) {
      toast.info('اسم الوظيفة مطلوب (حرفان على الأقل)');
      return;
    }
    if (roleForm.responsibilities.trim().length < 3) {
      toast.info('وصف مسؤوليات ومهام الوظيفة مطلوب');
      return;
    }

    setSaving(true);
    try {
      const authorName =
        snapshot?.membershipProfile?.fullName || snapshot?.profile?.fullName || 'عضو مسؤول';

      if (editingRole) {
        const updated = await updateStaffRole(gateway, actor, editingRole.id, roleForm);
        setStaffRoles((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
        toast.success('تم تحديث الدور الوظيفي بنجاح');
      } else {
        const created = await createStaffRole(gateway, actor, roleForm, authorName);
        setStaffRoles((prev) => [created, ...prev]);
        toast.success('تمت إضافة الدور الوظيفي بنجاح');
      }
      setModalOpen(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'تعذّر حفظ الدور الوظيفي');
    } finally {
      setSaving(false);
    }
  };

  // تبديل حالة الوظيفة (تفعيل / تعطيل)
  const handleToggleStatus = async (role: StaffRoleRecord) => {
    if (!actor) return;
    const nextStatus = role.status !== 'active';
    try {
      const updated = await toggleStaffRoleStatus(gateway, actor, role.id, nextStatus);
      setStaffRoles((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      toast.success(nextStatus ? 'تم تفعيل الوظيفة بنجاح' : 'تم تعطيل الوظيفة');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'تعذّر تعديل حالة الوظيفة');
    }
  };

  // تنفيذ الحذف بعد التأكيد
  const handleConfirmDelete = async () => {
    if (!actor) return;
    try {
      await deleteStaffRole(gateway, actor, deleteConfirm.id);
      setStaffRoles((prev) => prev.filter((r) => r.id !== deleteConfirm.id));
      toast.success('تم حذف سجل الوظيفة بنجاح');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'تعذّر إتمام الحذف');
    } finally {
      setDeleteConfirm({ open: false, id: '', title: '' });
    }
  };

  return (
    <div className="page" style={{ gap: 20 }}>
      {/* رأس الصفحة */}
      <PageHeader
        title={
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Icon name="users" size={24} /> دور كل موظف
          </span>
        }
        subtitle="توثيق الوظائف الموجودة داخل المنشأة وبيان مسؤوليات ومهام كل وظيفة"
        actions={
          canManage && (
            <Button icon="plus" variant="primary" onClick={handleOpenNewRole}>
              إضافة دور وظيفي
            </Button>
          )
        }
      />

      {error && <ErrorAlert message={error} />}

      {/* شريط الإحصائيات والتصفية */}
      <Card>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
            padding: '12px 16px',
          }}
        >
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="small muted">الوظائف المعتمدة:</span>
            <Badge tone="primary">إجمالي: {staffRoles.length}</Badge>
            <Badge tone="success">
              نشطة: {staffRoles.filter((r) => r.status === 'active').length}
            </Badge>
            {staffRoles.some((r) => r.status === 'disabled') && (
              <Badge tone="warning">
                معطلة: {staffRoles.filter((r) => r.status === 'disabled').length}
              </Badge>
            )}
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ width: 220 }}>
              <SearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="بحث في مسمى الوظيفة أو المهام..."
              />
            </div>
            <div style={{ width: 130 }}>
              <SelectInput
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'all' | 'active' | 'disabled')
                }
              >
                <option value="all">كل الحالات</option>
                <option value="active">النشطة فقط</option>
                <option value="disabled">المعطلة فقط</option>
              </SelectInput>
            </div>
            {brands.length > 0 && (
              <div style={{ width: 140 }}>
                <SelectInput
                  value={brandFilter}
                  onChange={(e) => setBrandFilter(e.target.value)}
                >
                  <option value="all">كل النطاقات</option>
                  <option value="shared">مشتركة</option>
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      براند: {b.name}
                    </option>
                  ))}
                </SelectInput>
              </div>
            )}
            {canManage && (
              <Button icon="plus" variant="primary" onClick={handleOpenNewRole}>
                إضافة وظيفة
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* المحتوى */}
      {loading && staffRoles.length === 0 ? (
        <LoadingBlock label="جارٍ تحميل أدوار ومسؤوليات الموظفين..." />
      ) : filteredRoles.length === 0 ? (
        <Card>
          <EmptyState
            icon="users"
            title="لا توجد وظائف مسجلة في «دور كل موظف»"
            description="لم يتم توثيق أي مسميات أو مسؤوليات وظيفية بعد. يمكن للمسؤول إضافة وتوثيق مهام كل وظيفة (مثل الكاشير، مسؤول التحضير، مسؤول النظافة، مدير الفرع...)."
            action={
              canManage && (
                <Button icon="plus" variant="primary" onClick={handleOpenNewRole}>
                  إضافة أول دور وظيفي
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
            gap: 16,
          }}
        >
          {filteredRoles.map((role) => {
            const brandObj = brands.find((b) => b.id === role.brandId);
            const isRoleActive = role.status === 'active';
            return (
              <Card
                key={role.id}
                style={{
                  opacity: isRoleActive ? 1 : 0.72,
                  border: isRoleActive
                    ? '1px solid var(--border)'
                    : '1px dashed var(--muted)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                }}
              >
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      padding: '16px 16px 12px 16px',
                      borderBottom: '1px solid var(--border)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span
                        style={{
                          width: 38,
                          height: 38,
                          borderRadius: 10,
                          backgroundColor: isRoleActive
                            ? 'rgba(59, 130, 246, 0.1)'
                            : 'rgba(150, 150, 150, 0.1)',
                          color: isRoleActive ? 'var(--primary)' : 'var(--muted)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Icon name="user" size={20} />
                      </span>
                      <div>
                        <h3 style={{ fontSize: 16, margin: 0, fontWeight: 700 }}>
                          {role.title}
                        </h3>
                        <span className="small muted">
                          {role.scope === 'brand' && brandObj
                            ? `خاص بـ ${brandObj.name}`
                            : 'مشتركة لكل المنشأة والبراندات'}
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <Badge tone={isRoleActive ? 'success' : 'warning'}>
                        {isRoleActive ? 'نشطة' : 'معطلة'}
                      </Badge>
                    </div>
                  </div>

                  <div style={{ padding: '14px 16px' }}>
                    <div
                      className="small strong"
                      style={{ marginBottom: 6, color: 'var(--foreground)' }}
                    >
                      المسؤوليات والمهام المعتمدة:
                    </div>
                    <div
                      style={{
                        fontSize: 14,
                        lineHeight: 1.6,
                        color: 'var(--muted)',
                        whiteSpace: 'pre-wrap',
                        backgroundColor: 'rgba(0,0,0,0.02)',
                        padding: 12,
                        borderRadius: 8,
                        border: '1px solid var(--border)',
                        maxHeight: 220,
                        overflowY: 'auto',
                      }}
                    >
                      {role.responsibilities}
                    </div>
                  </div>
                </div>

                {/* تذييل البطاقة والإجراءات */}
                <div
                  style={{
                    padding: '10px 16px',
                    borderTop: '1px solid var(--border)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <span className="small muted">
                    تحديث: {formatDateTime(role.updatedAt)}
                  </span>

                  {canManage && (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <Button
                        variant="ghost"
                        onClick={() => handleToggleStatus(role)}
                        title={isRoleActive ? 'تعطيل الوظيفة' : 'تفعيل الوظيفة'}
                      >
                        {isRoleActive ? 'تعطيل' : 'تفعيل'}
                      </Button>
                      <IconButton
                        icon="edit"
                        label="تعديل الوظيفة"
                        onClick={() => handleOpenEditRole(role)}
                      />
                      <IconButton
                        icon="trash"
                        label="حذف الوظيفة"
                        onClick={() =>
                          setDeleteConfirm({
                            open: true,
                            id: role.id,
                            title: role.title,
                          })
                        }
                      />
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* نافذة إضافة / تعديل دور وظيفي */}
      {modalOpen && (
        <Modal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          title={editingRole ? 'تعديل وظيفة الموظف' : 'إضافة دور ووظيفة موظف جديدة'}
        >
          <div className="col" style={{ gap: 14 }}>
            <Field label="اسم الوظيفة" required>
              <TextInput
                value={roleForm.title}
                onChange={(e) => setRoleForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="مثال: كاشير، مسؤول التحضير، مسؤول النظافة، مدير الفرع..."
              />
            </Field>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label="نطاق الوظيفة">
                <SelectInput
                  value={roleForm.scope ?? 'shared'}
                  onChange={(e) => {
                    const nextScope = e.target.value as 'shared' | 'brand';
                    setRoleForm((f) => ({
                      ...f,
                      scope: nextScope,
                      brandId: nextScope === 'brand' && brands.length > 0 ? brands[0].id : null,
                    }));
                  }}
                >
                  <option value="shared">مشتركة لكل المنشأة والبراندات</option>
                  <option value="brand">خاصة ببراند محدد</option>
                </SelectInput>
              </Field>

              {roleForm.scope === 'brand' && (
                <Field label="اختر البراند">
                  <SelectInput
                    value={roleForm.brandId ?? ''}
                    onChange={(e) => setRoleForm((f) => ({ ...f, brandId: e.target.value }))}
                  >
                    {brands.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </SelectInput>
                </Field>
              )}
            </div>

            <Field label="وصف المسؤوليات والمهام التفصيلية" required>
              <TextArea
                rows={6}
                value={roleForm.responsibilities}
                onChange={(e) =>
                  setRoleForm((f) => ({ ...f, responsibilities: e.target.value }))
                }
                placeholder="اكتب بالتفصيل قائمة الواجبات، المسؤوليات اليومية، وإجراءات العمل المنوطة بهذه الوظيفة..."
              />
            </Field>

            <SwitchField
              label="تفعيل الوظيفة"
              checked={roleForm.status === 'active'}
              onChange={(v) => setRoleForm((f) => ({ ...f, status: v ? 'active' : 'disabled' }))}
              hint="الوظيفة المفعلة تظهر بوضوح في الدليل لكافة العاملين."
            />

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 12 }}>
              <Button variant="ghost" onClick={() => setModalOpen(false)}>
                إلغاء
              </Button>
              <Button
                variant="primary"
                onClick={handleSaveRole}
                disabled={saving}
                loading={saving}
              >
                {editingRole ? 'حفظ التعديلات' : 'إضافة الوظيفة'}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* نافذة تأكيد الحذف */}
      {deleteConfirm.open && (
        <ConfirmDialog
          open={deleteConfirm.open}
          onClose={() => setDeleteConfirm({ open: false, id: '', title: '' })}
          onConfirm={handleConfirmDelete}
          title="حذف سجل وظيفة"
          message={`هل أنت متأكد من رغبتك في حذف «${deleteConfirm.title}»؟ سيتم نقل السجل إلى سلة المحذوفات بأمان.`}
          confirmLabel="تأكيد الحذف"
          danger
        />
      )}
    </div>
  );
}
