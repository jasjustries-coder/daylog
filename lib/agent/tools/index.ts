import "server-only";

import type { AgentTool } from "../registry";
import { addNote } from "./add-note";
import { addTask } from "./add-task";
import { deleteTask } from "./delete-task";
import { exportData } from "./export-data";
import { getDay } from "./get-day";
import { getInsightsTool } from "./get-insights";
import { listDays } from "./list-days";
import { logMetrics } from "./log-metrics";
import { logTimeEntry } from "./log-time-entry";
import { logMeal, saveFood, updateMealTool } from "./meals";
import { getPhotoUploadUrl } from "./photo-upload";
import { planDay } from "./plan-day";
import { searchTool } from "./search";
import { searchFoodsTool } from "./search-foods";
import { suggestMealItemsTool } from "./suggest-meal-items";
import { listSpendsTool, logSpend } from "./spends";
import { listTrackersTool, setTrackerValueTool } from "./trackers";
import { startTimerTool, stopTimerTool } from "./timer";
import { updateTaskTool } from "./update-task";
import { logWorkout, updateWorkout } from "./workouts";
import { writeReflection } from "./write-reflection";

/**
 * Every registered tool. MCP (`tools/list`, `tools/call`), REST (`POST /api/v1/<name>`) and the OpenAPI spec are all
 * generated from this list, so adding a tool is one file plus one line here.
 */
export const TOOLS: readonly AgentTool[] = [
  getDay,
  listDays,
  searchTool,
  searchFoodsTool,
  getInsightsTool,
  listSpendsTool,
  listTrackersTool,
  planDay,
  addTask,
  updateTaskTool,
  deleteTask,
  startTimerTool,
  stopTimerTool,
  logTimeEntry,
  logWorkout,
  updateWorkout,
  logMeal,
  updateMealTool,
  saveFood,
  logMetrics,
  logSpend,
  setTrackerValueTool,
  writeReflection,
  addNote,
  getPhotoUploadUrl,
  suggestMealItemsTool,
  exportData,
] as unknown as readonly AgentTool[];

const BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

export function findTool(name: string): AgentTool | undefined {
  return BY_NAME.get(name);
}
