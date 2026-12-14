# Match page — improvement plan

Builds on the Collection, Squad and Expenses redesigns already on this branch.
(UPI pay button for players — suggestion 6 — left out on purpose.)

## Phase 1 — Speed and safety (do first)

| # | Change | What you'll see | Notes |
|---|--------|-----------------|-------|
| 2 | **Auto-save collection** | Each tap on a player's amount is saved within a second. A small "Saved ✓" shows. No Save button needed. | Saves one player at a time instead of the whole sheet. Until then: a warning if you leave with unsaved changes. |
| 1 | **Steps bar** | Top of page: `Squad 11 ✓ · Collection ₹900 · Expenses ₹2,570 ✓ · Share`. Tap to jump. Sticks while scrolling. | After saving the squad, opens Collection automatically. |
| 3 | **One money strip** | `Collected · Spent · Net`, and an orange "₹900 to collect" that opens Collection → Pending. | Replaces the big "Match accounts" card. Collection and Expenses keep only their own figure. |

## Phase 2 — Cleaner page

| # | Change | What you'll see | Notes |
|---|--------|-----------------|-------|
| 4 | **Shorter header** | Teams, date & time, ground + Directions, result. | Toss, Cricheroes link and notes move into a "Match info ▾" fold. |
| 5 | **WhatsApp at hand** | Share button at the top (next to Edit). In Collection: "Remind pending (5)". | Reminder opens WhatsApp per player with a ready message: "Hi Elango, ₹200 pending for Sunday's match vs Adyar Aces." Uses the mobile number in the player's profile; players without one are listed so you can add it. |

## Phase 3 — Protect old records

| # | Change | What you'll see | Notes |
|---|--------|-----------------|-------|
| 7 | **Close match** | "Close match" button once settled. Closed matches show a 🔒 badge and hide all Edit buttons. Admin can "Reopen". | Needs one new database field (`closedAt`). The server also refuses edits to a closed match, not just the screen. |

## How each phase is delivered

1. Mockup screenshots first, for your OK.
2. Build, test on a phone-sized screen (light and dark).
3. Push to the branch; merged into `production` when you approve.

## Suggested order

Phase 1 → Phase 2 → Phase 3. Each phase is usable on its own.
