/**
 * DLC restante des produits jetés (décision du 03/12/2026, docs/REGLES_METIER.md R51) : pertes de la Réception et du
 * Stockage, lots et DLC notés à la saisie, comparés au jour où le produit est jeté.
 */
import { inArray } from "drizzle-orm";
import * as s from "@/db/schema";
import type { Db } from "@/db/types";
import { daysBetween, type DlcItem, dlcGapReport } from "@/domain/dlc-restante";
import { LOT_ZONE_CODES } from "@/domain/lots";
import type { Period } from "@/domain/periodes";
import { type AuthUser, can } from "@/modules/auth/permissions";
import { loadFacts, type StatsFilters } from "./facts";

export async function dlcGap(db: Db, user: AuthUser, period: Period, filters: StatsFilters) {
  const withCosts = can(user, "indicators.read");
  const zones = await db
    .select({ id: s.zones.id })
    .from(s.zones)
    .where(inArray(s.zones.code, [...LOT_ZONE_CODES]));
  const zoneIds = new Set(zones.map((z) => z.id));
  // Pertes alimentaires pesées ou converties en kg ; les retours fournisseur ne sont pas des pertes.
  const facts = (await loadFacts(db, user, period, filters)).filter(
    (f) => zoneIds.has(f.zoneId) && f.food && f.netKg != null && f.netKg > 0,
  );
  const ids = [...new Set(facts.map((f) => f.id))];
  const rows = ids.length
    ? await db
        .select({ id: s.lossDeclarations.id, lots: s.lossDeclarations.lots, occurredOn: s.lossDeclarations.occurredOn })
        .from(s.lossDeclarations)
        .where(inArray(s.lossDeclarations.id, ids))
    : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const items: DlcItem[] = [];
  for (const f of facts) {
    const row = byId.get(f.id);
    const lots = row?.lots ?? [];
    const total = lots.reduce((a, l) => a + l.quantity, 0);
    const kg = f.netKg!;
    const eur = withCosts && f.cost ? f.cost.grossEur : null;
    if (!row || !lots.length || total <= 0) {
      items.push({ declarationId: f.id, productName: f.productName, kg, eur, daysLeft: null });
      continue;
    }
    // Pertes de plusieurs jours : le produit est jeté le dernier jour (la date de la perte).
    for (const l of lots) {
      const share = l.quantity / total;
      items.push({
        declarationId: f.id,
        productName: f.productName,
        kg: kg * share,
        eur: eur == null ? null : eur * share,
        daysLeft: l.dlc ? daysBetween(row.occurredOn, l.dlc) : null,
      });
    }
  }
  return { withCosts, report: dlcGapReport(items, withCosts) };
}
