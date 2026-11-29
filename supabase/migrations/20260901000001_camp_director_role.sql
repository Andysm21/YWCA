/*
# Leaders Pool — step 1 of 2: Camp Director role

## Summary
Adds the `camp_director` value to the `user_role` enum. Postgres will not let a
new enum value be USED in the same transaction that created it, so this must be
run on its own, BEFORE 20260901000002_leaders_pool.sql (same pattern as
20260802000001 / 20260802000002).

Existing helpers keep working unchanged:
- current_staff_role() can now return 'camp_director'
- is_admin()        = admin OR super_admin  -> a Director is NOT an admin
- is_super_admin()  = super_admin only

Run order: this file first (alone), then 20260901000002_leaders_pool.sql.
Rollback: enum values cannot be dropped in Postgres; an unused value is harmless.
*/

ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'camp_director';
