/**
 * N° de lot, DLC et photos d'une perte (décision du 23/11/2026, docs/REGLES_METIER.md R37).
 *
 * - Proposés à la Réception et au Stockage, facultatifs.
 * - Une perte peut porter plusieurs lots ou DLC (50 kg de carottes avec 3 DLC) : la quantité est répartie entre
 *   les lignes, dans l'unité de la quantité nette, et la somme doit faire la quantité de la perte.
 * - Lot et DLC sont tapés (la lecture automatique sur photo pourra venir plus tard) ; les photos servent de preuve
 *   et sont effacées au bout de 3 mois, le lot, la DLC et la quantité restent.
 */
import { roundQuantity } from "./nombres";
import { SPLIT_TOLERANCE } from "./destinations";

export const LOT_ZONE_CODES: readonly string[] = ["RECEPTION", "STOCKAGE"];
export const lotsAllowedIn = (zoneCode: string) => LOT_ZONE_CODES.includes(zoneCode);

export const MAX_LOT_LINES = 20;
export const MAX_PHOTOS = 4;
/** Taille maximale d'une photo reçue (JPEG déjà réduit sur l'appareil). */
export const MAX_PHOTO_BYTES = 600_000;
/** Plus grand côté d'une photo réduite sur l'appareil, en pixels : assez pour lire une étiquette. */
export const PHOTO_MAX_SIDE = 1600;
export const PHOTO_RETENTION_MONTHS = 3;

export interface LotLine {
  /** N° de lot tel qu'écrit sur l'étiquette ; null s'il manque. */
  lotNumber: string | null;
  /** DLC ou DDM (AAAA-MM-JJ) ; null si elle manque. */
  dlc: string | null;
  /** Quantité de ce lot, dans l'unité de la quantité nette de la perte. */
  quantity: number;
  /**
   * N° de lot ou DLC absents ou illisibles sur le produit (produit décartonné, ouvert puis refilmé… ; décision du
   * 01/12/2026) : ce n'est pas un oubli de saisie. Seulement quand le n° ou la DLC manque.
   */
  lotHidden?: boolean;
  dlcHidden?: boolean;
  /**
   * DLC (DDM) donnée en mois et année seulement (« 05/26 ») : `dlc` est alors le dernier jour du mois
   * (décision du 03/12/2026).
   */
  dlcMonth?: boolean;
}

/**
 * Façon dont la DLC est écrite sur le produit (décision du 03/12/2026) : française (JJ/MM/AA), anglaise ou
 * américaine (MM/JJ/AA), ou mois et année seulement (MM/AA, « à consommer de préférence avant fin… »).
 */
export type DlcFormat = "fr" | "en" | "mois";

export const DLC_FORMATS: { value: DlcFormat; label: string; placeholder: string }[] = [
  { value: "fr", label: "JJ/MM/AA", placeholder: "JJ/MM/AA" },
  { value: "en", label: "MM/JJ/AA (anglais)", placeholder: "MM/JJ/AA" },
  { value: "mois", label: "MM/AA (mois)", placeholder: "MM/AA" },
];

export class LotError extends Error {}

/** Parties d'une date tapée : séparées par « / », « . » ou « - », sinon découpées dans les chiffres. */
function dlcParts(text: string, format: DlcFormat): string[] {
  if (/[/.-]/.test(text))
    return text
      .split(/[/.-]/)
      .map((p) => p.trim())
      .filter(Boolean);
  const digits = text.replace(/\D/g, "");
  if (format === "mois") return digits.length === 4 || digits.length === 6 ? [digits.slice(0, 2), digits.slice(2)] : [];
  return digits.length === 4
    ? [digits.slice(0, 2), digits.slice(2, 4)]
    : digits.length === 6 || digits.length === 8
      ? [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)]
      : [];
}

function fullYear(y: string): number {
  return y.length === 2 ? 2000 + Number(y) : y.length === 4 ? Number(y) : NaN;
}

/**
 * DLC tapée au clavier numérique, selon la façon dont elle est écrite sur le produit (décision du 03/12/2026) :
 * - « fr » : « 25/11/26 », « 25/11/2026 », « 251126 », ou « 25/11 » (année : la prochaine date à venir ou de moins
 *   de 6 mois) ;
 * - « en » : mois puis jour, « 11/25/26 », « 112526 », « 11/25 » ;
 * - « mois » : « 05/26 », « 05/2026 », « 0526 » → dernier jour du mois.
 * Renvoie AAAA-MM-JJ, ou null si la date n'existe pas.
 */
export function parseDlc(text: string, today: string, format: DlcFormat = "fr"): string | null {
  const parts = dlcParts(text, format);
  if (parts.some((p) => !/^\d+$/.test(p))) return null;
  if (format === "mois") {
    if (parts.length !== 2) return null;
    const month = Number(parts[0]);
    const year = fullYear(parts[1]!);
    if (month < 1 || month > 12) return null;
    return isoDate(year, month, new Date(Date.UTC(year, month, 0)).getUTCDate());
  }
  if (parts.length < 2 || parts.length > 3) return null;
  const [first, second] = [Number(parts[0]), Number(parts[1])];
  const [day, month] = format === "en" ? [second, first] : [first, second];
  const todayYear = Number(today.slice(0, 4));
  let year: number;
  if (parts[2] == null) {
    // Sans année : celle qui place la date au plus près d'aujourd'hui (une DLC de janvier tapée en décembre).
    year = todayYear;
    const candidate = isoDate(year, month, day);
    if (candidate && monthsBetween(today, candidate) < -6) year += 1;
  } else {
    year = fullYear(parts[2]);
  }
  return isoDate(year, month, day);
}

function isoDate(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return d.toISOString().slice(0, 10);
}

function monthsBetween(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / (30.44 * 86_400_000);
}

/** « 2026-11-25 » → « 25/11/2026 » ; DLC en mois seulement : « fin 05/2026 ». */
export function formatDlc(iso: string, monthOnly = false): string {
  const [y, m, d] = iso.split("-");
  return monthOnly ? `fin ${m}/${y}` : `${d}/${m}/${y}`;
}

/**
 * Contrôle les lignes de lot avant enregistrement : chaque ligne a un n° de lot ou une DLC et une quantité, et la
 * somme fait la quantité nette de la perte. Renvoie les lignes nettoyées (quantités arrondies).
 */
export function validateLots(total: number, lines: readonly LotLine[]): LotLine[] {
  if (lines.length > MAX_LOT_LINES) throw new LotError(`${MAX_LOT_LINES} lots au plus par perte`);
  const cleaned = lines.map((l) => {
    const lotNumber = l.lotNumber?.trim() || null;
    const dlc = l.dlc || null;
    const line: LotLine = { lotNumber, dlc, quantity: roundQuantity(l.quantity) };
    if (!lotNumber && l.lotHidden) line.lotHidden = true;
    if (!dlc && l.dlcHidden) line.dlcHidden = true;
    if (dlc && l.dlcMonth) line.dlcMonth = true;
    return line;
  });
  for (const l of cleaned) {
    if (!l.lotNumber && !l.dlc && !l.lotHidden && !l.dlcHidden)
      throw new LotError("Chaque ligne de lot doit avoir un n° de lot ou une DLC, ou les dire non visibles");
    if (!Number.isFinite(l.quantity) || l.quantity <= 0)
      throw new LotError("Chaque lot doit avoir une quantité supérieure à 0");
  }
  if (cleaned.length > 0) {
    const remaining = lotRemaining(total, cleaned);
    if (Math.abs(remaining) > SPLIT_TOLERANCE) {
      throw new LotError(
        remaining > 0
          ? `La somme des lots ne fait pas la quantité de la perte : il reste ${remaining} à répartir`
          : `La somme des lots dépasse la quantité de la perte de ${-remaining}`,
      );
    }
  }
  return cleaned;
}

/** Positif : reste à répartir entre les lots ; négatif : trop réparti. */
export function lotRemaining(total: number, lines: readonly { quantity: number }[]): number {
  return roundQuantity(total - lines.reduce((sum, l) => sum + (Number.isFinite(l.quantity) ? l.quantity : 0), 0));
}

/**
 * Quantités de plusieurs lots quand une seule est laissée vide (`undefined`) : elle prend le reste (décision du
 * 01/12/2026). Plus d'une vide : null pour chacune. Une quantité illisible reste null.
 */
export function quantitiesWithRest(total: number, typed: readonly (number | null | undefined)[]): (number | null)[] {
  const empty = typed.filter((q) => q === undefined).length;
  const rest = lotRemaining(
    total,
    typed.map((q) => ({ quantity: q ?? 0 })),
  );
  return typed.map((q) => (q === undefined ? (empty === 1 ? rest : null) : q));
}

/** Résumé d'un lot : « Lot A123 · DLC 25/11/2026 ». */
export function lotLabel(l: Pick<LotLine, "lotNumber" | "dlc" | "lotHidden" | "dlcHidden" | "dlcMonth">): string {
  return [
    l.lotNumber ? `Lot ${l.lotNumber}` : l.lotHidden ? "Lot non visible" : "Lot non indiqué",
    l.dlc ? `DLC ${formatDlc(l.dlc, l.dlcMonth)}` : l.dlcHidden ? "DLC non visible" : "DLC non indiquée",
  ].join(" · ");
}
