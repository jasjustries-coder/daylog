import {
  Activity,
  Camera,
  Droplet,
  Dumbbell,
  ImagePlus,
  IndianRupee,
  ListTodo,
  NotebookPen,
  type LucideIcon,
} from "lucide-react";

export type QuickAddId = "task" | "meal" | "water" | "spend" | "workout" | "note" | "metric" | "photo";

/**
 * Entries of the Today quick-add sheet (PRD §6). Feature slices plug in by pointing `href` at their
 * route or sheet and flipping `ready` to true; the sheet renders "Soon" for entries not ready yet.
 */
export type QuickAddAction = {
  id: QuickAddId;
  label: string;
  description: string;
  icon: LucideIcon;
  href: string;
  ready: boolean;
};

export const QUICK_ADD_ACTIONS: readonly QuickAddAction[] = [
  { id: "task", label: "Task", description: "Add an unplanned task", icon: ListTodo, href: "/?add=task", ready: true },
  { id: "meal", label: "Meal", description: "Camera first, then items", icon: Camera, href: "/#food", ready: true },
  // One tap logs a glass (FR-FOOD-6); the sheet runs it in place instead of navigating.
  { id: "water", label: "Water", description: "Add 250 ml", icon: Droplet, href: "/#food", ready: true },
  // Opens the "Spent today" sheet with the amount focused (FR-SPEND-1): +, Spend, amount, Save.
  {
    id: "spend",
    label: "Spend",
    description: "Amount in ₹ and a category",
    icon: IndianRupee,
    href: "/?log=spend",
    ready: true,
  },
  {
    id: "workout",
    label: "Workout",
    description: "Start a session",
    icon: Dumbbell,
    href: "/workout/new",
    ready: true,
  },
  {
    id: "note",
    label: "Note",
    description: "Jot something down",
    icon: NotebookPen,
    href: "/reflect?add=note",
    ready: true,
  },
  {
    id: "metric",
    label: "Metric",
    description: "Weight, sleep, steps",
    icon: Activity,
    href: "/?log=metric",
    ready: true,
  },
  // Camera first (FR-GYM-9): the sheet opens the camera in place and attaches the photo to today.
  {
    id: "photo",
    label: "Photo of the day",
    description: "Camera first, caption later",
    icon: ImagePlus,
    href: "/#day-photos",
    ready: true,
  },
];
