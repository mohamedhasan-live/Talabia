# KAYO HRMS: audit, architecture and build plan

Owner's master prompt, 2026-11-22. This file is the reference for the HR module: what exists, how it is built, the
schema, the phases, and the real completion per unit (updated after every phase).

## 1. Audit: what exists (2026-11-22)

| Area | Where | State |
|---|---|---|
| Platform | Electron desktop + web page (`src/daftar.html`, one page), Supabase (Postgres, RLS, RPC) | working |
| Structure | `private.talabia_orgs` (1 establishment), `private.talabia_brands` (4), branches in `public.daftar_branches` (11) | working |
| Accounts | `private.talabia_users` (7: role, role_id, scope establishment/brands/branches, branches, active, display_name), `private.talabia_roles` (5: perms json) | working |
| Permission checks | server: `private.pf_actor(token)`, `pf_can(actor, perm)`, `pf_in_scope(actor, est, branch)`, `pf_audit(...)`; page: `canP`, `amAdmin`, `accountsOn` | working |
| HR data | `private.hr_employees` (7 rows; one flat record: name, phone, email, nationality, id type/number, job title, department text, hire date, status, branch, user_id link), `hr_assignments` (0), `hr_contracts` (0) | partial |
| Documents | `private.doc_types` (18), `documents`, `document_versions`, `document_files` (0 rows each), storage with checksums | built, unused |
| Notifications / audit | `private.notifications`, `private.audit_log` (0 rows), generator `pf_generate_notifications` for expiring documents/contracts | built, unused |
| HR screens | inside the expiry tracker's page (`src/expiry/modules/platform-ui.js`, frame `expiry/index.html?hr=1`): employees list and form, contracts, documents, obligations, HR analytics, alerts | partial |
| Server API | `platform_hr_list/upsert/history`, `platform_contract_upsert`, `platform_doc_*`, `platform_obligations`, `platform_notifications`, `platform_file_*`, `platform_storage_stats` | working |
| Missing entirely | departments/positions as records, org tree, recruitment, attendance, shifts, leave, workflow engine, payroll, advances, performance, training, discipline/rewards, self-service portal, assets/custody, offboarding, localisation layer, HR settings centre, import/export | — |

Honest starting point: about 10% (employees and documents core exist; every operational HR process is missing).

## 2. Architecture (kept from the platform, not replaced)

- Data: new `private.hr_*` tables beside the existing ones; nothing renamed or dropped; the 7 employees are kept and
  extended (new columns are nullable, filled over time).
- Access: every read and write goes through `public.platform_hr_*` functions (security definer) that call `pf_actor`,
  check the permission (`pf_can`) and the scope (`pf_in_scope`: establishment / brand / branch / self) and write
  `pf_audit`. RLS stays on with no direct table access from the page. Pay data has its own permission (`hr.pay.view`,
  `hr.pay.edit`) and lives in its own table.
- Money: `numeric(14,2)` everywhere, rounding in the database, never floats; an approved payroll run is frozen (its
  lines keep a copy of every input) and changed only by a later adjustment.
- Workflow: one engine (`hr_requests` + `hr_request_steps` + `hr_flows`) used by leave, advances, attendance
  corrections, shift swaps, data changes, transfers and end of service; the approver is found from the structure
  (direct manager, branch manager, HR, finance, general manager) and flows are set in settings, not code.
- Localisation: a country layer (`hr_country_rules`, Saudi Arabia first) holding leave types, overtime rate, end of
  service rules, GOSI rates, weekend, holidays; rules are data, verified against the official text before use.
- Screens: a new section الموارد البشرية in the platform's own page and look (not the frame), each unit a screen
  registered in `MODULES`, reached by permission; the existing frame screens are moved over, then retired.
  1.7.450: the HRMS screens also work in the web build — `src/web/desktop-web.js` exposes `moduleRpc` through the
  signed-in account's `cloud.rpc`, so the same `platform_*` functions run with the same server-side checks. The old
  frame page (`expiry/index.html?hr=1`) stays desktop-only (`hrCan` still requires `moduleFn`).
- External links (Qiwa, Mudad, GOSI, banks / WPS, fingerprint devices): an integration layer with its settings and a
  clear "not connected" state; never shown as working without a real connection and a passing test.

## 3. Schema by phase (needs the owner's yes before it is created)

Phase 2, core: `hr_departments` (tree per establishment/brand/branch), `hr_positions` (titles, grade, skills),
`hr_employees` + columns (name en, photo, gender, birth date, marital status, address, emergency contact, passport,
work permit, insurance, manager_id, department_id, position_id, start date, contract kind, work type, probation end,
grade, level, extra branches), `hr_employee_pay` (basic, allowances, payment method, bank, IBAN; own permission),
`hr_status_log` (every status change with its approval), `hr_contracts` + columns (salary, allowances, hours, place,
probation, version, template), `hr_contract_templates`.
Phase 3, attendance: `hr_shifts`, `hr_schedules` (employee, date, shift, branch), `hr_punches` (in/out/break, source,
device, location), `hr_attendance_days` (computed day: scheduled, worked, late, early, overtime, absent, state,
approved_by), `hr_holidays`.
Phase 4, leave and workflow: `hr_leave_types`, `hr_leave_policies`, `hr_leave_balances`, `hr_leave_ledger`,
`hr_flows`, `hr_requests`, `hr_request_steps`, `hr_delegations`.
Phase 5, pay: `hr_pay_items`, `hr_payroll_runs`, `hr_payroll_lines`, `hr_payroll_line_items`, `hr_advances`,
`hr_advance_installments`, `hr_adjustments`.
Phase 6: `hr_reviews`, `hr_review_templates`, `hr_goals`, `hr_trainings`, `hr_training_enrolments`,
`hr_skills`, `hr_employee_skills`, `hr_jobs`, `hr_candidates`, `hr_interviews`.
Phase 7: `hr_assets`, `hr_asset_moves`, `hr_offboarding`, `hr_discipline`, `hr_rewards`.
Phase 9: `hr_country_rules`, `hr_settings`.

## 4. Completion by unit (tested functions only; 2026-11-22, after 1.7.428)

Percentages are my judgement of how much of what the master prompt asks for is built and tested, not a promise of
production readiness. "Later" items are listed so nothing is claimed that does not exist.

| Unit | Now | What works | Not yet (later / needs a decision) |
|---|---|---|---|
| Dashboard | 60% | headcount by state / branch / department / position, new hires, probation, contracts and papers ending, fixed pay (with permission); alerts and suggestions screens | charts over time |
| Employees and file | 90% | list, filters, one-page file (1.7.445), complete-files table for manager / start date / pay (1.7.429), automatic number, transfers, masked numbers, export (no ID / bank numbers), import from Excel / CSV with every row checked; the file now carries the person's whole working life in place — attendance 30 days, leave balances, requests, payslips, custody, cases, reviews and training (1.7.449), each from the function its own screen reads and only for whoever may open that screen | photo upload, bulk edit, the file's parts are not paged (last 3 payslips, last 10 attendance days) |
| Life cycle | 85% | ten states, allowed steps only, reasons, log and audit; hire from recruitment creates "new"; offboarding close sets resigned / terminated | — |
| Organisation | 75% | department tree, positions, managers, team chart from direct managers (1.7.433) | drag to reassign |
| Recruitment | 65% | jobs, candidates, six-stage board, interview needs a time, reasons for reject / withdraw, notes, hire from offer only (file as new), job closes when filled offer letter printed from a template (1.7.433) | careers page, CV upload |
| Attendance | 60% | punches, manual with reason, day computation (late, early, overtime, break, night shift), approval | devices / QR / GPS (needs a real integration) |
| Shifts | 60% | shifts, weekly grid, copy week, overlap refused | monthly view, swaps |
| Leave | 80% | types as data, ledger balances, working-day requests, balance and overlap checks, year close (1.7.432): preview, carry up to each type's cap, the rest expires, once per year | encashment at exit is in the end-of-service estimate only |
| Requests and approvals | 70% | one engine, 9 kinds, flows, delegation, escalation flag | parallel steps, email |
| Payroll | 65% | monthly runs per establishment / branch, lines from approved data, payslip print, approve by another person, paid settles installments, bank CSV, journal CSV | official WPS file (needs approved bank integration), GOSI enabled only after its rates are checked |
| Advances and loans | 70% | from an approved request, installments with rounding on the last, early settlement with a note | rescheduling |
| One-off items, rewards, penalties | 70% | pending until a second person approves; a penalty only after the employee's reply or an investigation | — |
| Contracts | 65% | native screen (1.7.430): drafts edited, one running contract per employee, renew as a new version, end with a reason, ending-soon filter, establishment templates with {{fields}} printed / saved as PDF; a short starter template marked for legal review | e-signature, attachments |
| Documents | 70% | native register (1.7.431) over the existing store: all employee documents, expired / 30 / 60 days / without a file, add, edit (keeps renewal date), renew keeping the old version, version history | upload from the new screen (the encrypted offline upload stays in المستندات والعقود) |
| Performance | 60% | cycles with fixed criteria, self then manager then acknowledgement, goals with target / actual, nobody rates himself | 360°, calibration |
| Training and skills | 60% | programmes, enrolment, completion with expiry, skill added on completion, skills matrix, expiring certificates | budget tracking |
| Discipline and rewards | 65% | cases, employee reply, decision by another person, money only through payroll approval | policy catalogue |
| Assets and custody | 75% | register, give / take back, damaged / lost with a note, history | QR labels |
| Offboarding | 70% | checklist, custody and advances checked, end-of-service estimate from dated rules (resignation share), leave balance, approval by another person, close changes state | account deactivation is a checklist line done by a person |
| Employee portal (بوابتي) | 75% | own file, month summary (days, hours, overtime, short, score) and today's punch warning (1.7.434), balances, requests, payslips (approved / paid), custody, cases, reviews, trainings, last 14 days self punch in / out / break at the current time (1.7.433) | location check (needs a decision) |
| Manager view (فريقي) | 55% | direct reports, today's shift and attendance, what waits for his decision, reviews to do | team calendar |
| Reports | 55% | headcount, movement and turnover, attendance, leave, payroll cost, overtime; CSV export | saved reports, charts |
| Alerts and suggestions | 60% | computed now from the records; suggestions say what was seen, why and what a person might do; nothing acts by itself | a language-model assistant (needs the owner's decision on sending employee data to an AI provider) |
| Audit | 70% | every HR action logged with actor; viewer with names; sensitive fields removed filters by employee / actor and action (1.7.433) | — |
| Settings and country rules | 60% | leave types, flows, attendance rules, holidays, dated country rules with source and verified flag | — |
| Saudi localisation | 40% | rules as data (overtime, absence, end of service with resignation tiers, GOSI disabled), all marked unverified | legal review of every rule against the official text |
## 5. Tests

- Database (in a transaction, rolled back, as the owner): department and position created and refused when duplicated;
  a birth date in the future refused; employee number E1001 generated; basic 4000.555 kept as 4000.56; a bad IBAN
  refused, a good one stored without spaces; a step not allowed (active to candidate) refused; the dashboard reads the
  real 7 employees (4 active, 3 suspended, 5 branches). Direct table reads as a signed-in account are refused.
- Attendance (database, rolled back): morning shift 9 to 5 with an hour's break, in 9:25 out 18:40: late 25, overtime 75. Night shift 22:00 to 06:00: the 06:05 out counts for the night's day, not the next (first run showed the mistake, fixed with the neighbour-day window). An unpunched break is taken off. A duplicate punch, a manual punch without a reason, and a punch on an approved day are refused.
- Leave and approvals (database, rolled back): 10 Saudi leave types created once (a second press adds none); a request without balance refused; the year's grant once (42 lines, then 0); a 3-day request pending; an overlapping one refused; reject without reason refused; approval (manager step skipped: no manager with an account) leaves 21 to 18; cancel brings 21 back; an advance stops at the HR step.
- Page: `tools/test-hrms.js` (stand-in server): tiles, list, the file's tabs, a save sends the whole record (nothing
  cleared), allowed steps only, no pay tab without pay, the tree; the file's second half (1.7.449) draws attendance,
  balances, requests, payslips, custody, cases, reviews and training from the same functions their screens use, shows
  only the person's own rows, and hides payslips from whoever may not see pay.
- Payroll (database, rolled back): basic 6000 + housing 1500 + transport 500, one approved absence day 200, 4 h overtime 150, advance 1000 in 3 (333.33, 333.33, 333.34), approved bonus 300 → net 7916.67; a pending item stays out; the same person is not paid in a branch run and an establishment run; an approved run cannot be recomputed; paid settles the installment.
- Assets, cases, offboarding (database, rolled back): an asset cannot be given twice; a damaged return needs a note and goes to repair; offboarding refuses approval before custody, advances and settlement; resignation after 7.01 years on 8000 → 24,044.94 (two thirds); close sets resigned; a money penalty is refused before the reply or an investigation and then goes to payroll as pending; a warning cannot carry money.
- Recruitment, performance, training (database, rolled back): skipping to offer refused; an interview without a time refused; hire before offer refused; hire creates a new employee in the job's branch and closes the job; a cycle without criteria cannot open; opening created 8 reviews; partial or out-of-range scores refused; a person cannot rate himself; completion sets expiry 12 months on and adds the skill at level 2.
- Portal, alerts, reports, audit, suggestions (database, rolled back): each function answers for the owner; a report over 400 days refused; suggestions show the real gaps (7 employees without basic pay, 7 without a direct manager).
- Page: `tools/test-hrms.js` covers every screen against a stand-in server (36+ checks), and the app's regression tests (platform, roles, section bar, screens, home, readings) and the order comparison stay at zero failures and zero differences.
