"use client";

import * as daily from "@/app/(app)/_actions/daily";
import * as journal from "@/app/(app)/_actions/journal";
import * as photoActions from "@/app/(app)/_actions/photos";
import * as history from "@/app/(app)/history/actions";
import * as meal from "@/app/(app)/meal/actions";
import * as plan from "@/app/(app)/plan/actions";
import * as settings from "@/app/(app)/settings/actions";
import * as agent from "@/app/(app)/settings/agent-actions";
import * as recurring from "@/app/(app)/settings/recurring/actions";
import * as spend from "@/app/(app)/spend/actions";
import * as workout from "@/app/(app)/workout/actions";
import { formatRupees } from "@/lib/spend";
import { onlineOnly, queueable } from "./queue";

/**
 * The server actions as client components call them (PRD §6 "Offline", FR-MOB-7).
 * - Logging actions (owner decision): queued offline and replayed in order through the same server action.
 * - Everything else (settings, libraries, planning, deletes): online only; offline they return
 *   "You're offline…" as a normal failed Result, so the caller's error toast shows it.
 * Reads (search, last set prefill) are exported unchanged.
 */

const water = (delta: number) => `${delta > 0 ? "+" : "−"}${Math.abs(delta)} ml water`;
const named = (input: unknown, fallback: string) => {
  const name = (input as { name?: unknown; title?: unknown } | null)?.name ?? (input as { title?: unknown })?.title;
  return typeof name === "string" && name.trim() ? `${fallback} “${name.trim()}”` : fallback;
};
const STATUS_LABEL: Record<string, string> = {
  done: "Task done",
  skipped: "Task skipped",
  todo: "Task reopened",
  doing: "Task started",
};

// ---------------------------------------------------------------------------------------------- queued (logging)

export const addTodayTask = queueable(
  "task.add",
  (meta, input: unknown, unplanned: boolean) => daily.addTodayTask(input, unplanned, meta),
  ([input]) => named(input, "Add task"),
);
export const setTaskStatus = queueable(
  "task.status",
  (meta, id: string, status: string, reason?: string | null) => daily.setTaskStatus(id, status, reason, meta),
  ([, status]) => STATUS_LABEL[status] ?? "Task status",
);
export const startTimer = queueable(
  "timer.start",
  (meta, taskId: string) => daily.startTimer(taskId, meta),
  () => "Start timer",
);
export const stopTimer = queueable(
  "timer.stop",
  (meta) => daily.stopTimer(meta),
  () => "Stop timer",
);
export const setMoodEnergy = queueable(
  "mood",
  (meta, dayId: string, input: unknown) => daily.setMoodEnergy(dayId, input, meta),
  () => "Mood and energy",
);
export const setTrackerValue = queueable(
  "tracker",
  (meta, input: unknown) => journal.setTrackerValue(input, meta),
  () => "Tracker value",
);
export const setHabitValue = queueable(
  "habit.value",
  (meta, input: unknown) => journal.setHabitValue(input, meta),
  () => "Habit amount",
);
export const toggleHabit = queueable(
  "habit.toggle",
  (meta, input: unknown) => history.toggleHabit(input, meta),
  () => "Habit check",
);
export const saveTodayMetrics = queueable(
  "metrics",
  (meta, dayId: string, input: unknown) => history.saveTodayMetrics(dayId, input, meta),
  () => "Body metrics",
);
export const addWaterAction = queueable(
  "water.add",
  (meta, dayId: string, deltaMl: number) => meal.addWaterAction(dayId, deltaMl, meta),
  ([, delta]) => water(delta),
);
export const addWaterTodayAction = queueable(
  "water.today",
  (meta, deltaMl: number) => meal.addWaterTodayAction(deltaMl, meta),
  ([delta]) => water(delta),
);
export const createMealAction = queueable(
  "meal.create",
  (meta, input: unknown = {}) => meal.createMealAction(input, meta),
  () => "New meal",
);
export const logSpendAction = queueable(
  "spend.add",
  (meta, input: unknown) => spend.logSpendAction(input, meta),
  ([input]) => {
    const paise = (input as { amount_paise?: unknown } | null)?.amount_paise;
    return typeof paise === "number" ? `Spend ${formatRupees(paise)}` : "Spend";
  },
);
export const addItemAction = queueable(
  "item.add",
  (meta, mealId: string, input: unknown) => meal.addItemAction(mealId, input, meta),
  ([, input]) => named(input, "Add item"),
);
export const updateItemAction = queueable(
  "item.update",
  (meta, itemId: string, input: unknown) => meal.updateItemAction(itemId, input, meta),
  ([, input]) => named(input, "Edit item"),
);
export const scaleItemAction = queueable(
  "item.scale",
  (meta, itemId: string, scale: number) => meal.scaleItemAction(itemId, scale, meta),
  ([, scale]) => `Item ×${scale}`,
);
export const addSet = queueable(
  "set.add",
  (meta, ref: { workout_id: string; exercise_id: string }, input: unknown) => workout.addSet(ref, input, meta),
  () => "Log set",
);
export const updateSet = queueable(
  "set.update",
  (meta, id: string, input: unknown) => workout.updateSet(id, input, meta),
  () => "Edit set",
);

// ---------------------------------------------------------------------------------------------- online only

export const updateTask = onlineOnly(daily.updateTask);
export const deleteTask = onlineOnly(daily.deleteTask);
export const restoreTask = onlineOnly(daily.restoreTask);
export const addTomorrowTask = onlineOnly(daily.addTomorrowTask);
export const carryOverToTomorrow = onlineOnly(daily.carryOverToTomorrow);
export const addTimeEntry = onlineOnly(daily.addTimeEntry);
export const updateTimeEntry = onlineOnly(daily.updateTimeEntry);
export const deleteTimeEntry = onlineOnly(daily.deleteTimeEntry);
export const restoreTimeEntry = onlineOnly(daily.restoreTimeEntry);
export const saveReflection = onlineOnly(daily.saveReflection);
export const closeDay = onlineOnly(daily.closeDay);
export const reopenDay = onlineOnly(daily.reopenDay);
export const addNote = onlineOnly(daily.addNote);
export const updateNote = onlineOnly(daily.updateNote);
export const deleteNote = onlineOnly(daily.deleteNote);
export const restoreNote = onlineOnly(daily.restoreNote);

export const addTag = onlineOnly(journal.addTag);
export const removeTag = onlineOnly(journal.removeTag);
export const createTag = onlineOnly(journal.createTag);
export const renameTag = onlineOnly(journal.renameTag);
export const deleteTag = onlineOnly(journal.deleteTag);
export const restoreTag = onlineOnly(journal.restoreTag);

export const saveDayEntry = onlineOnly(history.saveDayEntry);

export const updateMealAction = onlineOnly(meal.updateMealAction);
export const deleteMealAction = onlineOnly(meal.deleteMealAction);
export const restoreMealAction = onlineOnly(meal.restoreMealAction);
export const purgeMealAction = onlineOnly(meal.purgeMealAction);
export const deleteItemAction = onlineOnly(meal.deleteItemAction);
export const restoreItemAction = onlineOnly(meal.restoreItemAction);
export const addFoodAction = onlineOnly(meal.addFoodAction);
export const saveItemToFoodsAction = onlineOnly(meal.saveItemToFoodsAction);
export const saveComboAction = onlineOnly(meal.saveComboAction);
export const deletePhotoAction = onlineOnly(meal.deletePhotoAction);
export const restorePhotoAction = onlineOnly(meal.restorePhotoAction);
export const purgePhotoAction = onlineOnly(meal.purgePhotoAction);
export const setPhotoCaptionAction = onlineOnly(photoActions.setPhotoCaptionAction);
export const suggestMealItemsAction = onlineOnly(photoActions.suggestMealItemsAction);
export const addSuggestedItemsAction = onlineOnly(photoActions.addSuggestedItemsAction);
export const setPhotoAiEnabledAction = onlineOnly(photoActions.setPhotoAiEnabledAction);
export const todayPhotoTargetAction = onlineOnly(photoActions.todayPhotoTargetAction);
export const addOffFoodAction = onlineOnly(meal.addOffFoodAction);
export const saveOffFoodAction = onlineOnly(meal.saveOffFoodAction);
export const searchFoodsAction = meal.searchFoodsAction;

export const planWorkout = onlineOnly(plan.planWorkout);
export const startPlannedWorkout = onlineOnly(plan.startPlannedWorkout);
export const addPlannedMealItem = onlineOnly(plan.addPlannedMealItem);
export const removePlannedMealItem = onlineOnly(plan.removePlannedMealItem);
export const restorePlannedMealItem = onlineOnly(plan.restorePlannedMealItem);
export const rescheduleTask = onlineOnly(plan.rescheduleTask);

export const updateSpendAction = onlineOnly(spend.updateSpendAction);
export const deleteSpendAction = onlineOnly(spend.deleteSpendAction);
export const restoreSpendAction = onlineOnly(spend.restoreSpendAction);

export const saveProfile = onlineOnly(settings.saveProfile);
export const createCategory = onlineOnly(settings.createCategory);
export const updateCategory = onlineOnly(settings.updateCategory);
export const deleteCategory = onlineOnly(settings.deleteCategory);
export const restoreCategory = onlineOnly(settings.restoreCategory);
export const createSpendCategory = onlineOnly(settings.createSpendCategory);
export const updateSpendCategory = onlineOnly(settings.updateSpendCategory);
export const deleteSpendCategory = onlineOnly(settings.deleteSpendCategory);
export const restoreSpendCategory = onlineOnly(settings.restoreSpendCategory);
export const createExercise = onlineOnly(settings.createExercise);
export const updateExercise = onlineOnly(settings.updateExercise);
export const deleteExercise = onlineOnly(settings.deleteExercise);
export const restoreExercise = onlineOnly(settings.restoreExercise);
export const createFood = onlineOnly(settings.createFood);
export const updateFood = onlineOnly(settings.updateFood);
export const deleteFood = onlineOnly(settings.deleteFood);
export const restoreFood = onlineOnly(settings.restoreFood);
export const createHabit = onlineOnly(settings.createHabit);
export const updateHabit = onlineOnly(settings.updateHabit);
export const deleteHabit = onlineOnly(settings.deleteHabit);
export const restoreHabit = onlineOnly(settings.restoreHabit);
export const createTracker = onlineOnly(settings.createTracker);
export const updateTracker = onlineOnly(settings.updateTracker);
export const deleteTracker = onlineOnly(settings.deleteTracker);
export const restoreTracker = onlineOnly(settings.restoreTracker);
export const createTemplate = onlineOnly(settings.createTemplate);
export const updateTemplate = onlineOnly(settings.updateTemplate);
export const deleteTemplate = onlineOnly(settings.deleteTemplate);
export const restoreTemplate = onlineOnly(settings.restoreTemplate);

export const createApiToken = onlineOnly(agent.createApiToken);
export const revokeApiToken = onlineOnly(agent.revokeApiToken);
export const undoAgentActivity = onlineOnly(agent.undoAgentActivity);

export const createRule = onlineOnly(recurring.createRule);
export const updateRule = onlineOnly(recurring.updateRule);
export const deleteRule = onlineOnly(recurring.deleteRule);
export const restoreRule = onlineOnly(recurring.restoreRule);

export const setGymStatus = onlineOnly(workout.setGymStatus);
export const startWorkout = onlineOnly(workout.startWorkout);
export const finishWorkout = onlineOnly(workout.finishWorkout);
export const saveWorkoutDetails = onlineOnly(workout.saveWorkoutDetails);
export const deleteWorkout = onlineOnly(workout.deleteWorkout);
export const restoreWorkout = onlineOnly(workout.restoreWorkout);
export const deleteSet = onlineOnly(workout.deleteSet);
export const restoreSet = onlineOnly(workout.restoreSet);
export const createExerciseInline = onlineOnly(workout.createExerciseInline);
export const startWorkoutFromTemplate = onlineOnly(workout.startWorkoutFromTemplate);
export const saveWorkoutAsTemplate = onlineOnly(workout.saveWorkoutAsTemplate);
export const lastSetValues = workout.lastSetValues;
