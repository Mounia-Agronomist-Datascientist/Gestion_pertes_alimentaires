import { describe, expect, it } from "vitest";
import { isWeekend, lossDays, periodStartError } from "@/domain/periode-perte";

describe("pertes de plusieurs jours (R5 quater)", () => {
  it("une perte d'un seul jour compte ce jour-là, même un samedi", () => {
    expect(lossDays("2026-11-28", null)).toEqual(["2026-11-28"]);
  });

  it("répartit sur les jours de la période sans le samedi ni le dimanche (décision du 01/12/2026)", () => {
    expect(isWeekend("2026-11-28")).toBe(true);
    expect(isWeekend("2026-11-29")).toBe(true);
    expect(isWeekend("2026-11-30")).toBe(false);
    // Du jeudi 26/11 au lundi 30/11 : jeudi, vendredi, lundi.
    expect(lossDays("2026-11-30", "2026-11-26")).toEqual(["2026-11-26", "2026-11-27", "2026-11-30"]);
    // Deux semaines entières : 10 jours ouvrés.
    expect(lossDays("2026-11-27", "2026-11-14")).toHaveLength(10);
  });

  it("une période faite seulement d'un week-end compte sur le jour de la perte", () => {
    expect(lossDays("2026-11-29", "2026-11-28")).toEqual(["2026-11-29"]);
  });

  it("contrôle de la période inchangé : avant la date de la perte, 14 jours au plus", () => {
    expect(periodStartError("2026-11-30", "2026-11-30")).toMatch(/avant/);
    expect(periodStartError("2026-11-30", "2026-11-16")).toMatch(/14 jours/);
    expect(periodStartError("2026-11-30", "2026-11-17")).toBeNull();
  });
});
