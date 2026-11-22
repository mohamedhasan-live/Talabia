# TaskFlow inside Talabia: the comparison map (1.7.287)

Reference: the original at `D:\My Project\Taskflow` (read only, never changed). The copy inside Talabia is built from that
source by `tools/import-taskflow.js` into `src/tasks`: the original React code, its components, its services and its
logic, the same server functions on Talabia's cloud. What the import changes is listed under "Changed for Talabia".

## Server and storage

| Part | Original | In Talabia | State |
|---|---|---|---|
| Server functions (38 migrations) | 112 functions | all 112 on Talabia's cloud (checked by name) | complete |
| Tables, row-level security | as migrations | applied (`supabase-taskflow.sql`) | complete |
| Attachments storage | bucket `attachments`, 4 policies | bucket and its 4 policies on Talabia's cloud | complete |
| Companies, brands, branches | its own | fed from Talabia's structure (`talabia_tasks_sync`) | one source |
| Members | its own accounts | Talabia's accounts (`talabia_tasks_sync`), staff linked to HR (`talabia_staff_sync`) | one source |
| Roles, permissions, supervision | its own screens | Talabia's role editor (`tf.*`, `sup.*`), `talabia_roles_sync` | one source |
| Existing data | its project | 320 tasks, 3 recurring tasks moved (`supabase-taskflow-data.sql`) | moved |

## Screens

| Address | Screen | In Talabia |
|---|---|---|
| `/` | dashboard | original code |
| `/tasks/assigned`, `/created`, `/personal`, `/supervised`, `/overdue` | task lists, filters, search, sorting | original code |
| `/tasks/new`, `/tasks/:id/edit` | task form (steps, assignment modes, approval, proof, recurrence) | original code; can be opened from any Talabia screen with a title (`+ مهمة`) |
| `/tasks/:id` | task details, history, steps, attachments, approve / return / reopen / cancel | original code |
| `/templates`, `/templates/new`, `/templates/:id/edit` | recurring tasks | original code |
| `/notifications` | notifications | original code |
| `/chat` | chat | original code |
| `/bulletins` | bulletins | original code |
| `/manual` | store manual | original code |
| `/staff-roles` | job roles of the staff | original code |
| `/media` | media hub | original code |
| `/handover` | shift handover | original code |
| `/leaderboard` | leaderboard | original code |
| `/assets` | assets | original code |
| `/onboarding` | onboarding | original code |
| `/automations` | automations | original code |
| `/reports` | reports and statistics, export | original code |
| `/profile` | company profile | original code |
| `/settings` | sounds, system, menu order | original code; look, account and language are Talabia's |
| `/admin/categories` | task categories | original code |
| `/admin/company`, `/admin/retention`, `/admin/audit` | company settings, storage and backup, audit log | original code |
| `/login`, `/signup`, `/forgot-password`, `/auth/callback`, `/register…`, `/invite/:token`, `/bootstrap`, `/workspace` | its own sign-in and accounts | removed: Talabia's sign-in only (the brief: no separate users layer) |
| `/platform/*` | the platform owner's layer (companies, plans, members) | removed: Talabia is the platform |
| `/admin/companies`, `/admin/structure`, `/admin/branches`, `/admin/brands` | structure | Talabia's «الهيكل» |
| `/admin/users` | members | Talabia's users (المستخدمون والأدوار) |
| `/admin/roles…`, `/admin/supervision` | roles and supervision | Talabia's role editor |
| `/admin/theming`, `/theming`, `/theme` | its themes | its 30 themes are Talabia's themes |
| `/about` | about the app | Talabia's |

## Changed for Talabia (import-taskflow.js)

- Sign-in: the Talabia account's token; no login screen of its own.
- Look: Talabia's colours, corners, font and light/dark, held over the module's own theme engine; Talabia's pickers for lists and dates.
- Menu: its sections listed in Talabia's side menu; its own side bar and header hidden.
- Removed from the copy: the Android installer, intro pictures, splash and install links (22 MB → 5 MB).

## How it is held, and why

The module runs from its own original code in an isolated page container under Talabia's header (no visible frame, no
scroll bar of its own, filling the screen). Rewriting its 60-odd screens into Talabia's page would replace the original
logic with new code, the opposite of keeping every function as it was; and mounting its React app straight into
Talabia's page would let its global styles and pop-up windows collide with Talabia's. The container keeps the original
behaviour exact while everything the user sees and uses is Talabia's.

## Not verified here

Every action against real data needs a signed-in account on the real cloud, which the tests never use (no passwords).
The tests cover the link (token, permissions, the main process's call list, the frame, the look). The owner's own run
over the screens is the check that remains.
