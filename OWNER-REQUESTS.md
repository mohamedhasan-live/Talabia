# Owner's requests waiting for a go (recorded 2026-11-22)

Each item: what the owner asked, then my view. Nothing here is built until he says so.

## 1. Tables fit the screen, no sideways scroll (app-wide) — DONE in 1.7.416 (owner: no two-line cells; floor 11px; phone cards)
Asked: with every column of لوحة المتابعة on, the table needs a sideways scroll. He wants everything on one screen:
the text and everything shrinks as columns are added and grows back as columns are switched off; responsive on every
screen size; the same logic across the whole app.

My view: yes, with a floor. A table measures its own width against the space it has and steps down in density
(normal, compact, dense): smaller font, tighter padding, two-line headers, short dates (22/11 when the year is this
year), small secondary lines folded. It never goes below a readable size (about 11.5px text). If it still does not fit
at the floor, the least important columns fold into the row's details instead of a scroll. One shared rule for every
table in the app (lists, orders, transfers, the board), recalculated on resize and on column changes.

## 2. A press on a board row opens the batch's window
Asked: the owner will hide the less needed columns; a press anywhere on a row of لوحة المتابعة opens a window with every
column of that batch, organised, clear and modern, with the transfer, label and history buttons.

My view: very good; it lets the table stay short and still give everything. The window: the product's name, its batch
chip and state pill on top, the days left large in the state's colour and the life bar under them; then the same four
groups as the columns window (basics, dates, age, actions) as label and value rows; the three actions as real buttons
with their names at the bottom; the row's buttons keep working on their own (a press on them does not open the window).
