# Talabia 1.7.122: UI/UX audit (display only)

Date: 2026-10-23. No change to the forecast, the order quantities, the database or Supabase.

## 1. One order card for every list

| Before (1.7.121) | Now |
|---|---|
| Products, made-to-order products and materials each built their own card HTML, so the materials kept an older layout (اطلب half width in the middle, small day bars in a corner) | One function `orderCard()` draws all three lists (and a material ordered as a product, مجمّع). A change to the card reaches every list |
| The one-box layout hung on a `.rows.one` class set by the products list only | The card carries its own state: `.ocard.duo` (المخزون beside اطلب) or `.ocard.solo` (اطلب the full width) |
| Day bars | Kept exactly as in 1.7.121 (small, side by side). Stretched bars were tried and rejected by the owner |
| A lone last card spread across the whole line (generic grid tidy rule) | Order cards stay three a row (two under 1200px, one under 1000px); a lone card keeps the normal card width |
| Materials pane said material stock is never subtracted | Removed: material stock is subtracted when المخزون is on (since 1.7.113) |
| Made-to-order tile showed `~108.01` | Shows the sum of what the cards show, e.g. `~108` |

Same parts in the same order on every card: name and tags, the boxes, last week / last month (stacked), alerts and the transfer notice, then the bars with the i at the far edge. The i panel opens under its own card only, with the days laid out side by side (1.7.120 behaviour kept).

## 2. Text across all screens

- Long dashes (—) removed from the on-screen text: about 400 strings now use a comma (،) instead. The English translations were updated so they still match.
- Empty values show `-` (tables, hints, inputs), not `—`.
- Select placeholders such as `— اختر المنتج —` now read `اختر المنتج` (English: Choose the product).
- No « » marks and no unneeded diacritics: the existing tests still pass (test-no-guillemets, test-no-tashkeel).

## 3. Colour

- "الأقلّ مبيعاً" on the analysis summary was in alarm red; it is a fact, not a problem, so it is now in the normal text colour.
- One brand accent, soft tints per chip type, muted warning colour on the order cards: checked by test-calm (unchanged).

## 4. Screens reviewed (sample shop, light and dark, المخزون on and off, 1600px)

Order (products, made to order, materials), sales, items, recipes and components, analysis, calendar, order schedule, settings, branches. Nothing else needed a change in this pass.

## 5. Checks

- tools/test-card-shared.js (one card everywhere, stock on/off, 1600/1280/1100px): all pass.
- test-cards-three, test-why-panel, test-new-like, test-order-card, test-calm, test-no-guillemets, test-no-tashkeel, test-sim-tip, test-similar, test-mat-spread, test-stock-count, test-lang, test-zero-missing, check-syntax: pass.
- test-screens: 4 checks fail, and the same 4 fail on the installed 1.7.121 too (not caused by this version).
- test-sales-log: 1 check fails (expects سجل, the screen shows سِجل); it fails the same way on the installed 1.7.121.
- test-sales-log and test-multi-import now expect `-` for an empty cell instead of `—`.
- Order numbers on a copy of the real data, all branches of both brands, 6 order days each: installed 1.7.121 vs 1.7.122, see section 6.

## 6. Order numbers vs installed version

Copy of the real data (no cloud), 10 branches of both brands, the next 6 order days each, every product box, every
material box and the engine values (suggested, expected, target, cap, usable): installed 1.7.121 vs 1.7.122 on the same
day: **11,544 values, 0 differences**. Only the window title changed (`Talabia · CHEZZZ · ...`, the dash removed).

## 7. Left as is

- Dashes remain only inside code comments and three English-side helper keys (not shown on screen).
- The two pre-existing test mismatches above (test-screens, test-sales-log) were not touched: they are about other screens' wording and dates, not this version.
