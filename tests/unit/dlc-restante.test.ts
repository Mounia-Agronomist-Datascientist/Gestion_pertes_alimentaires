import { describe, expect, it } from "vitest";
import { daysBetween, dlcGapReport, type DlcItem } from "@/domain/dlc-restante";

const item = (id: string, product: string, kg: number, daysLeft: number | null, eur = kg * 2): DlcItem => ({
  declarationId: id,
  productName: product,
  kg,
  eur,
  daysLeft,
});

describe("DLC restante des produits jetés (R51)", () => {
  it("compte les jours entre le jour jeté et la DLC", () => {
    expect(daysBetween("2026-12-03", "2026-12-04")).toBe(1);
    expect(daysBetween("2026-12-03", "2026-12-03")).toBe(0);
    expect(daysBetween("2026-12-03", "2026-11-30")).toBe(-3);
    expect(daysBetween("2026-12-31", "2027-01-02")).toBe(2);
  });

  it("range les kg par tranche, calcule les parts, l'écart moyen et les produits encore dans leur DLC", () => {
    const r = dlcGapReport(
      [
        item("a", "Crème", 3, 1),
        item("a", "Crème", 1, -2),
        item("b", "Beurre", 4, 0),
        item("c", "Lait", 2, 10),
        item("d", "Yaourt", 5, null),
      ],
      true,
    );
    expect(r.totalKg).toBe(15);
    expect(r.knownKg).toBe(10);
    expect(r.validKg).toBe(9);
    expect(r.validEur).toBe(18);
    expect(r.oneDayKg).toBe(5);
    // (3×1 + 1×−2 + 4×0 + 2×10) / 10 = 2,1 jours.
    expect(r.meanDays).toBe(2.1);
    expect(Object.fromEntries(r.buckets.map((b) => [b.key, b.kg]))).toEqual({
      depassee: 1,
      j0: 4,
      j1: 3,
      j2: 0,
      j3: 0,
      j4_7: 0,
      j8: 2,
    });
    expect(r.buckets.find((b) => b.key === "depassee")!.losses).toBe(1);
    expect(r.validProducts.map((p) => [p.name, p.kg, p.meanDays])).toEqual([
      ["Beurre", 4, 0],
      ["Crème", 3, 1],
      ["Lait", 2, 10],
    ]);
  });

  it("sans les coûts, aucun euro ; sans DLC notée, aucune moyenne", () => {
    const r = dlcGapReport([item("a", "Crème", 3, null)], false);
    expect(r.validEur).toBeNull();
    expect(r.meanDays).toBeNull();
    expect(r.knownKg).toBe(0);
  });
});
