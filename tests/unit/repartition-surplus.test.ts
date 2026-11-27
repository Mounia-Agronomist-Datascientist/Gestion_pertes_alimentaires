import { describe, expect, it } from "vitest";
import { flashTrays, trayStock } from "@/domain/repartition-surplus";

describe("barquettes en attente de répartition (27/11/2026)", () => {
  const days = new Set(["2026-11-19", "2026-11-20", "2026-11-23", "2026-11-24"]);

  it("entrées moins sorties ; rien d'office tant que le jour n'est pas terminé", () => {
    const r = trayStock({
      inflows: [{ date: "2026-11-24", trays: 40 }],
      outflows: [{ date: "2026-11-24", trays: 10, kind: "jete" }],
      productionDays: days,
      today: "2026-11-24",
    });
    expect(r).toEqual({ stock: 30, autoStaff: [], totalIn: 40, totalOut: 10 });
  });

  it("jour de production terminé sans personnel noté : 300 au personnel, dans la limite du stock", () => {
    const r = trayStock({
      inflows: [
        { date: "2026-11-19", trays: 500 },
        { date: "2026-11-20", trays: 80 },
      ],
      outflows: [{ date: "2026-11-20", trays: 50, kind: "tgtg" }],
      productionDays: days,
      today: "2026-11-23",
    });
    // 19/11 : 500 → 300 au personnel, reste 200 ; 20/11 : +80 −50 = 230 → 230 au personnel, reste 0.
    expect(r.autoStaff).toEqual([
      { date: "2026-11-19", trays: 300 },
      { date: "2026-11-20", trays: 230 },
    ]);
    expect(r.stock).toBe(0);
  });

  it("personnel noté ce jour-là : rien d'office ; un jour non travaillé non plus", () => {
    const r = trayStock({
      inflows: [{ date: "2026-11-19", trays: 100 }],
      outflows: [{ date: "2026-11-19", trays: 20, kind: "personnel" }],
      productionDays: new Set(["2026-11-19"]),
      today: "2026-11-22",
    });
    expect(r.autoStaff).toEqual([]);
    expect(r.stock).toBe(80);
  });

  it("plus de barquettes notées que d'attente : stock négatif, signalé", () => {
    const r = trayStock({
      inflows: [{ date: "2026-11-24", trays: 10 }],
      outflows: [{ date: "2026-11-24", trays: 12, kind: "linkee" }],
      productionDays: days,
      today: "2026-11-24",
    });
    expect(r.stock).toBe(-2);
  });

  it("barquettes d'une vente flash d'après la formule", () => {
    expect(flashTrays("12P / 12P + PDJ", 41, 18)).toEqual({ trays: 492, breakfastTrays: 90 });
    expect(flashTrays("10P", 70, 0)).toEqual({ trays: 700, breakfastTrays: 0 });
    expect(flashTrays("Box", 3, 0)).toBeNull();
  });
});
