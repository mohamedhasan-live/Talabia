import { useMemo, useState } from 'react';
import type { Membership } from '@/domain/types';

type SupervisionMemberPickerProps = {
  label: string;
  members: Membership[];
  memberNames: ReadonlyMap<string, string>;
  memberRoleIds: ReadonlyMap<string, readonly string[]>;
  roleNames: ReadonlyMap<string, string>;
  value: string[];
  onChange: (value: string[]) => void;
  hint: string;
  emptyMessage: string;
  allowedIds?: ReadonlySet<string>;
  excludedIds?: ReadonlySet<string>;
};

function normalize(value: string): string {
  return value
    .toLocaleLowerCase('ar')
    .normalize('NFKD')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .trim();
}

export function SupervisionMemberPicker({
  label,
  members,
  memberNames,
  memberRoleIds,
  roleNames,
  value,
  onChange,
  hint,
  emptyMessage,
  allowedIds,
  excludedIds,
}: SupervisionMemberPickerProps) {
  const [query, setQuery] = useState('');
  const selected = value
    .map((id) => members.find((member) => member.id === id))
    .filter((member): member is Membership => Boolean(member));
  const search = normalize(query);
  const results = useMemo(() => {
    const tokens = search.split(/\s+/).filter(Boolean);
    return members
      .filter((member) => !value.includes(member.id))
      .filter((member) => !excludedIds?.has(member.id))
      .filter((member) => !allowedIds || allowedIds.has(member.id))
      .map((member) => {
        const name = memberNames.get(member.id) ?? member.id.slice(0, 8);
        const roles = (memberRoleIds.get(member.id) ?? []).map((id) => roleNames.get(id)).filter(Boolean) as string[];
        const details = [member.jobTitle, ...roles, member.isCompanyOwner ? 'مالك المنشأة' : ''].filter(Boolean);
        return { member, name, roles, haystack: normalize([name, ...details].join(' ')) };
      })
      .filter((item) => tokens.every((token) => item.haystack.includes(token)))
      .slice(0, 60);
  }, [allowedIds, excludedIds, memberNames, memberRoleIds, members, roleNames, search, value]);

  function toggle(id: string) {
    onChange(value.includes(id) ? value.filter((entry) => entry !== id) : [...value, id]);
    setQuery('');
  }

  return (
    <div className="supervision-picker">
      <div className="supervision-picker-heading">
        <span className="label">{label}</span>
        <span className="supervision-picker-count">{value.length} محدد</span>
      </div>

      {selected.length > 0 ? (
        <div className="supervision-picker-tags" aria-label={`${label} المحددون`}>
          {selected.map((member) => {
            const name = memberNames.get(member.id) ?? member.id.slice(0, 8);
            const roleLabels = (memberRoleIds.get(member.id) ?? []).map((id) => roleNames.get(id)).filter(Boolean);
            const subtitle = member.jobTitle || roleLabels.join(' / ') || (member.isCompanyOwner ? 'مالك المنشأة' : '');
            return (
              <span className="supervision-person-tag" key={member.id}>
                <span className="supervision-person-tag-copy">
                  <span className="supervision-person-tag-name">{name}</span>
                  {subtitle ? <span className="supervision-person-tag-subtitle">{subtitle}</span> : null}
                </span>
                <button
                  type="button"
                  className="supervision-person-tag-remove"
                  aria-label={`إزالة ${name} من ${label}`}
                  onClick={() => toggle(member.id)}
                >
                  ×
                </button>
              </span>
            );
          })}
        </div>
      ) : (
        <div className="supervision-picker-empty">لم تتم إضافة أي شخص بعد</div>
      )}

      <div className="supervision-picker-search">
        <span className="supervision-picker-search-icon" aria-hidden="true">⌕</span>
        <input
          className="input"
          type="search"
          role="searchbox"
          aria-label={`البحث في ${label}`}
          placeholder="ابحث بالاسم أو المسمى الوظيفي…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {query ? (
          <button type="button" className="supervision-picker-clear" aria-label="مسح البحث" onClick={() => setQuery('')}>
            ×
          </button>
        ) : null}
      </div>

      <div className="supervision-picker-results" role="listbox" aria-label={`نتائج ${label}`} aria-multiselectable="true">
        {results.map(({ member, name, roles }) => {
          const details = member.jobTitle || (roles.length ? roles.join(' · ') : member.isCompanyOwner ? 'مالك المنشأة' : 'عضو');
          return (
            <button
              key={member.id}
              type="button"
              role="option"
              aria-selected="false"
              className="supervision-picker-option"
              onClick={() => toggle(member.id)}
            >
              <span className="supervision-picker-avatar" aria-hidden="true">{name.trim().slice(0, 1)}</span>
              <span className="supervision-picker-person">
                <span className="supervision-picker-name">{name}</span>
                <span className="supervision-picker-details">{details}</span>
              </span>
              {roles.length > 0 ? (
                <span className="supervision-picker-role-tags">
                  {roles.slice(0, 2).map((role) => <span className="supervision-role-tag" key={role}>{role}</span>)}
                  {roles.length > 2 ? <span className="supervision-role-tag">+{roles.length - 2}</span> : null}
                </span>
              ) : null}
              <span className="supervision-picker-add" aria-hidden="true">＋</span>
            </button>
          );
        })}
        {results.length === 0 ? <div className="supervision-picker-no-results">{emptyMessage}</div> : null}
      </div>
      <p className="hint supervision-picker-hint">{hint}</p>
    </div>
  );
}
