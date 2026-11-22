'use strict';
/*
 * Taskflow's real data (its own JSON backup) → supabase-taskflow-data.sql, for the owner to paste in the Talabia project.
 *   node tools/make-taskflow-data.js import/taskflow-backup-….json
 * Talabia's side is looked up by meaning, never by a guessed id: the company, brands and branches the tasks link made
 * from Talabia, categories by key, the owner's membership. People: the backup names each by an internal id only, so
 * only the owner (he appears in it) is placed; a task's other people are left out and the owner assigns them again.
 * Recurring tasks come over switched off, so none starts making tasks with nobody to do them.
 * Read only on Taskflow's side; on Talabia's side it only adds (ids kept, so running it twice adds nothing).
 */
const fs = require('fs'), path = require('path');
const src = process.argv[2];
if (!src) { console.error('usage: node tools/make-taskflow-data.js <backup.json>'); process.exit(1); }
const B = JSON.parse(fs.readFileSync(src, 'utf8').replace(/^﻿/, ''));
const D = B.data;

const q = (v) => v == null ? 'null' : "'" + String(v).replace(/'/g, "''") + "'";
const qj = (v) => v == null ? 'null' : q(JSON.stringify(v)) + '::jsonb';
const qb = (v) => v ? 'true' : 'false';

// the owner: every membership the chat shows as Mohamed Hasan, and the company owner
const ownerM = new Set(D.memberships.filter(m => m.isCompanyOwner).map(m => m.id));
D.chatMessages.forEach(m => { if (D.memberships.some(x => x.id === m.senderMembershipId && x.isCompanyOwner) || ownerM.has(m.senderMembershipId)) ownerM.add(m.senderMembershipId); });
const owners = D.chatMessages.filter(m => ownerM.has(m.senderMembershipId)).map(m => m.senderName);
D.chatMessages.forEach(m => { if (owners.includes(m.senderName)) ownerM.add(m.senderMembershipId); });

const brandKey = (id) => { const b = D.brands.find(x => x.id === id); if (!b) return null; const s = (b.name + ' ' + b.code).toUpperCase(); return /CHEZZZ|تشيززز/.test(s) ? 'chezzz' : /CANEL|كانوليه/.test(s) ? 'caneles' : null; };
const branchName = (id) => { const b = D.branches.find(x => x.id === id); return b ? b.name.replace(/\s+[A-Za-z][A-Za-z -]*$/, '').trim() : null; };
const catKey = (id) => { const c = D.categories.find(x => x.id === id); return c ? c.key : 'work'; };

const BR = (id) => id ? `(select id from public.branches where company_id = v_company and name = ${q(branchName(id))} limit 1)` : 'null';
const BD = (id) => { const k = id && brandKey(id); return k ? `private.tf_uuid('brand:${k}')` : 'null'; };
const CT = (id) => `(select id from public.task_categories where company_id = v_company and key = ${q(catKey(id))} limit 1)`;
const M = (id) => id && ownerM.has(id) ? 'v_owner_m' : 'null';
const MC = (id) => 'v_owner_m';   // a creator is required: the owner
const scope = (s) => {
  s = s || {};
  const o = Object.assign({}, s);
  const parts = [];
  o.membershipIds = (s.membershipIds || []).filter(x => ownerM.has(x));
  delete o.brandIds; delete o.branchIds;
  const bIds = (s.brandIds || []).map(BD).filter(x => x !== 'null');
  const brIds = (s.branchIds || []).map(BR).filter(x => x !== 'null');
  // membershipIds of the owner become the owner's Talabia membership at run time
  const mem = o.membershipIds.length ? `jsonb_build_array(v_owner_m)` : `'[]'::jsonb`;
  delete o.membershipIds;
  return `(${qj(o)} || jsonb_build_object('brandIds', ${bIds.length ? `jsonb_build_array(${bIds.join(',')})` : "'[]'::jsonb"}, 'branchIds', ${brIds.length ? `jsonb_build_array(${brIds.join(',')})` : "'[]'::jsonb"}, 'membershipIds', ${mem}))`;
};

const out = [];
out.push(`-- Taskflow's own data, moved into Talabia's task module (made by tools/make-taskflow-data.js from ${path.basename(src)}).`);
out.push(`-- Paste into Supabase > SQL Editor of the TALABIA project and Run. It only adds; running it again adds nothing.`);
out.push(`-- ${D.tasks.length} tasks, ${D.templates.length} recurring tasks (switched off: turn on after choosing their people).`);
out.push('begin;');
out.push('do $$');
out.push('declare v_company uuid := private.tf_uuid(\'company\'); v_owner_m uuid; v_owner uuid;');
out.push('begin');
out.push('  select id, user_id into v_owner_m, v_owner from public.memberships where company_id = v_company and is_company_owner order by created_at limit 1;');
out.push("  if v_owner_m is null then raise exception 'the tasks module has no owner yet: run supabase-taskflow-bridge.sql first'; end if;");
for (const t of D.templates) {
  const st = t.status === 'active' ? 'disabled' : t.status;
  out.push(`  insert into public.task_templates (id, company_id, brand_id, branch_id, category_id, title, description, instructions, task_type, priority, recurrence, start_date, start_time, duration_minutes, time_zone, assignment_mode, completion_rule, assignee_scope, requires_proof, requires_approval, approver_membership_id, is_personal, visibility, status, generated_through, created_by_membership_id, created_at, updated_at, deleted_at, created_by_user_id)
  values (${q(t.id)}, v_company, ${BD(t.brandId)}, ${BR(t.branchId)}, ${CT(t.categoryId)}, ${q(t.title)}, ${q(t.description)}, ${q(t.instructions)}, ${q(t.taskType)}, ${q(t.priority)}, ${qj(t.recurrence)}, ${q(t.startDate)}, ${q(t.startTime)}, ${t.durationMinutes | 0}, ${q(t.timeZone)}, ${q(t.assignmentMode)}, ${q(t.completionRule)}, ${scope(t.assigneeScope)}, ${qb(t.requiresProof)}, ${qb(t.requiresApproval)}, ${M(t.approverMembershipId)}, ${qb(t.isPersonal)}, ${q(t.visibility)}, ${q(st)}, ${q(t.generatedThrough)}, ${MC(t.createdByMembershipId)}, ${q(t.createdAt)}, ${q(t.updatedAt)}, ${q(t.deletedAt)}, v_owner)
  on conflict (id) do nothing;`);
}
for (const t of D.tasks) {
  out.push(`  insert into public.tasks (id, company_id, brand_id, branch_id, category_id, template_id, occurrence_key, title, description, instructions, task_type, priority, status, approval_state, assignment_mode, completion_rule, requires_proof, requires_approval, approver_membership_id, created_by_membership_id, is_personal, visibility, assignee_scope, start_at, due_at, completed_at, approved_at, approved_by_membership_id, returned_at, returned_by_membership_id, returned_reason, cancelled_at, cancelled_by_membership_id, local_date, time_zone, version, created_at, updated_at, deleted_at, created_by_user_id)
  values (${q(t.id)}, v_company, ${BD(t.brandId)}, ${BR(t.branchId)}, ${CT(t.categoryId)}, ${t.templateId && D.templates.some(x => x.id === t.templateId) ? q(t.templateId) : 'null'}, ${q(t.occurrenceKey)}, ${q(t.title)}, ${q(t.description)}, ${q(t.instructions)}, ${q(t.taskType)}, ${q(t.priority)}, ${q(t.status)}, ${q(t.approvalState)}, ${q(t.assignmentMode)}, ${q(t.completionRule)}, ${qb(t.requiresProof)}, ${qb(t.requiresApproval)}, ${M(t.approverMembershipId)}, ${MC(t.createdByMembershipId)}, ${qb(t.isPersonal)}, ${q(t.visibility)}, ${scope(t.assigneeScope)}, ${q(t.startAt)}, ${q(t.dueAt)}, ${q(t.completedAt)}, ${q(t.approvedAt)}, ${M(t.approvedByMembershipId)}, ${q(t.returnedAt)}, ${M(t.returnedByMembershipId)}, ${q(t.returnedReason)}, ${q(t.cancelledAt)}, ${M(t.cancelledByMembershipId)}, ${q(t.localDate)}, ${q(t.timeZone)}, ${t.version | 0}, ${q(t.createdAt)}, ${q(t.updatedAt)}, ${q(t.deletedAt)}, v_owner)
  on conflict (id) do nothing;`);
}
out.push('end $$;');
out.push('commit;');
out.push('');
out.push('-- What it did:');
out.push("select (select count(*) from public.tasks) tasks, (select count(*) from public.tasks where status in ('scheduled','pending','in_progress')) open_tasks, (select count(*) from public.task_templates) recurring;");
const file = path.join(__dirname, '..', 'supabase-taskflow-data.sql');
fs.writeFileSync(file, out.join('\n') + '\n', 'utf8');
console.log('wrote ' + file + ' (' + D.tasks.length + ' tasks, ' + D.templates.length + ' recurring; owner memberships ' + ownerM.size + ')');
