"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ClipboardList, X } from "lucide-react";
import { createTemplate, deleteTemplate, restoreTemplate, updateTemplate } from "@/components/offline/actions";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { templateSchema } from "@/lib/schemas/templates";
import type { WorkoutTemplate } from "@/lib/services/templates";
import type { SetExercise } from "@/lib/services/workouts";
import { templateOption } from "@/lib/templates";
import { Field, NativeSelect, NumberInput, TextInput, numberToString, toNumberOrNull } from "./field";
import { LibraryEditor, useFormSubmit, type FormRenderProps } from "./library-editor";

type Row = { exercise_id: string; sets: string; reps: string };

/** FR-GYM-5: workout templates in Settings — name plus an ordered list of exercises with default sets and reps. */
export function TemplatesEditor({ items, library }: { items: WorkoutTemplate[]; library: SetExercise[] }) {
  return (
    <LibraryEditor
      items={items}
      noun="Template"
      actions={{ create: createTemplate, update: updateTemplate, remove: deleteTemplate, restore: restoreTemplate }}
      renderItem={(t) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{t.name}</span>
          <span className="truncate text-sm text-muted-foreground">
            {t.items.length} {t.items.length === 1 ? "exercise" : "exercises"} · {templateOption(t).summary}
          </span>
        </span>
      )}
      renderForm={(props) => <TemplateForm {...props} library={library} />}
      empty={
        <EmptyState
          icon={ClipboardList}
          title="No templates yet"
          description="Add one here, or log a workout and tap “Save as template”."
        />
      }
    />
  );
}

function TemplateForm({ item, save, onSaved, library }: FormRenderProps<WorkoutTemplate> & { library: SetExercise[] }) {
  const [name, setName] = useState(item?.name ?? "");
  const [rows, setRows] = useState<Row[]>(
    () =>
      item?.items.map((i) => ({
        exercise_id: i.exercise_id,
        sets: numberToString(i.default_sets),
        reps: numberToString(i.default_reps),
      })) ?? [],
  );
  const { errors, setErrors, pending, submit } = useFormSubmit(save, onSaved);
  const byId = new Map(library.map((x) => [x.id, x]));
  const available = library.filter((x) => !rows.some((r) => r.exercise_id === x.id));

  function update(index: number, patch: Partial<Row>) {
    setRows((rs) => rs.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }
  function move(index: number, delta: -1 | 1) {
    setRows((rs) => {
      const next = [...rs];
      const [row] = next.splice(index, 1);
      next.splice(index + delta, 0, row!);
      return next;
    });
  }

  if (library.length === 0) {
    return (
      <EmptyState
        title="Add exercises first"
        description="Templates are built from your exercise library."
        action={{ href: "/settings/exercises", label: "Open Exercises" }}
      />
    );
  }

  return (
    <form
      className="flex flex-col gap-4 pb-2"
      onSubmit={(e) => {
        e.preventDefault();
        const input = {
          name,
          items: rows.map((r) => ({
            exercise_id: r.exercise_id,
            default_sets: toNumberOrNull(r.sets),
            default_reps: toNumberOrNull(r.reps),
          })),
        };
        const parsed = templateSchema.safeParse(input);
        if (!parsed.success) {
          setErrors(Object.fromEntries(parsed.error.issues.map((i) => [i.path.join("."), i.message])));
          return;
        }
        void submit(input);
      }}
    >
      <Field id="template-name" label="Name" error={errors.name}>
        <TextInput
          id="template-name"
          value={name}
          placeholder="Push day"
          onChange={(e) => setName(e.target.value)}
          autoFocus={!item}
          maxLength={80}
        />
      </Field>

      <section aria-labelledby="template-exercises" className="flex flex-col gap-2">
        <h3 id="template-exercises" className="text-sm font-medium">
          Exercises
        </h3>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Add the exercises in the order you do them.</p>
        ) : (
          <ol className="flex flex-col gap-2">
            {rows.map((r, i) => {
              const exercise = byId.get(r.exercise_id);
              const label = exercise?.name ?? "Exercise";
              return (
                <li
                  key={r.exercise_id}
                  className="flex flex-col gap-2 rounded-xl p-3 ring-1 ring-foreground/10"
                  aria-label={label}
                >
                  <div className="flex min-w-0 items-center gap-1">
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {i + 1}. {label}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      className="size-11"
                      aria-label={`Move ${label} up`}
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                    >
                      <ArrowUp aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      className="size-11"
                      aria-label={`Move ${label} down`}
                      disabled={i === rows.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      className="size-11 text-muted-foreground hover:text-destructive"
                      aria-label={`Remove ${label}`}
                      onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                    >
                      <X aria-hidden />
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field
                      id={`template-sets-${i}`}
                      label={`Sets for ${label}`}
                      error={errors[`items.${i}.default_sets`]}
                      className="[&>label]:sr-only"
                    >
                      <NumberInput
                        id={`template-sets-${i}`}
                        placeholder="Sets"
                        value={r.sets}
                        onChange={(e) => update(i, { sets: e.target.value })}
                      />
                    </Field>
                    <Field
                      id={`template-reps-${i}`}
                      label={`Reps for ${label}`}
                      error={errors[`items.${i}.default_reps`]}
                      className="[&>label]:sr-only"
                    >
                      <NumberInput
                        id={`template-reps-${i}`}
                        placeholder={exercise?.type === "strength" ? "Reps" : "Reps (optional)"}
                        value={r.reps}
                        onChange={(e) => update(i, { reps: e.target.value })}
                      />
                    </Field>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {errors.items && (
          <p role="alert" className="text-xs text-destructive">
            {errors.items}
          </p>
        )}
        {available.length > 0 && (
          <Field id="template-add-exercise" label="Add exercise">
            <NativeSelect
              id="template-add-exercise"
              value=""
              onChange={(e) => {
                const id = e.target.value;
                if (!id) return;
                setRows((rs) => [
                  ...rs,
                  { exercise_id: id, sets: "3", reps: byId.get(id)?.type === "strength" ? "10" : "" },
                ]);
                setErrors({});
              }}
            >
              <option value="">Pick an exercise…</option>
              {available.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
        <p className="text-xs text-muted-foreground">
          Starting a workout from this template fills in each exercise with the weights and reps you used last time.
          Missing an exercise?{" "}
          <Link href="/settings/exercises" className="underline underline-offset-4">
            Add it to your library
          </Link>
          .
        </p>
      </section>

      <Button type="submit" className="h-11" disabled={pending}>
        Save
      </Button>
    </form>
  );
}
