import { describe, expect, it } from "vitest";
import { causeLinesOf, checkCauseSplit, destinationTotals, gridOf } from "@/domain/repartition-causes";

describe("répartition par cause en salle des cartons (27/11/2026)", () => {
  const order = ["tests", "poids", "integrite"];

  it("une ligne par cause remplie, dans l'ordre des causes ; cases vides ou à 0 ignorées", () => {
    const grid = {
      integrite: { poubelle: "3", attente: "2" },
      tests: { poubelle: "2", attente: "" },
      poids: { poubelle: "0", attente: "3" },
    };
    expect(causeLinesOf(grid, order)).toEqual([
      { causeId: "tests", total: 2, destinations: [{ destinationId: "poubelle", quantity: 2 }] },
      { causeId: "poids", total: 3, destinations: [{ destinationId: "attente", quantity: 3 }] },
      {
        causeId: "integrite",
        total: 5,
        destinations: [
          { destinationId: "poubelle", quantity: 3 },
          { destinationId: "attente", quantity: 2 },
        ],
      },
    ]);
    expect(checkCauseSplit(10, grid)).toEqual({ status: "ok" });
    expect(destinationTotals(causeLinesOf(grid, order))).toEqual([
      { destinationId: "poubelle", quantity: 5 },
      { destinationId: "attente", quantity: 5 },
    ]);
  });

  it("la somme doit faire exactement la perte, en barquettes ou en kg", () => {
    expect(checkCauseSplit(10, {})).toEqual({ status: "vide" });
    expect(checkCauseSplit(10, { tests: { poubelle: "4" } })).toEqual({ status: "reste", remaining: 6 });
    expect(checkCauseSplit(10, { tests: { poubelle: "12" } })).toEqual({ status: "trop", excess: 2 });
    expect(checkCauseSplit(2.5, { tests: { poubelle: "1,2" }, poids: { attente: "1,3" } })).toEqual({ status: "ok" });
    expect(checkCauseSplit(2, { tests: { poubelle: "deux" } }).status).toBe("invalide");
  });

  it("grille de départ d'une perte existante : sa cause et ses destinations", () => {
    expect(gridOf("tests", [{ destinationId: "poubelle", quantity: "4" }])).toEqual({ tests: { poubelle: "4" } });
    expect(gridOf(null, [])).toEqual({});
  });
});
