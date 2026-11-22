# 1.7.267 brief for the session on his PC
Findings, from his real app at branch level:
- The Pulse KPIs, the trend card and the smart summary read a fixed 7- or 14-day window that ends at the period end. So every preset that ends today shows the same numbers.
- The Pulse summary said «بعت 193 في الشهر» while the month total was 798.
- A period click stays dimmed 1–3s, and the scroll jumps after the redraw.

Part 1: apply period-follow.patch (tested: test-follow.js passes 8/8, test-period.js still passes). Then sync the new strings to English.

Part 2, profiled on his REAL data:
- Time each section, then render panes lazily (only the open pane plus the card summaries).
- Keep the scroll position across a period redraw.
- Target: under 300ms.
- Make these follow the period too: the Products «آخر 14 يوماً» column and the ABC «طالعة» rule; the Rashid card (show «-» instead of 0↑0↓ on short periods); the branch compare table «آخر 7 أيام». Alerts stay on the last 7 days.

Rules:
- Back up first.
- Order and forecast numbers must show zero diff.
- Run the tests hidden.
- Test a real login.
- No git push.
Publish 1.7.267 and report the timings before and after.
