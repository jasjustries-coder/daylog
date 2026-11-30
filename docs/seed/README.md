# Seed data

The owner chose to start with an empty library. Exercises, My Foods and habits are added from
Settings as they are needed.

The only defaults are five task categories (Work, Health, Learning, Personal, Errands), created for
every new user by `private.handle_new_user()` and backfilled for existing users in
`supabase/migrations/20261201000001_daily_loop.sql`.
