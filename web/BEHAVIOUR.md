# How Pledges screens behave

Pledges follows the Mifumo behaviour rules (Era, 12 Dec 2026): behaviour only, Pledges keeps its own look.
Use the shared pieces below instead of building new ones per page.

## Settings for Pledges
- Nouns: event, pledge, contributor, payment, budget item, card, meeting, committee member.
- Codes: 6 digits. Phone breakpoint: 640px (`PHONE`, `PHONE_QUERY` in `src/theme.ts`, MUI `sm`).
- Tap size: 44px web, 48dp in the Android app (theme reads `isNative`).
- Dates: shown `12 Oct 2026`, posted `YYYY-MM-DD`, weeks start Monday. Money: `TZS 1,500,000` (whole shillings).
- Phones match by their last 9 digits.

## Shared pieces
| Need | Use |
|---|---|
| Outcome message | `useFeedback().toast()` / `.fail(e)` (`components/feedback.tsx`) |
| Ask before delete / void | `await fb.confirm({ title: 'Delete the pledge of TZS 50,000 from Juma?', destructive: true })` |
| Action that needs a reason | `await fb.askReason({...})` |
| Edit dialog | `FormDialog` + `useDirty` (`components/actions.tsx`) |
| Save / send buttons | `ActionButton kind="save"` (Saving…, no double post, offline guard, Ctrl/⌘+S) |
| "+ New pledge" | `NewButton what="pledge"`, and `useNewParam` so `?new=1` opens the dialog |
| Copy | `CopyButton` / `copyText()` (says Copied only on success) |
| Money / phone / password / date | `MoneyField`, `PhoneField`, `PasswordField`, `DateField` (`components/fields.tsx`) |
| Pick a contributor | `ContactPicker` (any-word + phone search, recent first) |
| Lists | `DataTable` (search + sort in the URL, "—" for empty, cards on phones) |
| Menu | `components/nav.tsx` is the one list for the side menu and the ⌘K palette |

Never use the browser's `alert()`, `confirm()` or `prompt()`.

## Rules left out on purpose (and why)
- **Passkeys (2.14), now built:** uses Supabase Auth passkeys (beta): add, rename and remove from the profile menu, "Sign in with a passkey" on the sign-in page. Not in the Android app (its https://localhost origin can't own a website passkey). Super admin actions still need the authenticator code.
- **Trust this computer, per-person code rate limits, sign-in email layout (2.8, 2.15–2.16):** sign-in codes are sent and checked by Supabase Auth (SMS hook → Beem); its own rate limits and templates apply. Revisit if we move codes to our own Edge Function.
- **Hidden form names, save-only addresses, data-open attributes (3.10, 13.4, 10.1):** this is a single-page React app; there are no posted forms or POST addresses. Dialogs open from React state instead.
- **Keep-alive ping (3.7):** supabase-js refreshes the session on its own while the page is open.
- **Tab bars, ⋮ hide tabs, second tab row (1.7–1.10 partly):** areas don't have sub-sections yet; Super admin uses side-menu items. Status filters use pills with counts (Pledges); two views of one list use toggle buttons (Payments).
- **Column resizing (11.5), totals rows (11.2), range pickers and "End of last month" chips (9.6–9.7):** event lists are short and no screen has a date range or totals row yet. Add when a report needs them.
- **Server-side picker search (6.4):** an event's contributor list is loaded in full already (hundreds, not thousands).
- **"+ Add new" inside pickers (6.6):** not yet; add a contributor first from Contributors. Next on the list.
- **Haptics and sounds (12.5), dark mode (14.4):** Pledges has one light brand look; no sound/haptic design yet. Android app could add haptics later.
- **Show-once / "Not now" toasts (7.6), page tips (7.10), support chip (7.7):** no reminders or support sign-in exist yet. Demo mode already shows as a top-bar chip.
- **Meeting time (Meetings):** keeps the phone's date-and-time box, since it needs a time; due dates use the shared date field.
- **Public site and guest card page:** marketing/guest pages have no forms beyond links, so only the theme rules (tap size, reduced motion) apply.
- **Admin › Public prices:** left as is in this change because another piece of work is redesigning that page; it should switch its banners to toasts when it lands.
