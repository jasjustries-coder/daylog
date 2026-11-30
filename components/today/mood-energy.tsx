import { MoodEnergyPicker } from "./mood-energy-picker";
import { Section } from "./section";
import type { TodaySectionProps } from "./types";

/** Mood and energy 1–5 (FR-JRNL-2), also editable on Reflect. */
export function MoodEnergy({ day }: TodaySectionProps) {
  return (
    <Section title="Mood & energy" id="mood">
      <MoodEnergyPicker dayId={day.id} mood={day.mood} energy={day.energy} />
    </Section>
  );
}
