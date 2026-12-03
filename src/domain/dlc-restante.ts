/**
 * DLC restante des produits jetés (décision du 03/12/2026) : écart entre la DLC notée sur le lot et le jour où le
 * produit est jeté. Un produit jeté encore dans sa DLC aurait pu être cuisiné : une sous-recette se garde 3 jours à
 * partir de sa fabrication, au frais et couverte (règle de l'entreprise). Les kg et les euros d'une perte à plusieurs
 * lots sont répartis selon la quantité de chaque lot.
 */

/** Morceau de perte : un lot (ou la perte entière, sans lot), avec son écart en jours ; null : DLC inconnue. */
export interface DlcItem {
  declarationId: string;
  productName: string;
  kg: number;
  eur: number | null;
  /** DLC − jour où le produit est jeté, en jours (négatif : DLC dépassée). */
  daysLeft: number | null;
}

export interface DlcBucket {
  key: string;
  label: string;
  kg: number;
  eur: number | null;
  /** Pertes (déclarations) dont au moins un lot tombe dans la tranche. */
  losses: number;
}

export interface DlcGapReport {
  /** Kg de pertes de la Réception et du Stockage sur la période (avec ou sans DLC). */
  totalKg: number;
  /** Kg dont la DLC est notée. */
  knownKg: number;
  /** Kg encore dans leur DLC le jour où ils sont jetés (0 jour ou plus). */
  validKg: number;
  validEur: number | null;
  /** Kg avec au moins 1 jour de DLC restant. */
  oneDayKg: number;
  /** Écart moyen en jours, pondéré par les kg (DLC connue). */
  meanDays: number | null;
  buckets: DlcBucket[];
  /** Produits jetés encore dans leur DLC, les plus lourds d'abord. */
  validProducts: { name: string; kg: number; eur: number | null; losses: number; meanDays: number }[];
}

const BUCKETS: { key: string; label: string; test: (d: number) => boolean }[] = [
  { key: "depassee", label: "DLC dépassée", test: (d) => d < 0 },
  { key: "j0", label: "DLC le jour même", test: (d) => d === 0 },
  { key: "j1", label: "Encore 1 jour", test: (d) => d === 1 },
  { key: "j2", label: "Encore 2 jours", test: (d) => d === 2 },
  { key: "j3", label: "Encore 3 jours", test: (d) => d === 3 },
  { key: "j4_7", label: "Encore 4 à 7 jours", test: (d) => d >= 4 && d <= 7 },
  { key: "j8", label: "Encore plus de 7 jours", test: (d) => d > 7 },
];

const round = (n: number, digits = 3) => Math.round(n * 10 ** digits) / 10 ** digits;

/** Jours entre la date où le produit est jeté et sa DLC (AAAA-MM-JJ). */
export function daysBetween(thrownOn: string, dlc: string): number {
  return Math.round((Date.parse(`${dlc}T12:00:00Z`) - Date.parse(`${thrownOn}T12:00:00Z`)) / 86_400_000);
}

export function dlcGapReport(items: readonly DlcItem[], withCosts: boolean): DlcGapReport {
  const sumKg = (list: readonly DlcItem[]) => round(list.reduce((a, i) => a + i.kg, 0));
  const sumEur = (list: readonly DlcItem[]) =>
    withCosts ? Math.round(list.reduce((a, i) => a + (i.eur ?? 0), 0) * 100) / 100 : null;
  const known = items.filter((i) => i.daysLeft != null);
  const valid = known.filter((i) => i.daysLeft! >= 0);
  const knownKg = sumKg(known);
  const meanDays = knownKg > 0 ? round(known.reduce((a, i) => a + i.kg * i.daysLeft!, 0) / knownKg, 1) : null;

  const byProduct = new Map<string, DlcItem[]>();
  for (const i of valid) byProduct.set(i.productName, [...(byProduct.get(i.productName) ?? []), i]);

  return {
    totalKg: sumKg(items),
    knownKg,
    validKg: sumKg(valid),
    validEur: sumEur(valid),
    oneDayKg: sumKg(known.filter((i) => i.daysLeft! >= 1)),
    meanDays,
    buckets: BUCKETS.map((b) => {
      const mine = known.filter((i) => b.test(i.daysLeft!));
      return {
        key: b.key,
        label: b.label,
        kg: sumKg(mine),
        eur: sumEur(mine),
        losses: new Set(mine.map((i) => i.declarationId)).size,
      };
    }),
    validProducts: [...byProduct]
      .map(([name, list]) => {
        const kg = sumKg(list);
        return {
          name,
          kg,
          eur: sumEur(list),
          losses: new Set(list.map((i) => i.declarationId)).size,
          meanDays: kg > 0 ? round(list.reduce((a, i) => a + i.kg * i.daysLeft!, 0) / kg, 1) : 0,
        };
      })
      .sort((a, b) => b.kg - a.kg || a.name.localeCompare(b.name))
      .slice(0, 10),
  };
}
