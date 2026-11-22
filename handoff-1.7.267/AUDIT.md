# 1.7.267 — مراجعة تحليلات التطبيق وأرقامه

On the owner's real records (2026-11-07): كانوليه النرجس (`caneles-1`, 55 days) and تشيززز النرجس (`chezzz-1`, 54 days).
These are the only two branches with sales. Every other branch has 0 or 1 day.
Presets: m1, m0, w0, w1, yday, the whole record; levels: branch, brand, establishment.
Each headline number was recomputed in `tools/test-audit.js` straight from the raw record (each day's entries, `demandOf`) and compared with what the app shows.
All 141 checks pass after the fixes.

## The mismatches found, and what was done

| # | Place | Shown before | Correct | Fixed? |
|---|---|---|---|---|
| 1 | نبض المبيعات: KPIs, the trend card, the smart summary | A fixed 7- or 14-day window ending at the period end. Every preset ending today showed the same numbers, e.g. «بعت 193 في الشهر» | The chosen period against the same number of days before it. October: 798 (caneles-1), 704 (chezzz-1) | Yes (`periodPair`, `periodTrend`; test-follow 8/8) |
| 2 | Rashid's card | `trend7` read 0↑ 0↓ on short periods, and 0/0 was labelled «نمو إيجابي» | The period against the days before it, per recorded day. On short periods «-» and «الفترة قصيرة للمقارنة» | Yes |
| 3 | Cards on a period with no sales («اليوم») | «كيكة الشوكولاتة الأكثر مبيعاً، 0٪», and «ممتاز: لم يتم رصد أي مبيعات ضائعة» | «- لا مبيعات» | Yes |
| 4 | Brand and establishment Rashid, and the alerts (`anMovers`) | Each product was divided by the recorded days of every branch, so a product carried by only one branch looked like a fall | Divided by the days of the branches that carry it | Yes |
| 5 | Product alerts (هبط / صعد) | Raw totals beside a per-day % | Per-day figures («… في اليوم») | Yes |
| 6 | Rashid at branch level (`smartInsight`) | Always the last 7 recorded days, whatever the period | The chosen period against the same number of days before it. A whole-record view keeps the last 7 days and says so | Yes |
| 7 | Rashid: rising/falling lines and the branch line | Raw totals with a per-day %, «السجلّ نحو شهر» hard-coded, the branch line adding all units together | Per-day figures, the record's real length, the branch line per unit | Yes |
| 8 | Products: the «آخر 14 يوماً» column, the ABC «طالعة» and «راكدة» rules, the products map | The last 14 days of the period against the 14 days before them, inside the period. A 5-day period never rose | The period against the same number of days before it. Under 7 days, neither rule is judged, and the column shows «-» | Yes |
| 9 | Branch compare table, and Pulse's «الفروع جنبا إلى جنب» | Always the last 28 recorded days and «آخر 7 أيام» | The chosen period, its change against the days before it. Daily figures shown only when one unit is used | Yes |
| 10 | Pulse treemap colour | «صعد في آخر أسبوعين», whatever the period | The period against the days before it | Yes |
| 11 | «هذا الأسبوع» and «الأسبوع الماضي» | Started on Sunday, though the shop's week starts on Saturday (السوق والتقويم) | They start on the shop's own first day | Yes |
| 12 | A period with nothing recorded (today, or yesterday before it is imported) | Rashid and the readings fell back to «آخر 7 أيام» | That period, empty: «لا مبيعات» or «الفترة قصيرة» | Yes |
| 13 | The «timeline» card summary | Added up `sold` and ignored lost demand on stock-out days. It also added units together | Demand (`demandOf`), as the summary counts it, and «-» when units differ | Yes. This card is not shown at branch level today |
| 14 | Totals that add different units: Pulse KPIs, سلوك الفرع's daily average, events «المبيعات فيها», the 80/20 days | One number adding حبة to كجم | Shown per unit, or «-» | Yes. Tested by switching one product to كجم |
| 15 | سلوك الفرع: the payday note | «فترة 21–25 تهدأ… النظام يراعي هذا التغير تلقائياً», stated as a fact about the branch | The forecast uses a general market curve (`PAY_CURVE`), not this branch's own pattern yet. The note now says so | Yes (wording) |

## What matched the raw record (no change needed)

For both branches and every preset:
- The summary total, recorded days, daily average and waste % match.
- The best seller matches.
- Pulse sales for its window match.
- The strongest weekday matches.
- The smart summary's % matches.
- Materials per day match recipes × sales.

For both brands, the brand total equals the sum of its branches.

Examples for last month (m1):

| Branch | Total | Days | Per day | Pulse | Strongest day | Change against the days before |
|---|---|---|---|---|---|---|
| caneles-1 | 798 / 798 | 31 / 31 | 25.74 | 798 | الجمعة | +70٪ |
| chezzz-1 | 704 / 704 | 31 / 31 | 22.71 | 704 | الجمعة | +77٪ |

## Fixed on purpose (they name their window)

These keep their fixed window by design, and each one names it:
- التنبيهات: the last 7 days, and «آخر أسبوعين».
- التقرير الأسبوعي.
- دقّة التوقّع: the last 28 covered days.
- The forecast for the next 7 days.
- The comparisons hub: «هذا الأسبوع / هذا الشهر / آخر 28 يوماً».
- الهدر والنفاد: «آخر N يوماً».

## Not re-derived independently

These are computed by the app and shown as before, but this audit did not rebuild them from scratch:
- The payday band ratios.
- The events' net effect.
- Lost sales.
- The forecast accuracy %, which is a replay metric (`fmAccRows`).
- The ABC share percentages. The best seller's identity was checked; its share was not.

## Guards added

- `tools/test-audit.js`: every figure above, on the real record (141 checks).
- `tools/test-rs.js`: Rashid follows the period, per-day %, no-sales and short-period wording, the brand movers' day counts (20 checks).
- `tools/test-follow.js`: Pulse, the trend card and the smart summary follow the period (8 checks).
- `tools/test-speed.js`: a period click under 300 ms, the scroll position kept, lazy sections equal to a fresh build, and cards, tabs and the branch picker fast (18 checks).
