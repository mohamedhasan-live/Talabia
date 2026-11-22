# Talabia as one ERP platform: architecture and the move to it

Owner's brief, 2026-11-12 (stage 4). This file is the reference for every later stage. It records what exists, where each thing will live, the rules every module follows, and the order of the work.

## 1. What exists today (inspection, 1.7.286)

| Part | Where it lives | Scope of its data |
|---|---|---|
| Page | `src/daftar.html` (one page, ~22k lines), screens chosen by `S.tab` | |
| Branch record | `workspace.js` file per branch, cloud row `public.daftar_branches` (whole JSON) | branch: products, sales days, stock, orders, settings, expiry batches (`expiry`) |
| Brand catalogue | `catalog.js`, cloud `public.talabia_brand_catalog` | brand: materials, recipes, bundles, groups |
| Structure | `private.talabia_orgs`, `private.talabia_brands` (1.7.286), `company.json` copy | platform: establishments, brands |
| Accounts | `private.talabia_users` (role, branch list), `private.talabia_roles` (perms) | establishment (one), scope = list of branches |
| Activity log | `talabia_log` | establishment |
| Tasks (TaskFlow) | its own tables in `public` (companies, branches, memberships, tasks…), fed from Talabia by `talabia_tasks_sync`, `talabia_roles_sync` | establishment / brand / branch |
| Expiry (ExpiryTrack) | its page (frame), its batches in each branch record, products from Talabia | branch, products from brand |
| HR | `private.hr_*` tables, staff linked to accounts (`talabia_staff_sync`) | establishment / brand / branch |
| Integrations | point-of-sale link (`odoo.js`), AI (`ai.js`), web sources (`web.js`) | establishment / branch |

Conflicts with the target:
1. Products are copied in every branch record (ten copies); the brief wants them defined once per brand.
2. An account's scope is a list of branches only; the brief wants scope by establishment, brand or branch.
3. Permissions are one flat list per role (view/edit keys per screen); the brief wants view / add / edit / delete / approve per module, enforced in the data layer (today: partly, `talabia_guard_perms` checks branch writes).
4. The side menu has four groups built from the old tab list.
5. Expiry batches are not linked to stock movements.
6. No purchases, suppliers, transfers, price lists, attendance, shifts, inspection yet (not to be faked; they come later as their own modules).

## 2. The six sections (the side menu)

Each section is a group in the menu that opens and folds; its screens appear when it is open; the open screen and its section are marked. A screen sits in exactly one section. Screens that exist today:

| Section | Screens now (existing) | Later (not built, not shown) |
|---|---|---|
| التشغيل | الطلبية، المبيعات (with the POS pull), جرد المخزون، خطة التوريد، التقويم والمناسبات | نقاط البيع، المشتريات، الموردون، التحويلات بين الفروع، حركات المخزون |
| المنتجات والمواد | الأصناف (المنتجات)، المكونات والوصفات (المواد، التركيبات، العروض) | التصنيفات، الوحدات كقائمة، قوائم الأسعار، البدائل |
| التحليل | تحليل المبيعات (charts, comparisons, forecasts), المساعد الذكي | لوحة المنظومة، تحليل الفروع والعلامات، المؤشرات، التقارير المخصصة |
| الجودة | تتبع الصلاحية (dashboard, batches, products, waste, settings) | الفحص وقوائمه، تقارير الكيتشن، المخالفات |
| الفريق | إدارة المهام، الموارد البشرية (staff, contracts, documents) | الحضور، الورديات، الإجازات، تقييم الأداء، الهيكل الوظيفي |
| الإدارة | الهيكل (establishments, brands, branches)، المستخدمون والأدوار والصلاحيات، سجل النشاط، الإعدادات، التكاملات (POS, AI)، منظومة طلبية | إعدادات المنشأة والعلامة والفرع كصفحات مستقلة |

Shared services, not sections: tasks (any module can open or create a task), notifications, attachments, the activity log, the assistant, global search.

The menu is built from one registry (`MODULES`): section, screen key, label (AR/EN), icon, required permission, sub-pages. A future module (finance, CRM, manufacturing…) is one registry entry and its screens, with no change to the menu or the structure.

## 3. Rules every module follows

1. Structure: Platform ← Establishment ← Brand ← Branch. A brand is optional in practice: a shop with one brand has one, and its screens never ask about it.
2. Data ownership:
   - establishment: accounts, roles, staff, settings that hold for the whole entity;
   - brand: products, materials, recipes, units, prices (defined once, used by every branch of the brand);
   - branch: what happens there (sales, stock, orders, batches, tasks done there) and what the branch chooses (which brand products it carries, its own products, its own values where it differs);
   - operational records carry their branch, and the analysis gathers them up the tree.
3. One source: products and materials from المنتجات والمواد; stock from التشغيل; expiry batches from الجودة (linked to the stock and product, not copied); staff from الفريق; structure and permissions from الإدارة.
4. Modules are separate in logic (their own screens, permissions, services) and share the one structure and the one database design. A change in one never needs a change in another.
5. Permissions: a role holds per-module actions (view, add, edit, delete, approve); an account holds a role and a scope (the establishment, some brands, or some branches). A branch manager sees his branch, a brand manager every branch of his brand, the establishment's manager everything in it. The database enforces scope and rights (RLS and guard functions), not only the page.

## 4. The order of the work (each step: backup, order diff zero, full suite, publish)

1. **1.7.287, the menu:** the six sections from the registry, foldable, the open one and the open screen marked, AR/EN, RTL/LTR, desktop menu and phone sheet; every current screen in its section; no screen removed, no route changed (the tab keys stay). Tests: every screen reachable from its section, permissions still hide what they hid, phone sheet grouped the same.
2. **1.7.288, products per brand:** the brand catalogue becomes the products' home; each branch keeps only its choices (carried or not, its own products, its own values) and its operations. A safe migration: every branch's products are compared; those the same everywhere become brand products, the rest stay as the branch's; nothing is deleted and the old copy is kept in the record until the owner confirms. Order diff must stay zero.
3. **1.7.289, scope and rights:** an account's scope (establishment / brands / branches) and per-module actions in roles; the database functions check scope (`talabia_can_brand`, branch guards) on every read and write; the module screens (tasks, expiry, HR) use the same scope.
4. **1.7.290, links:** expiry batches tied to the brand product ids; tasks can be opened from any module (expiry alert, stock count, order) as the shared engine.
5. Then the new modules the owner picks, one at a time (suggested first: purchases and suppliers).
