import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Brand, Branch, Membership, TaskCategory } from '@/domain/types';
import { useAuth } from './auth';
import { useLanguage, getLocalizedText, getEntityTranslation } from '@/app/i18n';
import { listBrands, listBranches, listCategories, listMembershipDirectory } from '@/services/org-service';

export interface OrgLookups {
  branches: Branch[];
  brands: Brand[];
  categories: TaskCategory[];
  members: Membership[];
  memberNames: Map<string, string>;
  memberAvatars: Map<string, string>;
  branchNames: Map<string, string>;
  brandNames: Map<string, string>;
  categoryNames: Map<string, string>;
  loading: boolean;
  reload: () => Promise<void>;
}

interface CachedLookupsData {
  branches: Branch[];
  brands: Brand[];
  categories: TaskCategory[];
  members: Membership[];
  memberNames: Map<string, string>;
  memberAvatars: Map<string, string>;
  branchNames: Map<string, string>;
  brandNames: Map<string, string>;
  categoryNames: Map<string, string>;
  fetchedAt: number;
}

const lookupsCache = new Map<string, CachedLookupsData>();
const lookupsInFlight = new Map<string, Promise<CachedLookupsData>>();

export async function fetchOrgLookupsData(gateway: any, companyId: string): Promise<CachedLookupsData> {
  const inFlight = lookupsInFlight.get(companyId);
  if (inFlight) return inFlight;

  const promise = (async () => {
    try {
      const [nextBrands, nextBranches, nextCategories, directory, profiles, directProfiles] = await Promise.all([
        listBrands(gateway, companyId).catch(() => []),
        listBranches(gateway, companyId).catch(() => []),
        listCategories(gateway, companyId).catch(() => []),
        listMembershipDirectory(gateway, companyId).catch(() => []),
        gateway.commands.listCompanyProfiles({ companyId }).catch(() => []),
        gateway.table('membership_profiles').list({ filter: { companyId: { op: 'eq', value: companyId } } }).catch(() => []),
      ]);
      const memberNames = new Map<string, string>();
      const memberAvatars = new Map<string, string>();

      // 1. التعبئة المباشرة من قائمة profiles للمنظومة (متاحة لكافة الرتب بما فيها العمال عبر RPC)
      for (const p of (profiles as any[])) {
        if (p.membershipId && p.fullName) memberNames.set(p.membershipId, p.fullName);
        if (p.userId && p.fullName) memberNames.set(p.userId, p.fullName);
        if (p.membershipId && p.avatarDataUrl) memberAvatars.set(p.membershipId, p.avatarDataUrl);
        if (p.userId && p.avatarDataUrl) memberAvatars.set(p.userId, p.avatarDataUrl);
      }

      for (const p of (directProfiles as any[])) {
        if (p.membershipId && p.fullName) memberNames.set(p.membershipId, p.fullName);
        if (p.userId && p.fullName) memberNames.set(p.userId, p.fullName);
        if (p.membershipId && p.avatarDataUrl) memberAvatars.set(p.membershipId, p.avatarDataUrl);
        if (p.userId && p.avatarDataUrl) memberAvatars.set(p.userId, p.avatarDataUrl);
      }

      // 2. تحديث وتطعيم البيانات من دليل العضويات للمشرفين والإداريين
      const profileByUser = new Map((profiles as any[]).map((profile) => [profile.userId, profile]));
      for (const entry of directory) {
        const profile = profileByUser.get(entry.membership.userId);
        const name = profile?.fullName || entry.profile?.fullName || memberNames.get(entry.membership.id) || entry.profile?.email || entry.membership.id.slice(0, 8);
        if (name) {
          memberNames.set(entry.membership.id, name);
          if (entry.membership.userId) memberNames.set(entry.membership.userId, name);
        }
        const avatar = profile?.avatarDataUrl || entry.profile?.avatarDataUrl || memberAvatars.get(entry.membership.id);
        if (avatar) {
          memberAvatars.set(entry.membership.id, avatar);
          if (entry.membership.userId) memberAvatars.set(entry.membership.userId, avatar);
        }
      }

      const cached: CachedLookupsData = {
        branches: nextBranches,
        brands: nextBrands,
        categories: nextCategories,
        members: directory.map((entry) => entry.membership),
        memberNames,
        memberAvatars,
        branchNames: new Map(nextBranches.map((branch) => [
          branch.id,
          getLocalizedText(branch.name, (branch as any).nameEn || (branch.settings as any)?.nameEn, undefined, branch.id),
        ])),
        brandNames: new Map(nextBrands.map((brand) => [
          brand.id,
          getLocalizedText(brand.name, (brand as any).nameEn || (brand.settings as any)?.nameEn, undefined, brand.id),
        ])),
        categoryNames: new Map(nextCategories.map((category) => [
          category.id,
          getLocalizedText(category.name, (category as any).nameEn, undefined, category.id),
        ])),
        fetchedAt: Date.now(),
      };
      lookupsCache.set(companyId, cached);
      return cached;
    } finally {
      lookupsInFlight.delete(companyId);
    }
  })();

  lookupsInFlight.set(companyId, promise);
  return promise;
}

export function invalidateOrgLookups(companyId?: string) {
  if (companyId) {
    lookupsCache.delete(companyId);
  } else {
    lookupsCache.clear();
  }
}

export function preloadOrgLookups(gateway: any, companyId: string) {
  if (!companyId) return;
  void fetchOrgLookupsData(gateway, companyId);
}

/** بيانات مرجعية مشتركة للواجهة (فروع/علامات/فئات/أعضاء) داخل الشركة النشطة. */
export function useOrgLookups(): OrgLookups {
  const { gateway, snapshot } = useAuth();
  const companyId = snapshot?.activeCompanyId ?? null;

  const [data, setData] = useState<CachedLookupsData>(() => {
    if (companyId && lookupsCache.has(companyId)) {
      return lookupsCache.get(companyId)!;
    }
    return {
      branches: [],
      brands: [],
      categories: [],
      members: [],
      memberNames: new Map(),
      memberAvatars: new Map(),
      branchNames: new Map(),
      brandNames: new Map(),
      categoryNames: new Map(),
      fetchedAt: 0,
    };
  });

  const [loading, setLoading] = useState<boolean>(() => {
    return Boolean(companyId && !lookupsCache.has(companyId));
  });

  const reload = useCallback(async () => {
    if (!companyId) return;
    if (!lookupsCache.has(companyId)) {
      setLoading(true);
    }
    try {
      const fresh = await fetchOrgLookupsData(gateway, companyId);
      setData(fresh);
    } catch {
      // الصفحة تعرض حالة فارغة أو تحتفظ بالبيانات السابقة
    } finally {
      setLoading(false);
    }
  }, [companyId, gateway]);

  useEffect(() => {
    if (!companyId) return;
    const cached = lookupsCache.get(companyId);
    if (cached) {
      setData(cached);
      // Revalidate in background if older than 45 seconds (SWR)
      if (Date.now() - cached.fetchedAt > 45000) {
        void fetchOrgLookupsData(gateway, companyId).then((fresh) => {
          setData(fresh);
        });
      }
    } else {
      void reload();
    }
  }, [companyId, gateway, reload]);

  const { language } = useLanguage();

  const localizedBranchNames = useMemo(
    () => new Map(data.branches.map((b) => [b.id, getLocalizedText(b.name, (b as any).nameEn || (b.settings as any)?.nameEn, language, b.id)])),
    [data.branches, language]
  );
  const localizedBrandNames = useMemo(
    () => new Map(data.brands.map((b) => [b.id, getLocalizedText(b.name, (b as any).nameEn || (b.settings as any)?.nameEn, language, b.id)])),
    [data.brands, language]
  );
  const localizedCategoryNames = useMemo(
    () => new Map(data.categories.map((c) => [c.id, getLocalizedText(c.name, (c as any).nameEn, language, c.id)])),
    [data.categories, language]
  );
  const localizedMemberNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const [id, name] of data.memberNames) {
      map.set(id, getLocalizedText(name, getEntityTranslation(id), language, id));
    }
    return map;
  }, [data.memberNames, language]);

  return useMemo(
    () => ({
      branches: data.branches,
      brands: data.brands,
      categories: data.categories,
      members: data.members,
      memberNames: localizedMemberNames,
      memberAvatars: data.memberAvatars,
      branchNames: localizedBranchNames,
      brandNames: localizedBrandNames,
      categoryNames: localizedCategoryNames,
      loading,
      reload,
    }),
    [data, localizedMemberNames, localizedBranchNames, localizedBrandNames, localizedCategoryNames, loading, reload],
  );
}
