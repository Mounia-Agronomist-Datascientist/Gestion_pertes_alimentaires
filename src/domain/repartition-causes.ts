/**
 * Salle des cartons, poste « Barquettes jetées » (décision du 27/11/2026) : une perte se répartit entre plusieurs
 * causes, et chaque cause entre la poubelle des Alchimistes et « En attente de répartition ». Chaque cause devient une
 * perte à part (même produit, même jour), avec sa quantité et ses destinations : les statistiques par cause et par
 * destination restent justes.
 */
import { SPLIT_TOLERANCE } from "./destinations";
import { roundQuantity } from "./nombres";

/** Quantités tapées : cause → destination → texte saisi. */
export type CauseGrid = Record<string, Record<string, string>>;

export interface CauseLine {
  causeId: string;
  /** Quantité de la cause (somme de ses destinations), dans l'unité de la quantité nette. */
  total: number;
  destinations: { destinationId: string; quantity: number }[];
}

/** Lecture d'un nombre tapé (« 2,5 ») ; null si vide ou illisible. */
export function parseQuantity(text: string | undefined): number | null {
  const t = (text ?? "").trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Causes qui ont au moins une quantité, dans l'ordre donné ; les cases vides ou à 0 sont ignorées. */
export function causeLinesOf(grid: CauseGrid, causeOrder: readonly string[]): CauseLine[] {
  const lines: CauseLine[] = [];
  for (const causeId of causeOrder) {
    const destinations = Object.entries(grid[causeId] ?? {})
      .map(([destinationId, text]) => ({ destinationId, quantity: parseQuantity(text) ?? 0 }))
      .filter((d) => d.quantity > 0);
    if (!destinations.length) continue;
    lines.push({ causeId, total: roundQuantity(destinations.reduce((s, d) => s + d.quantity, 0)), destinations });
  }
  return lines;
}

export type CauseSplitStatus =
  | { status: "vide" }
  | { status: "invalide"; message: string }
  | { status: "reste"; remaining: number }
  | { status: "trop"; excess: number }
  | { status: "ok" };

/**
 * Contrôle de la répartition : la somme de toutes les cases doit faire exactement la quantité perdue (pas d'écart
 * justifié ici, contrairement à une répartition simple entre destinations).
 */
export function checkCauseSplit(total: number, grid: CauseGrid): CauseSplitStatus {
  let sum = 0;
  let filled = false;
  for (const row of Object.values(grid))
    for (const text of Object.values(row)) {
      if (!(text ?? "").trim()) continue;
      const n = parseQuantity(text);
      if (n == null || n < 0) return { status: "invalide", message: `Quantité « ${text} » illisible` };
      if (n > 0) filled = true;
      sum += n;
    }
  if (!filled) return { status: "vide" };
  const remaining = roundQuantity(total - sum);
  if (remaining > SPLIT_TOLERANCE) return { status: "reste", remaining };
  if (remaining < -SPLIT_TOLERANCE) return { status: "trop", excess: -remaining };
  return { status: "ok" };
}

/** Total par destination, toutes causes confondues (n° de poubelle, récapitulatif). */
export function destinationTotals(lines: readonly CauseLine[]): { destinationId: string; quantity: number }[] {
  const totals = new Map<string, number>();
  for (const l of lines)
    for (const d of l.destinations) totals.set(d.destinationId, (totals.get(d.destinationId) ?? 0) + d.quantity);
  return [...totals].map(([destinationId, quantity]) => ({ destinationId, quantity: roundQuantity(quantity) }));
}

/** Grille de départ d'une perte existante (correction, ligne de série) : sa cause et ses destinations. */
export function gridOf(
  causeId: string | null | undefined,
  destinations: readonly { destinationId: string; quantity: string }[] | undefined,
): CauseGrid {
  if (!causeId || !destinations?.length) return {};
  return { [causeId]: Object.fromEntries(destinations.map((d) => [d.destinationId, d.quantity])) };
}
