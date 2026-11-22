# 1.7.271 — جاهزية العرض (Demo ready)

Published 1.7.271 (live site serves 1.7.271). All 10,851 gate checks pass on the packaged app. Checked on a copy of the owner's real records (2 brands, 10 branches; the two with a sales history are كانوليه النرجس and تشيززز النرجس), in the packaged app.
The gate is permanent: `node tools/test-full-acceptance.js`. Add `DAFTAR_EXE=` to run it on the packaged app, or `ACC_ONLY=matrix|lang|app|func|en` to run one phase. The whole suite is the 82 files `tools/test-*.js`.

## Results

| Area | Checks | Passed | Fixed in 1.7.270–1.7.271 |
|---|---|---|---|
| Period matrix (13 levels × 15 periods) | 1196 | 1196 | — |
| Speed (period redraws under 300 ms) | 182 | 182 | — |
| Numbers against the raw record (incl. the brands/branches line) | 4505 | 4505 | «أحسن علامة… أضعفها» → the real change of each, with its numbers; «نزلت/صعدت الاثنتان» |
| Readings and words | 470 | 470 | «2 أصناف بياناتها قليلة» → «صنفان بياناتهما قليلة»; «0 لم تتحرّك» → «كلّها بيعت»; «يوم واحد مسجلا» → «يوم واحد مسجّل» |
| Language (Arabic and English, every screen, tips and folded parts) | 92 | 92 | about 1,000 strings translated (1.7.269) |
| Layout: 4 widths × light/dark × 22 themes × every tab | 2318 | 2318 | — (no sideways scroll, no clipped text, no empty box, equal heights) |
| Text: no « », no long dash, no undefined/NaN/null, no demo text | 176 | 176 | 5 long dashes removed (ar and en); guard `tools/test-no-longdash.js` |
| Function: tabs, cards, menus, picker, dates, report, PDF, copy; ar/en × light/dark × 3 widths | 1912 | 1912 | — |
| Order and forecast numbers (1.7.270 → 1.7.271) | 6346 | 6346 (0 differences) | — |
| The full suite (82 files) | 82 | 82 | — |
| Sign-in on the packaged app (test-session, test-cloud-app) | 83 | 83 | — |

Other fixes from the screens:
- Counts read the Arabic way everywhere: «صنف واحد، صنفان، 3 أصناف، 20 صنفاً، لا أصناف»; «يوم بيع واحد، 5 أيام بيع»; «لا عناصر» (`numAgree`, `agreeForm`).
- A card whose figure is 0 shows «-» (`kpiZero`).
- In English the order total reads «152 pc» (it was «pc 152»).

Cold start: about 3.9 s from opening to a ready app (this PC, real data).

## What to show the owner

1. **الطلبية**: today's order with each item's reason (لماذا؟), the coverage days, and the reserve menu with its aligned columns.
2. **تحليل المبيعات** at a branch: change the period (هذا الشهر / الشهر الماضي / هذا الأسبوع). Every card, نبض المبيعات, the curve, the heat map and رشيد follow it in about 0.1 s.
3. **المنشأة ← CANELÉS / CHEZZZ**: the brands side by side, and Rashid's line «نزلت الاثنتان، وCANELÉS أكثرها −19٪ وCHEZZZ −17٪» (هذا الشهر).
4. **خطة التوريد**: order days, coverage and the safety reserve.
5. **EN**: the same screens in English.

## Not ready, or not checked

- **Web sign-in with the real account**: not tried, since it needs your password. The web app (talabia-3gf.pages.dev) loads with no errors and serves the same version.
- **Roles other than the owner**: covered by the existing tests (`test-roles` 65, `test-cloud-app` 82) on a stand-in server, not on the live accounts.
- **Print and «تصدير»**: their buttons respond, but no printer or file dialog was opened during the checks.
- **Phone sizes**: checked for layout; the web phone test once failed on timing, then passed twice.
