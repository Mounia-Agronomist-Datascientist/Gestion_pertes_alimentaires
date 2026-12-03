import { describe, expect, it } from "vitest";
import {
  formatDlc,
  LotError,
  lotLabel,
  lotsAllowedIn,
  parseDlc,
  quantitiesWithRest,
  validateLots,
} from "@/domain/lots";

describe("lots et DLC (règle R37)", () => {
  const today = "2026-11-23";

  it("lit une DLC tapée au clavier numérique", () => {
    expect(parseDlc("25/11/26", today)).toBe("2026-11-25");
    expect(parseDlc("25/11/2026", today)).toBe("2026-11-25");
    expect(parseDlc("251126", today)).toBe("2026-11-25");
    expect(parseDlc("25112026", today)).toBe("2026-11-25");
    expect(parseDlc("5.1.27", today)).toBe("2027-01-05");
  });

  it("sans année, prend la date la plus proche d'aujourd'hui", () => {
    expect(parseDlc("27/11", today)).toBe("2026-11-27");
    expect(parseDlc("10/01", today)).toBe("2027-01-10");
    expect(parseDlc("01/10", today)).toBe("2026-10-01");
  });

  it("refuse une date qui n'existe pas", () => {
    expect(parseDlc("31/02/26", today)).toBeNull();
    expect(parseDlc("25", today)).toBeNull();
    expect(parseDlc("abc", today)).toBeNull();
  });

  it("formate et résume", () => {
    expect(formatDlc("2026-11-25")).toBe("25/11/2026");
    expect(lotLabel({ lotNumber: "A1", dlc: null })).toBe("Lot A1 · DLC non indiquée");
  });

  it("Réception et Stockage seulement", () => {
    expect(lotsAllowedIn("RECEPTION")).toBe(true);
    expect(lotsAllowedIn("STOCKAGE")).toBe(true);
    expect(lotsAllowedIn("CUISINE")).toBe(false);
  });

  it("la somme des lots fait la quantité de la perte", () => {
    const lines = [
      { lotNumber: " A1 ", dlc: "2026-11-25", quantity: 20 },
      { lotNumber: null, dlc: "2026-11-27", quantity: 20 },
      { lotNumber: "B7", dlc: null, quantity: 10 },
    ];
    expect(validateLots(50, lines)[0]!.lotNumber).toBe("A1");
    expect(() => validateLots(60, lines)).toThrow(/il reste 10 à répartir/);
    expect(() => validateLots(40, lines)).toThrow(/dépasse/);
    expect(() => validateLots(5, [{ lotNumber: " ", dlc: null, quantity: 5 }])).toThrow(LotError);
  });

  it("n° de lot ou DLC non visibles sur le produit : une ligne valable, notée comme telle (01/12/2026)", () => {
    const [line] = validateLots(5, [{ lotNumber: null, dlc: null, quantity: 5, lotHidden: true, dlcHidden: true }]);
    expect(line).toEqual({ lotNumber: null, dlc: null, quantity: 5, lotHidden: true, dlcHidden: true });
    expect(lotLabel(line!)).toBe("Lot non visible · DLC non visible");
    // Lot visible, DLC non visible.
    const [mixed] = validateLots(5, [{ lotNumber: "A1", dlc: null, quantity: 5, lotHidden: true, dlcHidden: true }]);
    expect(mixed).toEqual({ lotNumber: "A1", dlc: null, quantity: 5, dlcHidden: true });
    expect(lotLabel(mixed!)).toBe("Lot A1 · DLC non visible");
    expect(() => validateLots(5, [{ lotNumber: null, dlc: null, quantity: 5 }])).toThrow(LotError);
  });

  it("plusieurs lots : une seule quantité laissée vide prend le reste", () => {
    expect(quantitiesWithRest(10, [3, undefined, 2.5])).toEqual([3, 4.5, 2.5]);
    expect(quantitiesWithRest(10, [3, undefined, undefined])).toEqual([3, null, null]);
    expect(quantitiesWithRest(10, [12, undefined])).toEqual([12, -2]);
    expect(quantitiesWithRest(10, [4, 6])).toEqual([4, 6]);
  });

  it("DLC écrite à l'anglaise (MM/JJ/AA) ou en mois et année (MM/AA) : décision du 03/12/2026", () => {
    const today = "2026-12-03";
    expect(parseDlc("12/25/26", today, "en")).toBe("2026-12-25");
    expect(parseDlc("122526", today, "en")).toBe("2026-12-25");
    expect(parseDlc("01/05", today, "en")).toBe("2027-01-05");
    expect(parseDlc("12/25/26", today)).toBeNull(); // pas de 25e mois en français
    expect(parseDlc("05/26", today, "mois")).toBe("2026-05-31");
    expect(parseDlc("0227", today, "mois")).toBe("2027-02-28");
    expect(parseDlc("02/2028", today, "mois")).toBe("2028-02-29");
    expect(parseDlc("13/26", today, "mois")).toBeNull();
    expect(formatDlc("2026-05-31", true)).toBe("fin 05/2026");
    const [line] = validateLots(2, [{ lotNumber: "A", dlc: "2026-05-31", quantity: 2, dlcMonth: true }]);
    expect(lotLabel(line!)).toBe("Lot A · DLC fin 05/2026");
  });
});
