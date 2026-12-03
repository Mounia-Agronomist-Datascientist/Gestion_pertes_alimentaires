/**
 * Détails à préciser après certaines causes (décision du 03/12/2026, règle R36) : au moins un détail obligatoire,
 * plusieurs possibles. Le libellé choisi est recopié sur la perte, comme le nom de la cause.
 */
export const CAUSE_DETAILS: Readonly<Record<string, readonly string[]>> = {
  // Stockage, « 3. Retour non conforme »
  STO_MAL_RETOURNE: ["Retour dans la mauvaise chambre", "Mal filmé et/ou mal daté", "Produit non identifiable"],
};

/** Détails proposés pour une cause (liste vide : rien à préciser). */
export function causeDetailsFor(code: string | null | undefined): readonly string[] {
  return (code && CAUSE_DETAILS[code]) || [];
}

/**
 * Vérifie les détails choisis pour une cause et les remet dans l'ordre de la liste ; null quand la cause n'en a pas.
 * Lève une erreur (message pour l'écran) si un détail manque ou n'est pas proposé.
 */
export function checkCauseDetails(code: string | null | undefined, chosen: readonly string[] | null | undefined) {
  const offered = causeDetailsFor(code);
  const picked = [...new Set(chosen ?? [])];
  if (offered.length === 0) {
    if (picked.length > 0) throw new Error("Cette cause n'a pas de détail à préciser");
    return null;
  }
  if (picked.length === 0) throw new Error("Précisez le détail de la cause (au moins un)");
  const unknown = picked.find((d) => !offered.includes(d));
  if (unknown) throw new Error(`Détail « ${unknown} » non proposé pour cette cause`);
  return offered.filter((d) => picked.includes(d));
}
