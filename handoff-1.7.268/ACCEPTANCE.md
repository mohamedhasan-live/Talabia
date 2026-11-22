# 1.7.268 — اختبار القبول الشامل (Acceptance gate)

Run on a copy of the owner's real records on his PC (2026-11-08):
- 1 establishment (Cake Village), 2 brands (CANELÉS, CHEZZZ), and all 10 branches.
- Two branches have a sales history: كانوليه النرجس (57 days) and تشيززز النرجس (56 days).

The gate is permanent: `node tools/test-full-acceptance.js`. Add `DAFTAR_EXE=…\Talabia.exe` to run it on the packaged app. Every release must pass it.

## Results (final run: green, 0 failures)

| Area | What is checked | Checks | Passed | Fixed in 1.7.268 |
|---|---|---|---|---|
| Period matrix | 13 levels × 12 presets + 3 ranges (typed with Enter, picked with عرض, ending in the past). The From/To fields, `S.statFrom/statTo` and the day count agree; the week starts on the shop's setting; never left dimmed | 1196 | 1196 | An old «إلى» date came back after عرض (`keepTyping` restored the focused field). An open date picker held every redraw back |
| Speed | Each period redraw under 300 ms (median 65–111 ms per level, slowest 121 ms) | 182 | 182 | — (1.7.267: from 370–1300 ms) |
| Numbers | Every figure on screen recomputed from the raw record over exactly the chosen days: the summary total, average, days and items sold; best/worst seller; waste %; Pulse KPIs; the curve total; every heat-map cell; ABC class, share, rising/idle per item; materials per day; the smart summary's %; the branch compare table; the establishment and brand KPIs | 4442 | 4442 | منحنى المبيعات showed «آخر 12 شهراً» on any period; it now draws the period with the same days before it. «undefined» in سلوك الفرع's average |
| Words | No fixed window inside a period (only the alerts, accuracy, the comparisons hub and the bar may name theirs); no percent that is not its two numbers' change; no best seller or «ممتاز» with no sales; no NaN or undefined; no empty box; no English in the Arabic screens; no Arabic in the English analysis screens (the shop's own names excepted) | 464 | 464 | «الهدر والنفاد، آخر 28 يوماً» and the forecast-error 80/20 line now follow the period. «6 أيام مسجّلاً» → «مسجّلة». An empty box under the heat map. «حبة» and about 350 strings left Arabic in English |
| Function | Every tab, section card, the heat map pin and unpin, تقرير PDF and انسخ التقرير, the date field, the tab menu and the branch picker; ar/en × light/dark × desktop/tablet/phone. Cards under 150 ms, tabs and branches under 300 ms; no page error; no sideways scroll; cards side by side the same height | 1887 | 1887 | ميزان الطلب والهدر opened in 341 ms; now 106 ms (parts drawn frame by frame, and work that was shown nowhere removed). English order tab 700 ms → 160 ms (translations kept) |
| Reserve menu alignment | Every row's الاحتياطي and المطلوب under their headers within 1 px, desktop and phone (`tools/test-res-align.js`) | 5 | 5 | One grid for the header and every row |
| Order and forecast numbers | 1.7.267 against 1.7.268, every branch, next 6 order days and 14 days of forecast (`tools/diff-orders.js`) | 6346 | 6346 (0 differences) | — |

**Total: 8,171 checks in the gate, all passing.**

## Not covered, and why

- English outside the analysis screens (settings, the order cards' tooltips, items): about 680 strings are still in Arabic. This gap dates from 1.6.0. The gate checks those screens for errors and empty boxes only.
- Payday band ratios, events' net effect, lost sales and the forecast accuracy % are not rebuilt from scratch here (see 1.7.267 AUDIT.md). Their inputs are checked.
