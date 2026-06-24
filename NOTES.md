# NOTES.md

## RLS Approach

Tenant isolation is enforced entirely at the database layer — `app/api/notes/route.ts` does zero application-level filtering.

Two separate policies cover `SELECT` and `INSERT` on the `notes` table. Both policies resolve the caller's identity from `request.jwt.claims` (the same JWT claim Supabase sets for `auth.uid()`) and cross-reference it against the `memberships` table, making `memberships` the single source of truth for group access. The `INSERT` policy also enforces that `author_id` matches the authenticated user, so callers cannot forge another user's identity even if they find a way to supply an arbitrary UUID in the request body.

Two policies are used instead of one `ALL` / permissive policy because it makes the intent explicit and avoids accidentally granting `UPDATE` or `DELETE` before those operations are designed. The `route.ts` detects the PostgREST `PGRST116` code (no rows returned after a blocked insert) and maps it to a `403 Forbidden` so clients get a meaningful HTTP status rather than a 500.

## AI Usage

I used Claude (claude.ai) throughout this exercise.

- **Migration** — I described the schema requirements and the existing `0001_init.sql` pattern; Claude drafted the `CREATE TABLE`, `GRANT`, and RLS policy blocks. I adjusted the `auth.uid()` equivalent to use `current_setting('request.jwt.claims')` to match the test harness's approach (which sets JWT claims via `set_config` rather than Supabase's hosted `auth.uid()` function).
- **API route** — Claude generated the initial handler mirroring `documents/route.ts`. I reviewed and tightened the error-handling path for the RLS-blocked insert case, replacing a generic catch with explicit PostgREST error code checks.
- **Tests** — I described the `asUser` / `asOwner` harness from `helpers.ts` and the existing example test; Claude produced the full test file covering both SELECT isolation and INSERT cross-tenant blocking. I added the author_id forgery test case independently after reviewing the RLS policy.
- **General** — Claude was used as a pair programmer, not as an autopilot. Every output was read, understood, and validated against the spec before inclusion.