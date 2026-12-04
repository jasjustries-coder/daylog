/** One row per public table for the given user, inserted as postgres (bypasses RLS). */
export const fixtureSql = (uid: string) => `
with
d as (insert into public.days (user_id, date) values ('${uid}', '2026-11-30') returning id),
c as (insert into public.categories (user_id, name) values ('${uid}', 'Work') returning id),
r as (insert into public.recurring_rules (user_id, title) values ('${uid}', 'Stretch') returning id),
t as (insert into public.tasks (user_id, day_id, title) select '${uid}', d.id, 'Write PRD' from d returning id, day_id),
te as (insert into public.time_entries (user_id, day_id, task_id, started_at, ended_at)
       select '${uid}', t.day_id, t.id, now() - interval '1 hour', now() from t returning id),
e as (insert into public.exercises (user_id, name) values ('${uid}', 'Bench press') returning id),
wt as (insert into public.workout_templates (user_id, name) values ('${uid}', 'Push day') returning id),
wti as (insert into public.workout_template_items (user_id, template_id, exercise_id)
        select '${uid}', wt.id, e.id from wt, e returning id),
w as (insert into public.workouts (user_id, day_id) select '${uid}', d.id from d returning id),
ws as (insert into public.workout_sets (user_id, workout_id, exercise_id, set_no, reps, weight_kg)
       select '${uid}', w.id, e.id, 1, 8, 60 from w, e returning id),
f as (insert into public.foods (user_id, name, kcal, protein_g) values ('${uid}', 'Dal rice', 550, 18) returning id),
m as (insert into public.meals (user_id, day_id, type) select '${uid}', d.id, 'lunch' from d returning id),
mi as (insert into public.meal_items (user_id, meal_id, food_id, name, kcal, protein_g)
       select '${uid}', m.id, f.id, 'Dal rice', 550, 18 from m, f returning id),
p as (insert into public.photos (user_id, entity_type, entity_id, storage_path)
      select '${uid}', 'meal', m.id, '${uid}/2026/11/x.webp' from m returning id),
dm as (insert into public.day_metrics (user_id, day_id, weight_kg) select '${uid}', d.id, 70 from d returning id),
h as (insert into public.habits (user_id, name) values ('${uid}', 'No sugar') returning id),
hl as (insert into public.habit_logs (user_id, habit_id, day_id, done) select '${uid}', h.id, d.id, true from h, d returning id),
tr as (insert into public.trackers (user_id, name, type) values ('${uid}', 'Focus', 'scale_1_5') returning id),
tv as (insert into public.tracker_values (user_id, tracker_id, day_id, value_num) select '${uid}', tr.id, d.id, 4 from tr, d returning id),
n as (insert into public.notes (user_id, entity_type, entity_id, body_md) select '${uid}', 'day', d.id, 'Good day' from d returning id),
tg as (insert into public.tags (user_id, name) values ('${uid}', 'travel') returning id),
tgg as (insert into public.taggings (user_id, tag_id, entity_type, entity_id) select '${uid}', tg.id, 'day', d.id from tg, d returning id),
at as (insert into public.api_tokens (user_id, name, token_hash, token_prefix, scope)
       values ('${uid}', 'cli', md5(random()::text), 'dl_abc', 'read') returning id),
al as (insert into public.agent_audit_log (user_id, token_id, tool) select '${uid}', at.id, 'log_meal' from at returning id),
sc as (insert into public.spend_categories (user_id, name, color) values ('${uid}', 'Fixture', '#64748b') returning id),
sp as (insert into public.spends (user_id, day_id, category_id, amount_paise, note)
       select '${uid}', d.id, sc.id, 18000, 'Auto' from d, sc returning id),
oo as (insert into public.offline_ops (user_id, op_id, kind) values ('${uid}', gen_random_uuid(), 'water.add') returning op_id)
select 1;
`;

/** Columns the owner may read on each table (api_tokens hides token_hash). */
export const selectColumns: Record<string, string> = { api_tokens: "id, user_id, name, token_prefix" };
