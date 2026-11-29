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
## 4a. The map (owner, 2026-11-27/28: "a right architecture for HR") — every HR screen has one place

The picture for the owner: `reports/HR-ARCHITECTURE.html` (rendered to `.png` by `tools/render-html.js`).

**How HR sits on the app.** KAYO account (the only sign-in) → role and permissions (Administration → roles; the
`hr.*` keys are granted there) → scope (establishment → brand → branch; the server limits every read and write to the
account's branches) → person (one identity per human, Administration → people; the login is optional and linked) →
employee (the HR record, linked to the person; kept after leaving, the login is stopped from Administration only) →
the HR units, all through the `platform_hr_*` functions that check and write the audit. Security is the server's; the
page only hides what an account may not open.

**The eleven places, then بوابتي** (`HR_PLACES` in src/daftar.html — one list read by the side menu, the section
panel, the HR front page and the path; a place of several screens shows them as tabs on top, `hrPlaceBar`):

| # | Place | Tabs (route) | Opened by |
|---|---|---|---|
| 1 | الرئيسية | نظرة عامة (hrhome), التحليلات (hrdash), التنبيهات (hralerts) | hr.view |
| 2 | الموظفون | الموظفون (hremps, the file inside it); إكمال الملفات (hrfill) from the list's filter | hr.view, hr.edit, hr.status, hr.sensitive |
| 3 | الهيكل | الإدارات والمسميات (hrorg), مخطط الفريق (hrchart) | hr.view, hr.org |
| 4 | الحضور والوقت | الحضور (hratt), الورديات (hrsched), الإجازات (hrleave) | hr.att.view/edit/approve, hr.leave.edit |
| 5 | الطلبات والموافقات | الطلبات (hrreq) | hr.view, hr.self, hr.req.onbehalf |
| 6 | العقود والمستندات | العقود (hrcontracts), مستندات الموظفين (hrdocs), مستندات الفروع والمنشأة (hr, the old frame, desktop) | hr.view, hr.edit, docs.* |
| 7 | الرواتب | مسيرات الرواتب (hrpay), العهد (hrassets), إنهاء الخدمة (hroff) | hr.pay.*, hr.assets, hr.offboard |
| 8 | التوظيف | hrrecruit | hr.recruit |
| 9 | الأداء والتدريب والمخالفات | الأداء (hrperf), التدريب (hrtrain), المخالفات والمكافآت (hrcases) | hr.perf, hr.training, hr.cases |
| 10 | التقارير | hrreports | hr.reports |
| 11 | الإعدادات | الإعدادات (hrset), سجل التدقيق (hraudit) | hr.settings, hr.audit |
| — | بوابتي (the employee) | بوابتي (hrme), فريقي (hrteam) | hr.self |

**Merged (no data moved or deleted):** the dashboard and the alerts are tabs of the front page, whose "ما ينتظرك" is
the one place for tasks; فريقي / الملفات الناقصة / الموقوفون are filters of the one employees list; the expiries are the
"تنتهي قريباً" filter of contracts and documents; the audit log is a tab of the settings. The old frame page opens on its
branch and establishment documents only (`only=docs`): its own employees list (the same records as الموظفون) is not
shown; a document's files are added and opened in مستندات الموظفين (`hrUpload` / `hrOpenFile`: platform_file_begin,
the doc-files signed link, platform_file_finish; the hash checked on opening).

**The owner's five additions (2026-11-28).** Each account lands on its screen (`hrLanding`: HR on the front page, a
manager on فريقي, an employee on بوابتي, read from the permissions it holds); one approvals box for every kind of request
(بانتظار موافقتي as cards, approve in one press, reject with its reason, several approved together, one server call
each); one quick search above HR (`hrQSFind`: an employee, a screen, a request; Ctrl+K); the employee's journey in his
file (`hrFJourney`: hiring, probation, at work, end of service, each with its tasks read from the records and the
recorded events in their stage); alerts to whoever acts on them, once (by permission per kind, duplicates dropped).
The layers and the journey are drawn in `reports/HR-ARCHITECTURE-2.png`.

**Rules.** One place per function; the path above every screen is the only way back (no back buttons, no context
bar); a card or row with nothing in it is not drawn (one line with the next step instead); a title says what its number
is made of ("7 موظفين: 4 نشط و3 موقوف"), the same number everywhere; an employee with no branch is "الإدارة العامة";
screens are tried on owner-like data (`shot-hr.js --sparse`) before a release. A new HR screen goes into one place of
`HR_PLACES`, never beside them.

## 4b. Look and use (owner, 2026-11-27: upgrade the existing section, keep its structure)

Same screens, routes, server functions and permissions; only the page code changed.
- 1.7.451: one look for every HR screen (`#view.hrView`, set in render for HR tabs): page header, tables (one row
  height, header band, no wrapping), figures, tabs, filter chips, loading skeleton, error and empty states
  (`hrmState`). Dashboard redrawn from the dashboard function and the employees list only. Fixed: the old dashboard drew
  the branch and department bars twice; the HR home's alerts tile had no counter behind it and its total counted
  archived people; the file showed raw codes (fixed, active, assigned); retry worked on three screens only.
- 1.7.452: dashboard icons, today's attendance ring, urgent tasks with counts, latest actions (audit), last update and
  refresh. Employee file: fixed header and tabs (every section still in the page, hidden when not chosen; this replaces
  1.7.445's single page at the owner's newer request). Team chart drawn as a tree with lines, fold/open, search; a row
  that would run sideways is drawn as a framed group (`hrchFit`). Attendance: rate, state filter, days grouped. Leave
  balance bars. Audit actions and details in Arabic (`hrvAct`).
- 1.7.453: employees list sorts by any column, pages of 25, ticks several for an export or a state change (one
  `platform_hr_status` call each, so the server checks every step and scope). Reports: total row, the main figure as
  bars, Excel (CSV) export and a printable page (PDF from the print window).
- 1.7.453 also: `admCall` unwraps the people / roles functions' inner {ok, data} (`admUnwrap`): the people and
  organisation cards read "undefined", and a refusal inside the answer was shown as a save.
- 1.7.454: the HR front page redrawn (quick actions, six figures, what waits, today's attendance ring, workforce ring by
  branch / department / state, joined and left by month from the movement report, the five gates with live counts).
  Dashboard scope bar (branch, department, brand when branch names carry one), counted from the employees list in the
  account's scope; fixed pay stays for the whole scope and says so. No database change.
- 1.7.455: payroll in Arabic months (Arabic month picker), net of the last 12 establishment runs, change against the
  previous run of the same scope, a line's detail in a side drawer (`hrDrawer`), advances repaid as a bar.
- 1.7.456: leave calendar by month; requests by state with waiting time and the detail at the side; contracts and
  documents with the time left in words and a bar (`hrLeftCell`), and the employees missing each document type.
- 1.7.457: recruitment overview (open jobs and seats, in progress, offer, hired), the stage funnel, seats filled per
  job, the candidate at the side; offboarding and review progress as bars (`hrProg`).
- 1.7.458: the file's actions row; a branch not in the device's list stays chosen (a save cleared it); attendance per
  employee over a period, last 30 days / this month; each shift its colour.
- 1.7.459: the departments drawn as a chart (manager, people, titles, titles without anyone); my page sized for a phone;
  phone layout of the header, filters and figures.
- 1.7.460: training completion as a bar; the file shows whether the employee has a login account (linked in the people
  centre, `PEOPLE.md`).
- Order and forecast check from 1.7.456: the published page is downloaded and both are dumped at the same moment
  (records on this computer change during the day; sequential dumps differed for that reason only).
- Not yet: dashboard and report filters by period on the server (a new version of `platform_hr_dashboard` /
  `platform_hr_report`, waiting for the owner's yes); the browser's own confirm / prompt boxes are still used for
  reasons and confirmations in older HR actions; a unified confirmation window is planned.
- 1.7.462 (owner's eight points, 2026-11-27): the map above; the front page's four figures (الموظفون، على رأس العمل،
  في إجازة اليوم، يحتاج إجراء) with what each is made of; the employee file as a head (photo, name, title, branch, state,
  تعديل, one menu of actions), a read-only summary (how complete the file is and what is missing by name with أكمل, the
  running contract, the leave balance, this month's attendance, the main facts) and the job / personal / identity forms
  in a side drawer; a column nobody filled is left out; roles and permissions as a list of roles and the chosen role's
  permissions in folding groups with counters, الكل, search, the key at the edge, delete / restore marked and a save bar;
  the administrative structure as one table of job roles (level and its meaning, people counted from the links, whom it
  reports to, edit), names in place of e-mails, a first-step line when there is no rule, the chain drawn like the team
  chart. Permissions, their meaning, routes and data unchanged.
- Pictures: `node tools/shot-hr.js <outdir> [tabs]` draws every HR screen against stand-in data (test data, never in the
  app).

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
