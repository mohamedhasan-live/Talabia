-- Read only: nothing in the Taskflow project changes.
-- Run it in the Taskflow project's SQL Editor (Supabase), then download the result (Export / Download, JSON or CSV)
-- and save it in this folder as taskflow-extra.json (or .csv).
select json_build_object(
  'members', (select coalesce(json_agg(json_build_object(
      'membershipId', m.id, 'userId', m.user_id, 'email', coalesce(p.email, u.email), 'name', p.full_name, 'phone', p.phone,
      'roles', (select coalesce(json_agg(r.key), '[]'::json) from public.membership_roles mr join public.roles r on r.id = mr.role_id where mr.membership_id = m.id)
    )), '[]'::json) from public.memberships m left join public.profiles p on p.id = m.user_id left join auth.users u on u.id = m.user_id),
  'taskAssignees', (select coalesce(json_agg(a), '[]'::json) from public.task_assignees a),
  'taskSteps', (select coalesce(json_agg(s), '[]'::json) from public.task_steps s),
  'templateAssignees', (select coalesce(json_agg(t), '[]'::json) from public.task_template_assignees t)
) as taskflow_extra;
