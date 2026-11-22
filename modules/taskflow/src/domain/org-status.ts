import type { Brand, Branch, Company, Membership } from './types';

export type OrgAvailability = 'active' | 'suspended' | 'deleted' | 'parent_unavailable';

export function companyAvailability(company: Company | null | undefined): OrgAvailability {
  if (!company) return 'parent_unavailable';
  if (company.deletedAt) return 'deleted';
  if (company.status !== 'active') return 'suspended';
  return 'active';
}

export function brandAvailability(
  brand: Brand | null | undefined,
  company: Company | null | undefined,
): OrgAvailability {
  if (!brand) return 'parent_unavailable';
  if (brand.deletedAt) return 'deleted';
  if (brand.status !== 'active') return 'suspended';
  if (companyAvailability(company) !== 'active') return 'parent_unavailable';
  return 'active';
}

export function branchAvailability(
  branch: Branch | null | undefined,
  company: Company | null | undefined,
  brand: Brand | null | undefined,
): OrgAvailability {
  if (!branch) return 'parent_unavailable';
  if (branch.deletedAt) return 'deleted';
  if (branch.status !== 'active') return 'suspended';
  if (companyAvailability(company) !== 'active') return 'parent_unavailable';
  if (branch.brandId && brandAvailability(brand, company) !== 'active') {
    return 'parent_unavailable';
  }
  return 'active';
}

export function membershipAvailability(
  membership: Membership | null | undefined,
  company: Company | null | undefined,
): OrgAvailability {
  if (!membership) return 'parent_unavailable';
  if (membership.deletedAt) return 'deleted';
  if (membership.status === 'suspended') return 'suspended';
  if (membership.status !== 'active') return 'suspended';
  if (companyAvailability(company) !== 'active') return 'parent_unavailable';
  return 'active';
}

export function availabilityLabel(value: OrgAvailability): string {
  switch (value) {
    case 'active':
      return 'نشط';
    case 'suspended':
      return 'موقوف';
    case 'deleted':
      return 'محذوف';
    case 'parent_unavailable':
      return 'غير متاح بسبب العنصر الأب';
  }
}

export function availabilityTone(
  value: OrgAvailability,
): 'success' | 'warning' | 'danger' | 'muted' {
  switch (value) {
    case 'active':
      return 'success';
    case 'suspended':
      return 'warning';
    case 'deleted':
      return 'danger';
    case 'parent_unavailable':
      return 'muted';
  }
}

export function membershipStatusLabel(membership: Membership): string {
  if (membership.deletedAt) return 'محذوف';
  switch (membership.status) {
    case 'active':
      return 'نشط';
    case 'suspended':
      return 'موقوف';
    case 'invited':
      return 'مدعو';
    case 'ended':
      return 'منتهي';
    default:
      return membership.status;
  }
}
