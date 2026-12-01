/**
 * Pertes de plusieurs jours jetées en une fois (décision du 26/11/2026) : par exemple à la Réception, en sous-effectif,
 * les pertes de trois jours jetées le quatrième. On indique le premier jour ; le dernier est la date de la perte. Dans
 * les statistiques, les kg et les euros sont répartis à parts égales sur chaque jour de la période, hors week-end.
 */
import { addDays } from "./semaine-production";

/** 14 jours au plus (le premier jour est au plus 13 jours avant le dernier). */
export const MAX_PERIOD_DAYS = 14;

/** Samedi ou dimanche (date locale AAAA-MM-JJ). */
export function isWeekend(day: string): boolean {
  const d = new Date(`${day}T12:00:00Z`).getUTCDay();
  return d === 0 || d === 6;
}

/**
 * Jours d'une perte : le seul jour de la perte, ou chaque jour de la période (du premier au dernier) **hors samedi et
 * dimanche** (décision du 01/12/2026). Une période faite seulement d'un week-end compte sur le jour de la perte.
 */
export function lossDays(occurredOn: string, periodStart: string | null | undefined): string[] {
  if (!periodStart || periodStart >= occurredOn) return [occurredOn];
  const days: string[] = [];
  for (let d = periodStart, n = 0; d <= occurredOn && n < MAX_PERIOD_DAYS; d = addDays(d, 1), n++)
    if (!isWeekend(d)) days.push(d);
  return days.length ? days : [occurredOn];
}

/** Erreur de saisie de la période, ou null. */
export function periodStartError(occurredOn: string, periodStart: string | null | undefined): string | null {
  if (!periodStart) return null;
  if (periodStart >= occurredOn) return "Le premier jour de la période doit être avant la date de la perte";
  if (periodStart < addDays(occurredOn, -(MAX_PERIOD_DAYS - 1)))
    return `Une période de ${MAX_PERIOD_DAYS} jours au plus`;
  return null;
}
