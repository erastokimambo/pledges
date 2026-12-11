# Supabase backend

The database for Pledges: tables, Row-Level Security and the public functions the web app calls.
It replaces Firestore and `firestore.rules` (see the migration plan in the project thread).

- `migrations/` — applied in order. Never edit one that has been applied to the hosted project; add a new file.
- `tests/rls.test.sql` — every access rule, checked as real users (owner, committee, outsider, guest, super admin).
- `tests/run.sh` — runs the migrations and tests on any plain Postgres. CI runs it on every PR (`Database access tests`).

## Run the tests

```sh
# any Postgres 15+ you can create databases on
DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres supabase/tests/run.sh
```

`tests/supabase_stub.sql` stands in for the bits of Supabase the migrations use (roles, `auth.users`,
`auth.uid()`). It is only for tests and must never be run on the hosted project.

## Apply to the hosted project

```sh
supabase link --project-ref zxxhsiklfjsgodenpgqu
supabase db push
```

(Or ask Claude with the Supabase MCP authenticated in `~/development/pledges`.)

## Access in short

| Who | Can |
|---|---|
| Anyone | read `settings` (public prices); open one card with `get_card(code)`; answer `rsvp(code, 'yes'/'no')` |
| Confirmed account (email or phone) | create an event they own, with no credits |
| Committee (`auth.uid()` in `events.member_ids`) | read their event's data; add/edit/delete while the event is `active`; spend credits; queue messages |
| Invited email | see their invite; join with `claim_invites()` once the email is confirmed |
| Super admin (confirmed `kimambo.erasto@gmail.com`, `mifumoupdates@gmail.com`) | everything, incl. credits, close/reopen, delete, prices |

Super admins are listed in `private.is_super_admin()`; keep `web/src/auth/admins.ts` in step (it only shows the menu).
