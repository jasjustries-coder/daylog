import { Section } from "./section";
import type { TodaySectionProps } from "./types";

/** Mood and energy 1–5 (FR-JRNL-2). Placeholder until the reflect slice adds the pickers. */
export function MoodEnergy({ day }: TodaySectionProps) {
  return (
    <Section title="Mood & energy" id="mood">
      <dl className="grid grid-cols-2 gap-3">
        <div>
          <dt className="text-sm text-muted-foreground">Mood</dt>
          <dd className="text-lg font-semibold tabular-nums">{day.mood ? `${day.mood}/5` : "–"}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted-foreground">Energy</dt>
          <dd className="text-lg font-semibold tabular-nums">{day.energy ? `${day.energy}/5` : "–"}</dd>
        </div>
      </dl>
    </Section>
  );
}
