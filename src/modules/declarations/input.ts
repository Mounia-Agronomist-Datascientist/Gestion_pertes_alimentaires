/**
 * Format des données envoyées par le formulaire de déclaration.
 * Partagé entre le navigateur (aide à la saisie) et le serveur (contrôle définitif).
 */
import { z } from "zod";
import { MAX_LOT_LINES, MAX_PHOTOS } from "@/domain/lots";

export const PRODUCT_CATEGORIES = [
  "matiere_premiere",
  "sous_recette",
  "recette",
  "produit_fini",
  "produit_externe",
  "consommable",
  "moule_plat_gratin",
] as const;

/** Prix d'achat d'un produit absent de la liste : montant HT, au kg ou à la pièce. */
export const freePriceSchema = z.object({
  amountEur: z.number({ message: "Prix invalide" }).positive("Le prix doit être positif").max(100_000),
  per: z.enum(["kg", "piece"]),
});

export const PRODUCT_CATEGORY_LABELS: Record<(typeof PRODUCT_CATEGORIES)[number], string> = {
  matiere_premiere: "Matière première",
  sous_recette: "Sous-recette",
  recette: "Recette",
  produit_fini: "Produit fini",
  produit_externe: "Encas",
  consommable: "Consommable / emballage",
  moule_plat_gratin: "Moules et plats à gratin",
};

/** Types de produit qui ne sont pas des denrées : jamais convertis en kg alimentaires, pas de pesée en gastros. */
export const NON_FOOD_CATEGORIES: readonly string[] = ["consommable", "moule_plat_gratin"];
export const isNonFoodCategory = (category: string) => NON_FOOD_CATEGORIES.includes(category);

/** Méthodes proposées à l'utilisateur ; « conversion_reference » est déduite automatiquement. */
export const INPUT_METHODS = ["pesee", "comptage", "estimation_contenant", "estimation_manuelle"] as const;
export type InputMethod = (typeof INPUT_METHODS)[number];

export const METHOD_LABELS: Record<InputMethod, string> = {
  pesee: "Pesée",
  comptage: "Comptage",
  estimation_contenant: "Estimation par contenant",
  estimation_manuelle: "Estimation manuelle",
};

/** Unités proposées pour chaque méthode. */
export const METHOD_UNITS: Record<InputMethod, readonly string[]> = {
  pesee: ["kg", "g"],
  comptage: ["piece", "colis", "barquette", "contenant"],
  estimation_contenant: ["gastro", "contenant"],
  estimation_manuelle: ["kg", "g", "l", "ml", "piece", "colis", "barquette", "contenant", "gastro"],
};

const uuid = z.uuid({ message: "Identifiant invalide" });
const positive = z.number({ message: "Nombre attendu" }).positive("La quantité doit être supérieure à 0");

const tareInput = z.object({
  grossKg: positive,
  gastros: z.array(z.object({ containerTypeId: uuid, count: z.number().int().min(1) })),
  supportTypeId: uuid.nullable().optional(),
});

export const declarationInputSchema = z
  .object({
    occurredOn: z.iso.date({ message: "Date invalide" }),
    occurredTime: z
      .string()
      .regex(/^\d{2}:\d{2}$/, "Heure invalide")
      .nullable()
      .optional(),
    /** Pertes de plusieurs jours jetées en une fois : premier jour de la période (décision du 26/11/2026). */
    periodStart: z.iso.date({ message: "Date de début invalide" }).nullable().optional(),
    subzoneId: uuid,
    teamId: uuid.nullable().optional(),
    product: z.union([
      z.object({ productId: uuid }),
      z.object({ weekItem: z.object({ kind: z.enum(["plat", "sous_recette", "ingredient"]), id: uuid }) }),
      z.object({
        freeLabel: z.string().trim().min(2, "Indiquez le nom du produit").max(200),
        category: z.enum(PRODUCT_CATEGORIES),
        /** Prix d'achat facultatif (décision du 20/11/2026), au kg ou à la pièce. */
        price: freePriceSchema.nullable().optional(),
        /** Fournisseur (Réception, Stockage ; facultatif) : un connu, ou un nom tapé (« Autre fournisseur »). */
        supplier: z
          .union([
            z.object({ supplierId: uuid }),
            z.object({ supplierName: z.string().trim().min(2, "Nom du fournisseur trop court").max(120) }),
          ])
          .nullable()
          .optional(),
      }),
    ]),
    method: z.enum(INPUT_METHODS),
    quantity: positive.nullable().optional(),
    unitCode: z.string().nullable().optional(),
    /** Colis fournisseur choisi (unité « colis ») : « bon_commande:<fournisseur> » ou « manuel:<fournisseur> ». */
    packagingKey: z
      .string()
      .regex(/^(bon_commande|manuel):[0-9a-f-]{36}$/, "Colis invalide")
      .nullable()
      .optional(),
    /** Poids d'un colis en kg, quand il diffère du colis habituel ou qu'aucun colis n'est connu (« Autre colis »). */
    packagingKg: z
      .number({ message: "Poids du colis invalide" })
      .positive("Le poids du colis doit être positif")
      .max(1000)
      .nullable()
      .optional(),
    tare: tareInput.nullable().optional(),
    /** Plat entier en salle blanche ou en salle des cartons : moule et barquette jetés avec (règle R42). */
    discarded: z
      .object({
        moulds: z.array(z.string().max(300)).max(10).nullable().optional(),
        tray: z.boolean().nullable().optional(),
      })
      .nullable()
      .optional(),
    causeId: uuid,
    /** Détails de la cause, quand elle en demande (au moins un, plusieurs possibles ; décision du 03/12/2026). */
    causeDetails: z.array(z.string().trim().max(200)).max(10).nullable().optional(),
    destinations: z
      .array(
        z.object({
          destinationId: uuid,
          quantity: positive,
          /** Montant encaissé pour une vente (Too Good To Go, vente flash) ; facultatif, complété plus tard sinon. */
          recoveredAmountEur: z
            .number({ message: "Montant invalide" })
            .finite()
            .min(0, "Le montant ne peut pas être négatif")
            .max(100_000)
            .nullable()
            .optional(),
          /** N° de poubelle (obligatoire pour les destinations qui le demandent : Les Alchimistes). */
          binNumber: z
            .string()
            .trim()
            .max(20, "N° de poubelle trop long (20 caractères au plus)")
            .nullable()
            .optional(),
        }),
      )
      .min(1, "Choisissez au moins une destination"),
    destinationGapJustification: z.string().trim().max(500).nullable().optional(),
    /** N° de lot et DLC (Réception, Stockage ; facultatifs, règle R37), quantité répartie entre les lots. */
    lots: z
      .array(
        z.object({
          lotNumber: z.string().trim().max(60, "N° de lot trop long (60 caractères au plus)").nullable(),
          dlc: z.iso.date({ message: "DLC invalide" }).nullable(),
          quantity: positive,
          /** N° de lot ou DLC non visibles sur le produit (décision du 01/12/2026). */
          lotHidden: z.boolean().optional(),
          dlcHidden: z.boolean().optional(),
          /** DLC donnée en mois et année seulement : dernier jour du mois (décision du 03/12/2026). */
          dlcMonth: z.boolean().optional(),
        }),
      )
      .max(MAX_LOT_LINES)
      .optional(),
    /**
     * Photos du lot et de la DLC : une photo déjà enregistrée (correction) ou une nouvelle, JPEG réduit sur
     * l'appareil et encodé en base64. Correction : les photos absentes de la liste sont retirées.
     */
    photos: z
      .array(
        z.union([
          z.object({ photoId: uuid }),
          z.object({ dataUrl: z.string().regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/, "Photo invalide") }),
        ]),
      )
      .max(MAX_PHOTOS, `${MAX_PHOTOS} photos au plus par perte`)
      .optional(),
    comment: z.string().trim().max(1000).nullable().optional(),
    /** Identifiant créé sur l'appareil (saisie hors ligne, docs/PHASE6.md étape 6.5) : évite un double enregistrement. */
    clientId: uuid.optional(),
    /** Heure de la saisie sur l'appareil, quand la perte a pu être envoyée plus tard. */
    enteredAt: z.iso.datetime({ offset: true, message: "Heure de saisie invalide" }).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.tare) {
      if (v.method !== "pesee") {
        ctx.addIssue({ code: "custom", message: "La pesée en gastros n'est possible qu'avec la méthode « Pesée »" });
      }
    } else {
      if (v.quantity == null) ctx.addIssue({ code: "custom", message: "Indiquez la quantité", path: ["quantity"] });
      if (!v.unitCode || !METHOD_UNITS[v.method].includes(v.unitCode)) {
        ctx.addIssue({ code: "custom", message: "Unité non proposée pour cette méthode", path: ["unitCode"] });
      }
      if (v.unitCode === "colis" && !v.packagingKey && v.packagingKg == null) {
        ctx.addIssue({ code: "custom", message: "Choisissez le colis ou indiquez son poids", path: ["packagingKey"] });
      }
    }
  });

export type DeclarationInput = z.infer<typeof declarationInputSchema>;
