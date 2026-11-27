/**
 * Barquettes « en attente de répartition » (salle des cartons, décisions du 27/11/2026).
 *
 * - Entrées : barquettes déclarées en salle des cartons vers « En attente de répartition », à la date de la perte.
 * - Sorties : ce que le collègue note sur la page de répartition — ventes Too Good To Go, ventes flash, collectes
 *   Linkee, barquettes données au personnel, barquettes jetées (poubelle des Alchimistes).
 * - Personnel par défaut : un jour de production terminé sans rien de noté pour le personnel, 300 barquettes sont
 *   comptées au personnel, dans la limite de ce qui reste en attente ce jour-là.
 * Le stock peut devenir négatif si plus de barquettes sont notées que d'attente : signalé, jamais bloquant.
 */
import { roundQuantity } from "./nombres";

export const STAFF_TRAYS_PER_DAY = 300;

export type OutflowKind = "personnel" | "jete" | "tgtg" | "vente_flash" | "linkee";

export const OUTFLOW_LABELS: Record<OutflowKind, string> = {
  personnel: "Personnel",
  jete: "Jetées (Alchimistes)",
  tgtg: "Too Good To Go",
  vente_flash: "Vente flash",
  linkee: "Linkee",
};

export interface TrayFlow {
  date: string;
  trays: number;
}

export interface StockResult {
  /** Barquettes encore en attente aujourd'hui (négatif : plus de barquettes notées que déclarées en attente). */
  stock: number;
  /** Barquettes comptées d'office au personnel, par jour. */
  autoStaff: TrayFlow[];
  /** Barquettes entrées en attente et sorties, au total. */
  totalIn: number;
  totalOut: number;
}

export function trayStock(input: {
  inflows: readonly TrayFlow[];
  outflows: readonly (TrayFlow & { kind: OutflowKind })[];
  productionDays: ReadonlySet<string>;
  today: string;
}): StockResult {
  const byDay = new Map<string, { in: number; out: number; staffNoted: boolean }>();
  const day = (d: string) => {
    let v = byDay.get(d);
    if (!v) byDay.set(d, (v = { in: 0, out: 0, staffNoted: false }));
    return v;
  };
  for (const f of input.inflows) day(f.date).in += f.trays;
  for (const f of input.outflows) {
    const v = day(f.date);
    v.out += f.trays;
    if (f.kind === "personnel") v.staffNoted = true;
  }
  const firstIn = input.inflows.map((f) => f.date).sort()[0];
  // Jours de production après la première entrée en attente : le personnel par défaut s'y applique.
  for (const d of input.productionDays) if (firstIn && d >= firstIn && d < input.today) day(d);

  let stock = 0;
  let totalIn = 0;
  let totalOut = 0;
  const autoStaff: TrayFlow[] = [];
  for (const d of [...byDay.keys()].sort()) {
    if (d > input.today) continue;
    const v = byDay.get(d)!;
    stock += v.in - v.out;
    totalIn += v.in;
    totalOut += v.out;
    if (input.productionDays.has(d) && d < input.today && !v.staffNoted) {
      const auto = Math.min(STAFF_TRAYS_PER_DAY, Math.max(0, stock));
      if (auto > 0) {
        autoStaff.push({ date: d, trays: roundQuantity(auto) });
        stock -= auto;
        totalOut += auto;
      }
    }
  }
  return {
    stock: roundQuantity(stock),
    autoStaff,
    totalIn: roundQuantity(totalIn),
    totalOut: roundQuantity(totalOut),
  };
}

/**
 * Barquettes d'une vente flash : boxes × barquettes par box (« 10P », « 12P / 12P + PDJ » → 10, 12), plus 5
 * barquettes de petit-déjeuner par box « avec PDJ » (R18). null si la formule ne dit pas le nombre par box.
 */
export function flashTrays(formula: string, boxes: number, breakfastBoxes: number) {
  const perBox = Number(
    formula
      .normalize("NFD")
      .toLowerCase()
      .match(/(\d+)\s*p\b/)?.[1] ?? NaN,
  );
  if (!Number.isFinite(perBox)) return null;
  return { trays: boxes * perBox, breakfastTrays: breakfastBoxes * 5 };
}
