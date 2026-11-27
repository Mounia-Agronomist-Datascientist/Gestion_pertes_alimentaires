import { CARTONS_TRAY_SUBZONE } from "./encas";

/**
 * Devenirs proposés selon la zone (décision du 19/11/2026) :
 * - « Retour fournisseur » seulement en Réception (un produit qui repart chez le fournisseur, hors du total perdu) ;
 * - pas de « Réutilisation dans une autre préparation » en Réception ;
 * - « Autre destination » demande un commentaire qui la précise.
 * Salle des cartons, poste « Barquettes jetées » (décision du 27/11/2026) : seulement la poubelle des Alchimistes ou
 * « En attente de répartition » ; cette dernière n'est proposée nulle part ailleurs.
 */
export const CARTONS_TRAYS_DESTINATIONS: readonly string[] = ["ALCHIMISTES", "EN_ATTENTE"];

export function destinationAllowedIn(
  destination: { kind: string; code: string },
  place: { zoneCode: string; subzoneCode: string | null },
): boolean {
  if (place.subzoneCode === CARTONS_TRAY_SUBZONE) return CARTONS_TRAYS_DESTINATIONS.includes(destination.code);
  if (destination.kind === "attente") return false;
  if (destination.kind === "retour_fournisseur") return place.zoneCode === "RECEPTION";
  if (destination.kind === "reutilisation") return place.zoneCode !== "RECEPTION";
  return true;
}

/** Une destination « Autre » demande un commentaire. */
export const commentRequiredFor = (kinds: readonly string[]) => kinds.includes("autre");
