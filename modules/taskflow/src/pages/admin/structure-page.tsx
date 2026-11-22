import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth, useActor } from '@/app/auth';
import { AttachmentAvatar } from '@/components/AttachmentAvatar';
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
  Tabs,
  TextInput,
} from '@/components/ui';
import { Icon } from '@/components/Icons';
import {
  createBrand,
  createBranch,
  listBrandBranchLinks,
  listBrands,
  listBranches,
  listOrgArchive,
  manageOrgEntity,
  setBrandBranches,
  updateBrand,
  updateBranch,
} from '@/services/org-service';
import { OrgLifecycleDialog, type OrgLifecycleRequest } from '@/components/org-lifecycle';
import { useToast } from '@/app/toast';
import { deleteAttachment, uploadOrganizationLogo } from '@/services/attachment-service';
import { registerEntityTranslation, getEntityTranslation, getLocalizedText } from '@/app/i18n';
import type { ArchivedOrgRecord } from '@/data/types';
import type { Brand, BrandBranchLink, Branch } from '@/domain/types';
import {
  availabilityLabel,
  availabilityTone,
  branchAvailability,
  brandAvailability,
} from '@/domain/org-status';

type BrandForm = { name: string; nameEn: string; code: string; description: string; phone: string };
type BranchForm = { name: string; nameEn: string; code: string; address: string; phone: string; brandId: string; timeZone: string; inheritBrandLogo: boolean };
type Tab = 'brands' | 'branches' | 'deleted';
type ArchiveScope = { type: 'company' | 'brand' | 'branch'; id: string | null };

export function StructurePage({ initialTab = 'brands' }: { initialTab?: 'brands' | 'branches' }) {
  const { gateway, can, snapshot, access } = useAuth();
  const actor = useActor();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [links, setLinks] = useState<BrandBranchLink[]>([]);
  const [archivedBrands, setArchivedBrands] = useState<ArchivedOrgRecord[]>([]);
  const [archivedBranches, setArchivedBranches] = useState<ArchivedOrgRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [brandOpen, setBrandOpen] = useState(false);
  const [branchOpen, setBranchOpen] = useState(false);
  const [editingBrand, setEditingBrand] = useState<Brand | null>(null);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [linkBrand, setLinkBrand] = useState<Brand | null>(null);
  const [linkBranchIds, setLinkBranchIds] = useState<string[]>([]);
  const [linkBusy, setLinkBusy] = useState(false);
  const [lifecycle, setLifecycle] = useState<OrgLifecycleRequest | null>(null);
  const [brandForm, setBrandForm] = useState<BrandForm>({ name: '', nameEn: '', code: '', description: '', phone: '' });
  const [brandLogoFile, setBrandLogoFile] = useState<File | null>(null);
  const [brandLogoRemoved, setBrandLogoRemoved] = useState(false);
  const [branchForm, setBranchForm] = useState<BranchForm>({
    name: '',
    nameEn: '',
    code: '',
    address: '',
    phone: '',
    brandId: '',
    timeZone: '',
    inheritBrandLogo: false,
  });
  const [branchLogoFile, setBranchLogoFile] = useState<File | null>(null);
  const [branchLogoRemoved, setBranchLogoRemoved] = useState(false);
  const [busy, setBusy] = useState(false);

  const company = snapshot?.companies.find((entry) => entry.id === snapshot.activeCompanyId) ?? null;
  const companyWide = access?.companyWide ?? false;
  const archiveCompanyWide = companyWide || snapshot?.isPlatformOwner === true;
  const accessibleBrands = useMemo(
    () => brands.filter((brand) => companyWide || access?.brandIds.includes(brand.id)),
    [brands, companyWide, access],
  );
  const accessibleBranches = useMemo(
    () => branches.filter((branch) => companyWide || access?.branchIds.includes(branch.id)),
    [branches, companyWide, access],
  );
  // مدير الفرع يرى علامة فرعه لأغراض السياق، لكنه لا يملك نطاق أرشفة
  // العلامة. لا نعرض له خيارًا سيرفضه الخادم.
  const archiveBrands = useMemo(
    () =>
      companyWide || can('brand.manage') || can('company.manage') ? accessibleBrands : [],
    [accessibleBrands, can, companyWide],
  );
  const [archiveScopeKey, setArchiveScopeKey] = useState('company');
  const archiveScope = useMemo<ArchiveScope>(() => {
    if (archiveScopeKey === 'company') return { type: 'company', id: actor?.companyId ?? null };
    const [type, id] = archiveScopeKey.split(':');
    return { type: type === 'branch' ? 'branch' : 'brand', id };
  }, [archiveScopeKey, actor?.companyId]);

  useEffect(() => {
    if (archiveScopeKey === '') {
      if (archiveCompanyWide) {
        setArchiveScopeKey('company');
        return;
      }
      const firstBrand = archiveBrands[0];
      if (firstBrand) setArchiveScopeKey(`brand:${firstBrand.id}`);
      else if (accessibleBranches[0]) setArchiveScopeKey(`branch:${accessibleBranches[0].id}`);
      return;
    }
    if (archiveScopeKey !== 'company') return;
    if (archiveCompanyWide) return;
    const firstBrand = archiveBrands[0];
    if (firstBrand) setArchiveScopeKey(`brand:${firstBrand.id}`);
    else if (accessibleBranches[0]) setArchiveScopeKey(`branch:${accessibleBranches[0].id}`);
    else setArchiveScopeKey('');
  }, [archiveScopeKey, archiveCompanyWide, archiveBrands, accessibleBranches]);

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    setError(null);
    try {
      const [nextBrands, nextBranches, nextLinks] = await Promise.all([
        listBrands(gateway, actor.companyId),
        listBranches(gateway, actor.companyId),
        listBrandBranchLinks(gateway, actor.companyId),
      ]);
      setBrands(nextBrands);
      setBranches(nextBranches);
      setLinks(nextLinks);

      if (tab === 'deleted' && archiveScopeKey) {
        const scope =
          archiveScope.type === 'company'
            ? { scopeType: 'company' as const, scopeId: actor.companyId }
            : archiveScope.type === 'brand'
              ? { scopeType: 'brand' as const, scopeId: archiveScope.id }
              : { scopeType: 'branch' as const, scopeId: archiveScope.id };
        const [nextArchivedBrands, nextArchivedBranches] = await Promise.all([
          archiveScope.type === 'branch'
            ? Promise.resolve<ArchivedOrgRecord[]>([])
            : listOrgArchive(gateway, { entityType: 'brand', ...scope }),
          listOrgArchive(gateway, { entityType: 'branch', ...scope }),
        ]);
        setArchivedBrands(nextArchivedBrands);
        setArchivedBranches(nextArchivedBranches);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر تحميل الهيكل التنظيمي');
    } finally {
      setLoading(false);
    }
  }, [actor, gateway, tab, archiveScopeKey, archiveScope]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  function openBrand(brand: Brand | null) {
    setEditingBrand(brand);
    setBrandForm({
      name: brand?.name ?? '',
      nameEn: (brand as any)?.nameEn ?? (brand?.settings as any)?.nameEn ?? getEntityTranslation(brand?.id) ?? '',
      code: brand?.code ?? '',
      description: brand?.description ?? '',
      phone: brand?.phone ?? '',
    });
    setBrandLogoFile(null);
    setBrandLogoRemoved(false);
    setBrandOpen(true);
  }

  function openBranch(branch: Branch | null) {
    setEditingBranch(branch);
    setBranchForm({
      name: branch?.name ?? '',
      nameEn: (branch as any)?.nameEn ?? (branch?.settings as any)?.nameEn ?? getEntityTranslation(branch?.id) ?? '',
      code: branch?.code ?? '',
      address: branch?.address ?? '',
      phone: branch?.phone ?? '',
      brandId: branch?.brandId ?? '',
      timeZone: branch?.timeZone ?? '',
      inheritBrandLogo: branch?.inheritBrandLogo ?? false,
    });
    setBranchLogoFile(null);
    setBranchLogoRemoved(false);
    setBranchOpen(true);
  }

  function openLinks(brand: Brand) {
    setLinkBrand(brand);
    setLinkBranchIds(links.filter((link) => link.brandId === brand.id).map((link) => link.branchId));
  }

  async function saveLinks() {
    if (!actor || !linkBrand) return;
    setLinkBusy(true);
    setError(null);
    try {
      await setBrandBranches(gateway, actor, linkBrand.id, linkBranchIds);
      toast.success('تم تحديث فروع العلامة.');
      setLinkBrand(null);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر تحديث ربط الفروع');
    } finally {
      setLinkBusy(false);
    }
  }

  function linkedBranchNames(brandId: string): string[] {
    return links
      .filter((link) => link.brandId === brandId)
      .map((link) => branches.find((branch) => branch.id === link.branchId)?.name)
      .filter((name): name is string => Boolean(name));
  }

  async function saveBrand(event?: React.FormEvent) {
    event?.preventDefault();
    if (!actor) return;
    setBusy(true);
    setError(null);
    let uploadedLogoId: string | null = null;
    let saved = false;
    try {
      let logoAttachmentId = brandLogoRemoved ? null : editingBrand?.logoAttachmentId ?? null;
      if (brandLogoFile) {
        const uploaded = await uploadOrganizationLogo(gateway, actor, actor.companyId, brandLogoFile);
        logoAttachmentId = uploaded.id;
        uploadedLogoId = uploaded.id;
      }
      if (editingBrand) {
        const nextSettings = { ...(editingBrand.settings || {}), nameEn: brandForm.nameEn.trim() || null };
        await updateBrand(gateway, actor, editingBrand.id, {
          name: brandForm.name.trim(),
          settings: nextSettings,
          code: brandForm.code.trim().toUpperCase(),
          description: brandForm.description.trim() || null,
          phone: brandForm.phone.trim() || null,
          logoAttachmentId,
          updatedAt: new Date().toISOString(),
        });
        registerEntityTranslation(editingBrand.id, brandForm.nameEn.trim(), brandForm.name.trim());
        saved = true;
        if (editingBrand.logoAttachmentId && editingBrand.logoAttachmentId !== logoAttachmentId) {
          await deleteAttachment(gateway, actor, editingBrand.logoAttachmentId).catch(() => undefined);
        }
        toast.success('تم تحديث العلامة.');
      } else {
        const created = await createBrand(gateway, actor, {
          name: brandForm.name,
          nameEn: brandForm.nameEn.trim() || null,
          code: brandForm.code,
          description: brandForm.description,
          phone: brandForm.phone.trim() || null,
          logoAttachmentId,
        });
        registerEntityTranslation(created.id, brandForm.nameEn.trim(), brandForm.name.trim());
        saved = true;
        toast.success('تمت إضافة العلامة.');
      }
      setBrandOpen(false);
      await load();
    } catch (cause) {
      if (uploadedLogoId && !saved) await deleteAttachment(gateway, actor, uploadedLogoId).catch(() => undefined);
      setError(cause instanceof Error ? cause.message : 'تعذّر حفظ العلامة');
    } finally {
      setBusy(false);
    }
  }

  async function saveBranch(event?: React.FormEvent) {
    event?.preventDefault();
    if (!actor) return;
    setBusy(true);
    setError(null);
    let uploadedLogoId: string | null = null;
    let saved = false;
    try {
      let logoAttachmentId = branchLogoRemoved ? null : editingBranch?.logoAttachmentId ?? null;
      if (branchLogoFile && !branchForm.inheritBrandLogo) {
        const uploaded = await uploadOrganizationLogo(gateway, actor, actor.companyId, branchLogoFile);
        logoAttachmentId = uploaded.id;
        uploadedLogoId = uploaded.id;
      }
      const nextSettings = { ...(editingBranch?.settings || {}), nameEn: branchForm.nameEn.trim() || null };
      const patch = {
        name: branchForm.name.trim(),
        settings: nextSettings,
        code: branchForm.code.trim().toUpperCase(),
        address: branchForm.address.trim() || null,
        phone: branchForm.phone.trim() || null,
        brandId: branchForm.brandId || null,
        timeZone: branchForm.timeZone || null,
        logoAttachmentId,
        inheritBrandLogo: branchForm.inheritBrandLogo,
        updatedAt: new Date().toISOString(),
      };
      if (editingBranch) {
        await updateBranch(gateway, actor, editingBranch.id, patch);
        registerEntityTranslation(editingBranch.id, branchForm.nameEn.trim(), branchForm.name.trim());
        saved = true;
        if (editingBranch.logoAttachmentId && editingBranch.logoAttachmentId !== logoAttachmentId) {
          await deleteAttachment(gateway, actor, editingBranch.logoAttachmentId).catch(() => undefined);
        }
        toast.success('تم تحديث الفرع.');
      } else {
        const created = await createBranch(gateway, actor, {
          ...patch,
          name: branchForm.name,
          nameEn: branchForm.nameEn.trim() || null,
          code: branchForm.code,
          address: branchForm.address,
          phone: branchForm.phone.trim() || null,
          timeZone: branchForm.timeZone || null,
          brandId: branchForm.brandId || null,
        });
        registerEntityTranslation(created.id, branchForm.nameEn.trim(), branchForm.name.trim());
        saved = true;
        toast.success('تمت إضافة الفرع.');
      }
      setBranchOpen(false);
      await load();
    } catch (cause) {
      if (uploadedLogoId && !saved) await deleteAttachment(gateway, actor, uploadedLogoId).catch(() => undefined);
      setError(cause instanceof Error ? cause.message : 'تعذّر حفظ الفرع');
    } finally {
      setBusy(false);
    }
  }

  async function runLifecycle(request: OrgLifecycleRequest, reason: string, confirmation: string) {
    await manageOrgEntity(gateway, {
      entityType: request.entityType,
      entityId: request.entityId,
      action: request.action,
      scopeType: request.scopeType ?? 'company',
      scopeId: request.scopeId ?? actor?.companyId ?? null,
      reason,
      confirmation,
    });
    toast.success(
      request.action === 'delete'
        ? 'تم الحذف المنطقي. العناصر التابعة أصبحت غير متاحة تشغيليًا ويمكن استعادتها.'
        : request.action === 'restore'
          ? 'تمت الاستعادة. العناصر المحذوفة أو الموقوفة بشكل مستقل بقيت كما هي.'
          : request.action === 'purge'
            ? 'تم الحذف النهائي بعد التأكيد.'
            : request.action === 'suspend'
              ? 'تم الإيقاف، وأصبحت العناصر التابعة غير متاحة.'
              : 'تم التنشيط وفق حالة العنصر الأب.',
    );
    await load();
  }

  const canBrand = can('brand.manage');
  const canBranch = can('branch.manage');
  const canPurge = can('company.manage');
  const title =
    tab === 'branches' ? 'الفروع' : tab === 'deleted' ? 'المحذوفات' : 'العلامات التجارية';

  return (
    <div className="page">
      <PageHeader
        title={title}
        subtitle={
          tab === 'branches'
            ? 'الفروع تتبع المنشأة، ويمكن ربطها بعلامة تجارية. إيقاف العلامة أو حذفها يجعل فروعها غير متاحة تشغيليًا.'
            : tab === 'deleted'
              ? 'محذوفات العلامات والفروع ضمن النطاق المسموح لك فقط. الاستعادة لا تُحيي ما حُذف أو أُوقف بشكل مستقل.'
              : 'العلامات التجارية داخل المنشأة، وتحت كل علامة فروعها وموظفوها ومهامها.'
        }
        actions={
          tab === 'brands' && canBrand ? (
            <Button variant="primary" icon="plus" onClick={() => openBrand(null)}>
              علامة جديدة
            </Button>
          ) : tab === 'branches' && canBranch ? (
            <Button variant="primary" icon="plus" onClick={() => openBranch(null)}>
              فرع جديد
            </Button>
          ) : null
        }
      />

      {error ? <ErrorAlert message={error} /> : null}

      <Tabs
        tabs={[
          { key: 'brands', label: 'العلامات التجارية', count: brands.length },
          { key: 'branches', label: 'الفروع', count: branches.length },
          { key: 'deleted', label: 'المحذوفات', count: archivedBrands.length + archivedBranches.length },
        ]}
        value={tab}
        onChange={setTab}
      />

      {loading ? <LoadingBlock /> : null}

      {!loading && tab === 'brands' ? (
        <Card>
          <CardHeader title={`العلامات (${brands.length})`} />
          {brands.length === 0 ? (
            <EmptyState icon="layers" title="لا علامات" description="أضف علامة لتجميع الفروع والمهام تحتها." />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>الاسم</th>
                    <th>الهوية والتواصل</th>
                    <th>الرمز</th>
                    <th>الوصف</th>
                    <th>الفروع المرتبطة</th>
                    <th>الحالة</th>
                    <th style={{ textAlign: 'center', minWidth: 240, width: 240 }}>الإجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {brands.map((brand) => {
                    const availability = brandAvailability(brand, company);
                    const nameEn = (brand as any).nameEn || (brand.settings as any)?.nameEn || getEntityTranslation(brand.id);
                    return (
                      <tr
                        key={brand.id}
                        style={{ cursor: 'pointer' }}
                        onClick={(e) => {
                          if ((e.target as HTMLElement).closest('button, a, input, label')) return;
                          openBrand(brand);
                        }}
                      >
                        <td>
                          <div className="strong">{getLocalizedText(brand.name, nameEn, undefined, brand.id)}</div>
                          {nameEn && nameEn !== brand.name ? (
                            <div className="tiny muted" dir="ltr">{nameEn}</div>
                          ) : null}
                        </td>
                        <td>
                          <div className="row" style={{ alignItems: 'center', gap: 8 }}>
                            <AttachmentAvatar name={brand.name} attachmentId={brand.logoAttachmentId} />
                            <span className="small" dir="ltr">{brand.phone || '—'}</span>
                          </div>
                        </td>
                        <td className="mono">{brand.code}</td>
                        <td className="small muted" style={{ maxWidth: 220, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={brand.description ?? ''}>
                          {brand.description ?? '—'}
                        </td>
                        <td className="small">
                          {(() => {
                            const names = linkedBranchNames(brand.id);
                            if (names.length === 0) return '—';
                            if (names.length <= 2) return names.join('، ');
                            return `${names.slice(0, 2).join('، ')} +${names.length - 2}`;
                          })()}
                        </td>
                        <td>
                          <Badge tone={availabilityTone(availability)}>
                            {availabilityLabel(availability)}
                          </Badge>
                        </td>
                        <td style={{ minWidth: 240, width: 240, whiteSpace: 'nowrap' }}>
                          <div className="actions" style={{ justifyContent: 'center' }}>
                            <Button size="sm" icon="link" disabled={!canBranch} onClick={() => openLinks(brand)}>
                              الفروع
                            </Button>
                            <Button size="sm" variant="outline" icon="edit" disabled={!canBrand} onClick={() => openBrand(brand)}>
                              تعديل
                            </Button>
                            {canBrand ? (
                              brand.status === 'active' ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  icon="pause"
                                  onClick={() =>
                                    setLifecycle({
                                      entityType: 'brand',
                                      entityId: brand.id,
                                      action: 'suspend',
                                      name: brand.name,
                                    })
                                  }
                                >
                                  إيقاف
                                </Button>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  icon="play"
                                  onClick={() =>
                                    setLifecycle({
                                      entityType: 'brand',
                                      entityId: brand.id,
                                      action: 'activate',
                                      name: brand.name,
                                    })
                                  }
                                >
                                  تنشيط
                                </Button>
                              )
                            ) : null}
                            {canBrand ? (
                              <Button
                                size="sm"
                                variant="danger"
                                icon="trash"
                                onClick={() =>
                                  setLifecycle({
                                    entityType: 'brand',
                                    entityId: brand.id,
                                    action: 'delete',
                                    name: brand.name,
                                    description:
                                      'تُخفى فروع العلامة وموظفوها ومهامها تشغيليًا، وتبقى بياناتها محفوظة للاستعادة.',
                                  })
                                }
                              >
                                حذف
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {!loading && tab === 'branches' ? (
        <Card>
          <CardHeader title={`الفروع (${branches.length})`} />
          {branches.length === 0 ? (
            <EmptyState icon="branch" title="لا فروع" description="أضف فرعًا لربط العضويات والمهام بالموقع." />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>الفرع</th>
                    <th>الهوية والتواصل</th>
                    <th>الرمز</th>
                    <th>العلامة</th>
                    <th>العنوان</th>
                    <th>الحالة</th>
                    <th style={{ textAlign: 'center', minWidth: 200, width: 200 }}>الإجراءات</th>
                  </tr>
                </thead>
                <tbody>
                  {branches.map((branch) => {
                    const brand = branch.brandId
                      ? brands.find((entry) => entry.id === branch.brandId) ?? null
                      : null;
                    const availability = branchAvailability(branch, company, brand);
                    const nameEn = (branch as any).nameEn || (branch.settings as any)?.nameEn || getEntityTranslation(branch.id);
                    return (
                      <tr
                        key={branch.id}
                        style={{ cursor: 'pointer' }}
                        onClick={(e) => {
                          if ((e.target as HTMLElement).closest('button, a, input, label')) return;
                          openBranch(branch);
                        }}
                      >
                        <td>
                          <div className="strong">{getLocalizedText(branch.name, nameEn, undefined, branch.id)}</div>
                          {nameEn && nameEn !== branch.name ? (
                            <div className="tiny muted" dir="ltr">{nameEn}</div>
                          ) : null}
                        </td>
                        <td>
                          <div className="row" style={{ alignItems: 'center', gap: 8 }}>
                            <AttachmentAvatar
                              name={branch.name}
                              attachmentId={branch.inheritBrandLogo ? brand?.logoAttachmentId : branch.logoAttachmentId}
                            />
                            <span className="small" dir="ltr">{branch.phone || '—'}</span>
                          </div>
                        </td>
                        <td className="mono">{branch.code}</td>
                        <td className="small">{brand?.name ?? 'بدون علامة'}</td>
                        <td className="small muted" style={{ maxWidth: 200, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={branch.address ?? ''}>
                          {branch.address ?? '—'}
                        </td>
                        <td>
                          <Badge tone={availabilityTone(availability)}>
                            {availabilityLabel(availability)}
                          </Badge>
                        </td>
                        <td style={{ minWidth: 200, width: 200, whiteSpace: 'nowrap' }}>
                          <div className="actions" style={{ justifyContent: 'center' }}>
                            <Button size="sm" variant="outline" icon="edit" disabled={!canBranch} onClick={() => openBranch(branch)}>
                              تعديل
                            </Button>
                            {canBranch ? (
                              branch.status === 'active' ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  icon="pause"
                                  onClick={() =>
                                    setLifecycle({
                                      entityType: 'branch',
                                      entityId: branch.id,
                                      action: 'suspend',
                                      name: branch.name,
                                    })
                                  }
                                >
                                  إيقاف
                                </Button>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  icon="play"
                                  onClick={() =>
                                    setLifecycle({
                                      entityType: 'branch',
                                      entityId: branch.id,
                                      action: 'activate',
                                      name: branch.name,
                                    })
                                  }
                                >
                                  تنشيط
                                </Button>
                              )
                            ) : null}
                            {canBranch ? (
                              <Button
                                size="sm"
                                variant="danger"
                                icon="trash"
                                onClick={() =>
                                  setLifecycle({
                                    entityType: 'branch',
                                    entityId: branch.id,
                                    action: 'delete',
                                    name: branch.name,
                                    description:
                                      'يُخفى الفرع وارتباطات موظفيه ومهامه تشغيليًا. لا تُحذف الحسابات أو بقية ارتباطات الموظفين.',
                                  })
                                }
                              >
                                حذف
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {!loading && tab === 'deleted' ? (
        <div className="stack" style={{ gap: 16 }}>
          <Card>
            <div className="row wrap" style={{ gap: 12, alignItems: 'flex-end' }}>
              <div style={{ minWidth: 260, flex: 1 }}>
                <SelectInput
                  label="نطاق المحذوفات"
                  value={archiveScopeKey}
                  onChange={(event) => setArchiveScopeKey(event.target.value)}
                >
                  {archiveCompanyWide ? <option value="company">كل المنشأة</option> : null}
                  {archiveBrands.map((brand) => (
                    <option key={brand.id} value={`brand:${brand.id}`}>
                      العلامة: {brand.name}
                    </option>
                  ))}
                  {accessibleBranches.map((branch) => (
                    <option key={branch.id} value={`branch:${branch.id}`}>
                      الفرع: {branch.name}
                    </option>
                  ))}
                </SelectInput>
              </div>
              <div className="tiny muted" style={{ paddingBottom: 8 }}>
                لا يظهر هنا إلا ما تملك صلاحية ونطاق عرضه.
              </div>
            </div>
          </Card>

          {archiveScope.type !== 'branch' ? (
            <Card>
              <CardHeader title={`محذوفات العلامات (${archivedBrands.length})`} />
              {archivedBrands.length === 0 ? (
                <EmptyState icon="layers" title="لا علامات محذوفة" />
              ) : (
                <div className="stack">
                  {archivedBrands.map((record) => (
                    <div key={record.id} className="list-row">
                      <div className="grow">
                        <div className="row wrap" style={{ gap: 8 }}>
                          <strong>{record.name}</strong>
                          <Badge tone="danger">محذوفة</Badge>
                        </div>
                        <div className="small muted">
                          {record.subtitle}
                          {record.deletedAt
                            ? ` · حُذفت في ${new Date(record.deletedAt).toLocaleString('ar')}`
                            : ''}
                          {record.deletedReason ? ` · السبب: ${record.deletedReason}` : ''}
                        </div>
                      </div>
                      <div className="actions">
                        <Button
                          size="sm"
                          icon="undo"
                          onClick={() =>
                            setLifecycle({
                              entityType: 'brand',
                              entityId: record.id,
                              action: 'restore',
                              name: record.name,
                            })
                          }
                        >
                          استعادة
                        </Button>
                        {canPurge ? (
                          <Button
                            size="sm"
                            variant="danger"
                            icon="trash"
                            onClick={() =>
                              setLifecycle({
                                entityType: 'brand',
                                entityId: record.id,
                                action: 'purge',
                                name: record.name,
                                description:
                                  'يُرفض الحذف النهائي تلقائيًا إذا وُجدت مهام أو قوالب مرتبطة بالعلامة.',
                              })
                            }
                          >
                            حذف نهائي
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ) : null}

          <Card>
            <CardHeader title={`محذوفات الفروع (${archivedBranches.length})`} />
            {archivedBranches.length === 0 ? (
              <EmptyState icon="branch" title="لا فروع محذوفة" />
            ) : (
              <div className="stack">
                {archivedBranches.map((record) => (
                  <div key={record.id} className="list-row">
                    <div className="grow">
                      <div className="row wrap" style={{ gap: 8 }}>
                        <strong>{record.name}</strong>
                        <Badge tone="danger">محذوف</Badge>
                      </div>
                      <div className="small muted">
                        {record.subtitle}
                        {record.deletedAt
                          ? ` · حُذف في ${new Date(record.deletedAt).toLocaleString('ar')}`
                          : ''}
                        {record.deletedReason ? ` · السبب: ${record.deletedReason}` : ''}
                      </div>
                    </div>
                    <div className="actions">
                      <Button
                        size="sm"
                        icon="undo"
                        onClick={() =>
                          setLifecycle({
                            entityType: 'branch',
                            entityId: record.id,
                            action: 'restore',
                            name: record.name,
                          })
                        }
                      >
                        استعادة
                      </Button>
                      {canPurge ? (
                        <Button
                          size="sm"
                          variant="danger"
                          icon="trash"
                          onClick={() =>
                            setLifecycle({
                              entityType: 'branch',
                              entityId: record.id,
                              action: 'purge',
                              name: record.name,
                              description:
                                'يُرفض الحذف النهائي إذا كانت هناك مهام أو قوالب أو موظفون مرتبطون بالفرع.',
                            })
                          }
                        >
                          حذف نهائي
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : null}

      <div className="hint">
        <Icon name="info" size={13} /> التسلسل: المنشأة ← العلامة ← الفرع ← الموظف. حذف أو إيقاف الأب
        يخفي التابع تشغيليًا، واستعادته لا تستعيد ما حُذف أو أُوقف بشكل مستقل.
      </div>

      <Modal
        open={brandOpen}
        title={editingBrand ? 'تعديل العلامة' : 'علامة جديدة'}
        onClose={() => setBrandOpen(false)}
        footer={
          <>
            <Button onClick={() => setBrandOpen(false)}>إلغاء</Button>
            <Button variant="primary" loading={busy} onClick={() => void saveBrand()}>
              حفظ
            </Button>
          </>
        }
      >
        <form onSubmit={saveBrand} className="col" style={{ gap: 12 }}>
          <div className="row wrap" style={{ alignItems: 'center', gap: 14 }}>
            <AttachmentAvatar name={brandForm.name || 'العلامة'} attachmentId={brandLogoRemoved ? null : editingBrand?.logoAttachmentId} file={brandLogoFile} />
            <div className="col" style={{ gap: 6 }}>
              <label className="btn btn-sm btn-outline" style={{ cursor: 'pointer', width: 'fit-content' }}>
                <Icon name="upload" size={14} /> شعار العلامة التجارية
                <input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={busy} onChange={(event) => { setBrandLogoFile(event.target.files?.[0] ?? null); setBrandLogoRemoved(false); event.target.value = ''; }} />
              </label>
              <span className="tiny muted">PNG أو JPG أو WebP، بحد أقصى 10 ميجابايت.</span>
              {(brandLogoFile || (editingBrand?.logoAttachmentId && !brandLogoRemoved)) ? <Button size="sm" variant="danger" icon="trash" disabled={busy} onClick={() => { setBrandLogoFile(null); setBrandLogoRemoved(true); }}>حذف شعار العلامة</Button> : null}
            </div>
          </div>
          <TextInput
            label="اسم العلامة"
            required
            value={brandForm.name}
            onChange={(event) => setBrandForm((current) => ({ ...current, name: event.target.value }))}
          />
          <TextInput
            label="اسم العلامة بالإنجليزي (اختياري / English Name)"
            dir="ltr"
            placeholder="e.g. Caneles"
            value={brandForm.nameEn}
            onChange={(event) => setBrandForm((current) => ({ ...current, nameEn: event.target.value }))}
          />
          <TextInput
            label="الرمز"
            required
            dir="ltr"
            value={brandForm.code}
            onChange={(event) => setBrandForm((current) => ({ ...current, code: event.target.value.toUpperCase() }))}
            hint="أحرف إنجليزية وأرقام و _ أو -"
          />
          <TextInput
            label="الوصف"
            value={brandForm.description}
            onChange={(event) => setBrandForm((current) => ({ ...current, description: event.target.value }))}
          />
          <TextInput
            label="رقم التواصل الخاص بالعلامة"
            value={brandForm.phone}
            dir="ltr"
            placeholder="+9665…"
            onChange={(event) => setBrandForm((current) => ({ ...current, phone: event.target.value }))}
          />
          <button type="submit" hidden />
        </form>
      </Modal>

      <Modal
        open={branchOpen}
        title={editingBranch ? 'تعديل الفرع' : 'فرع جديد'}
        onClose={() => setBranchOpen(false)}
        footer={
          <>
            <Button onClick={() => setBranchOpen(false)}>إلغاء</Button>
            <Button variant="primary" loading={busy} onClick={() => void saveBranch()}>
              حفظ
            </Button>
          </>
        }
      >
        <form onSubmit={saveBranch} className="col" style={{ gap: 12 }}>
          <div className="row wrap" style={{ alignItems: 'center', gap: 14 }}>
            <AttachmentAvatar
              name={branchForm.name || 'الفرع'}
              attachmentId={branchForm.inheritBrandLogo ? brands.find((brand) => brand.id === branchForm.brandId)?.logoAttachmentId : branchLogoRemoved ? null : editingBranch?.logoAttachmentId}
              file={branchForm.inheritBrandLogo ? null : branchLogoFile}
            />
            <div className="col" style={{ gap: 6 }}>
              <label className="btn btn-sm btn-outline" style={{ cursor: branchForm.inheritBrandLogo ? 'not-allowed' : 'pointer', width: 'fit-content' }}>
                <Icon name="upload" size={14} /> شعار الفرع
                <input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={busy || branchForm.inheritBrandLogo} onChange={(event) => { setBranchLogoFile(event.target.files?.[0] ?? null); setBranchLogoRemoved(false); event.target.value = ''; }} />
              </label>
              <span className="tiny muted">PNG أو JPG أو WebP، بحد أقصى 10 ميجابايت.</span>
              {(!branchForm.inheritBrandLogo && (branchLogoFile || (editingBranch?.logoAttachmentId && !branchLogoRemoved))) ? <Button size="sm" variant="danger" icon="trash" disabled={busy} onClick={() => { setBranchLogoFile(null); setBranchLogoRemoved(true); }}>حذف شعار الفرع</Button> : null}
            </div>
          </div>
          <TextInput
            label="اسم الفرع"
            required
            value={branchForm.name}
            onChange={(event) => setBranchForm((current) => ({ ...current, name: event.target.value }))}
          />
          <TextInput
            label="اسم الفرع بالإنجليزي (اختياري / English Name)"
            dir="ltr"
            placeholder="e.g. Caneles Al Narjis"
            value={branchForm.nameEn}
            onChange={(event) => setBranchForm((current) => ({ ...current, nameEn: event.target.value }))}
          />
          <TextInput
            label="الرمز"
            required
            dir="ltr"
            value={branchForm.code}
            onChange={(event) => setBranchForm((current) => ({ ...current, code: event.target.value.toUpperCase() }))}
          />
          <SelectInput
            label="العلامة"
            value={branchForm.brandId}
            onChange={(event) => setBranchForm((current) => ({ ...current, brandId: event.target.value, inheritBrandLogo: event.target.value ? current.inheritBrandLogo : false }))}
          >
            <option value="">بدون علامة</option>
            {brands.map((brand) => (
              <option key={brand.id} value={brand.id}>
                {brand.name}
              </option>
            ))}
          </SelectInput>
          <TextInput
            label="العنوان"
            value={branchForm.address}
            onChange={(event) => setBranchForm((current) => ({ ...current, address: event.target.value }))}
          />
          <TextInput
            label="رقم التواصل الخاص بالفرع"
            value={branchForm.phone}
            dir="ltr"
            placeholder="+9665…"
            onChange={(event) => setBranchForm((current) => ({ ...current, phone: event.target.value }))}
          />
          <label className="check">
            <input
              type="checkbox"
              checked={branchForm.inheritBrandLogo}
              disabled={!branchForm.brandId || busy}
              onChange={(event) => setBranchForm((current) => ({ ...current, inheritBrandLogo: event.target.checked }))}
            />
            <span>استخدم شعار العلامة التجارية لهذا الفرع</span>
          </label>
          <TextInput
            label="المنطقة الزمنية (اختياري)"
            dir="ltr"
            value={branchForm.timeZone}
            onChange={(event) => setBranchForm((current) => ({ ...current, timeZone: event.target.value }))}
            placeholder="Asia/Riyadh"
            hint="اتركه فارغًا لوراثة منطقة المنشأة."
          />
          <button type="submit" hidden />
        </form>
      </Modal>

      <Modal
        open={linkBrand !== null}
        title={linkBrand ? `فروع العلامة: ${linkBrand.name}` : 'ربط الفروع'}
        onClose={() => setLinkBrand(null)}
        footer={
          <>
            <Button onClick={() => setLinkBrand(null)}>إلغاء</Button>
            <Button variant="primary" loading={linkBusy} onClick={() => void saveLinks()}>
              حفظ الربط
            </Button>
          </>
        }
      >
        {branches.length === 0 ? (
          <EmptyState
            icon="branch"
            title="لا فروع"
            description="أضف فروعًا أولًا من تبويب الفروع، ثم اربطها بالعلامة."
          />
        ) : (
          <div className="col" style={{ gap: 10 }}>
            <p className="hint">
              اختر الفروع التي تخدم هذه العلامة. يمكن للفرع الواحد أن يخدم أكثر من علامة.
            </p>
            {branches.map((branch) => {
              const checked = linkBranchIds.includes(branch.id);
              return (
                <label key={branch.id} className="check">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(event) => {
                      setLinkBranchIds((current) =>
                        event.target.checked
                          ? [...current, branch.id]
                          : current.filter((id) => id !== branch.id),
                      );
                    }}
                  />
                  <span>
                    {branch.name}
                    <span className="tiny muted"> ({branch.code})</span>
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </Modal>

      <OrgLifecycleDialog
        request={lifecycle}
        onClose={() => setLifecycle(null)}
        onConfirm={(reason, confirmation) => {
          if (!lifecycle) return Promise.resolve();
          return runLifecycle(lifecycle, reason, confirmation);
        }}
      />
    </div>
  );
}
