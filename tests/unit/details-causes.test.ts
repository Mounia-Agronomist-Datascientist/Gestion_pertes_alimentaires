import { describe, expect, it } from "vitest";
import { causeDetailsFor, checkCauseDetails } from "@/domain/details-causes";

describe("détails d'une cause (« 3. Retour non conforme » au Stockage)", () => {
  it("propose les trois détails du retour non conforme, rien pour les autres causes", () => {
    expect(causeDetailsFor("STO_MAL_RETOURNE")).toEqual([
      "Retour dans la mauvaise chambre",
      "Mal filmé et/ou mal daté",
      "Produit non identifiable",
    ]);
    expect(causeDetailsFor("STO_ABIME")).toEqual([]);
    expect(causeDetailsFor(null)).toEqual([]);
  });

  it("au moins un détail, plusieurs possibles, remis dans l'ordre de la liste", () => {
    expect(() => checkCauseDetails("STO_MAL_RETOURNE", [])).toThrow(/au moins un/);
    expect(() => checkCauseDetails("STO_MAL_RETOURNE", null)).toThrow(/au moins un/);
    expect(
      checkCauseDetails("STO_MAL_RETOURNE", ["Produit non identifiable", "Retour dans la mauvaise chambre"]),
    ).toEqual(["Retour dans la mauvaise chambre", "Produit non identifiable"]);
    expect(() => checkCauseDetails("STO_MAL_RETOURNE", ["Autre chose"])).toThrow(/non proposé/);
  });

  it("une cause sans détail n'en accepte pas", () => {
    expect(checkCauseDetails("STO_ABIME", null)).toBeNull();
    expect(checkCauseDetails("STO_ABIME", [])).toBeNull();
    expect(() => checkCauseDetails("STO_ABIME", ["Produit non identifiable"])).toThrow(/pas de détail/);
  });
});
