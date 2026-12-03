/**
 * Listes proposées dans le formulaire de déclaration, filtrées selon le compte connecté.
 * Les mêmes contrôles sont refaits à l'enregistrement (service.ts).
 */
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, or } from "drizzle-orm";
import * as s from "@/db/schema";
import type { Db } from "@/db/types";
import { causeDetailsFor } from "@/domain/details-causes";
import type { LocalDate } from "@/domain/semaine-production";
import { portionPackagingCost } from "@/modules/admin/packaging";
import { weekCatalogs } from "@/modules/imports/catalog";
import { materialCategoriesWithStorage, recentWeekMaterials } from "@/modules/matieres/semaine";
import { packagingOptions, productSuppliers } from "@/modules/matieres/colis";
import { pricesInForce } from "@/modules/matieres/referentiel";
import { type AuthUser, hasZone } from "@/modules/auth/permissions";
import { findStoredProductionWeek } from "@/modules/referentiels/weeks";

/** Dernier n° de poubelle noté dans chaque zone, par destination (déclarations non annulées, plus récente d'abord). */
export async function lastBinNumbers(
  db: Db,
  zoneIds: readonly string[],
): Promise<Record<string, Record<string, string>>> {
  if (!zoneIds.length) return {};
  const rows = await db
    .select({
      zoneId: s.lossDeclarations.zoneId,
      destinationId: s.declarationDestinations.destinationId,
      binNumber: s.declarationDestinations.binNumber,
    })
    .from(s.declarationDestinations)
    .innerJoin(s.lossDeclarations, eq(s.lossDeclarations.id, s.declarationDestinations.declarationId))
    .where(
      and(
        isNotNull(s.declarationDestinations.binNumber),
        eq(s.declarationDestinations.revision, s.lossDeclarations.revision),
        ne(s.lossDeclarations.status, "annulee"),
        inArray(s.lossDeclarations.zoneId, [...zoneIds]),
      ),
    )
    .orderBy(desc(s.lossDeclarations.declaredAt))
    .limit(500);
  const last: Record<string, Record<string, string>> = {};
  for (const r of rows) {
    const zone = (last[r.zoneId] ??= {});
    zone[r.destinationId] ??= r.binNumber!;
  }
  return last;
}

/**
 * `keepDestinationIds` : destinations déjà portées par la déclaration corrigée, gardées même si elles ne sont plus
 * proposées aux équipes.
 */
export async function getDeclarationOptions(
  db: Db,
  user: AuthUser,
  today: LocalDate,
  keepDestinationIds: readonly string[] = [],
) {
  const [
    zoneRows,
    subzoneRows,
    causeRows,
    causeZoneRows,
    causeSubzoneRows,
    destinationRows,
    unitRows,
    containerRows,
    productRows,
    supplierRows,
  ] = await Promise.all([
    db.select().from(s.zones).where(eq(s.zones.active, true)).orderBy(asc(s.zones.displayOrder)),
    db.select().from(s.subzones).where(eq(s.subzones.active, true)).orderBy(asc(s.subzones.displayOrder)),
    db.select().from(s.causes).where(eq(s.causes.status, "active")).orderBy(asc(s.causes.displayOrder)),
    db.select().from(s.causeZones),
    db.select().from(s.causeSubzones),
    db
      .select()
      .from(s.destinations)
      .where(
        and(
          eq(s.destinations.active, true),
          keepDestinationIds.length
            ? or(eq(s.destinations.declarable, true), inArray(s.destinations.id, [...keepDestinationIds]))
            : eq(s.destinations.declarable, true),
        ),
      )
      .orderBy(asc(s.destinations.displayOrder)),
    db.select().from(s.units).where(eq(s.units.active, true)).orderBy(asc(s.units.displayOrder)),
    db
      .select({ type: s.containerTypes, tare: s.containerTares })
      .from(s.containerTypes)
      .innerJoin(s.containerTares, eq(s.containerTares.containerTypeId, s.containerTypes.id))
      .where(
        and(
          eq(s.containerTypes.active, true),
          lte(s.containerTares.validFrom, today),
          or(isNull(s.containerTares.validTo), gte(s.containerTares.validTo, today)),
        ),
      )
      .orderBy(asc(s.containerTypes.displayOrder)),
    // Référentiel saisi à la main ; les produits de la semaine viennent de `weekCatalogs`.
    db.select().from(s.products).where(eq(s.products.active, true)).orderBy(asc(s.products.name)),
    db
      .select({ id: s.suppliers.id, name: s.suppliers.name })
      .from(s.suppliers)
      .where(eq(s.suppliers.active, true))
      .orderBy(asc(s.suppliers.name)),
  ]);

  // Numéro de la zone dans le sens de la marche en avant (1 Réception … 5 Plonge), le même pour tous, même pour un
  // responsable qui ne voit que ses zones.
  const zoneNumber = new Map(zoneRows.map((z, i) => [z.id, i + 1]));
  // Toutes les zones sont montrées, pour que chacun sache où il se situe ; chaque compte ne peut choisir que ses zones
  // cochées (les autres sont grisées ; le serveur refuse aussi une perte hors de ses zones).
  const zones = zoneRows
    .map((z) => ({
      id: z.id,
      number: zoneNumber.get(z.id)!,
      allowed: hasZone(user, z.id),
      code: z.code,
      name: z.name,
      subzones: subzoneRows
        .filter((sz) => sz.zoneId === z.id)
        .map((sz) => ({
          id: sz.id,
          code: sz.code,
          name: sz.name,
          description: sz.description,
          teamMode: sz.teamMode,
        })),
    }))
    .filter((z) => z.subzones.length > 0);

  // Équipes proposées aux comptes sans équipe (responsables, admin) : actives cette semaine.
  let teams: { id: string; letter: string; colorName: string; colorHex: string }[] = [];
  if (!user.teamId) {
    const week = await findStoredProductionWeek(db, today);
    const [teamRows, inactive] = await Promise.all([
      db.select().from(s.teams).where(eq(s.teams.active, true)).orderBy(asc(s.teams.displayOrder)),
      week
        ? db
            .select({ teamId: s.teamWeekStatus.teamId })
            .from(s.teamWeekStatus)
            .where(and(eq(s.teamWeekStatus.productionWeekId, week.id), eq(s.teamWeekStatus.active, false)))
        : Promise.resolve([]),
    ]);
    const inactiveIds = new Set(inactive.map((r) => r.teamId));
    teams = teamRows
      .filter((t) => !inactiveIds.has(t.id))
      .map((t) => ({ id: t.id, letter: t.letter, colorName: t.colorName, colorHex: t.colorHex }));
  }

  return {
    today,
    /** Plats, sous-recettes et ingrédients de la semaine en cours et de la précédente (imports en vigueur). */
    weekCatalogs: await weekCatalogs(db, user, today),
    /** Matières de la semaine (tome et bons de commande), proposées d'abord en Réception et en Stockage (étape 6.10). */
    weekMaterials: await recentWeekMaterials(db, today),
    /** Catégories Melba et leur sous-zone de Stockage (filtre de la liste des matières). */
    materialCategories: await materialCategoriesWithStorage(db),
    /** Colis fournisseur convertibles en kg, par produit du référentiel (Réception, Stockage ; règle R25). */
    packagings: Object.fromEntries(await packagingOptions(db)),
    /** Fournisseur habituel de chaque produit (dernier bon, sinon fiche produit), même sans poids de colis. */
    suppliers: Object.fromEntries(await productSuppliers(db)),
    /** Prix en vigueur aujourd'hui des produits du référentiel (aperçu ; le serveur prend la date de la perte). */
    prices: Object.fromEntries(
      [...(await pricesInForce(db, today))].map(([id, p]) => [
        id,
        { perKgEur: p.current.perKgEur, perUnitEur: p.current.perUnitEur, tomePerKgEur: p.tomePerKgEur },
      ]),
    ),
    /** Coût des emballages du référentiel par portion aujourd'hui (aperçu ; le serveur prend la date de la perte). */
    packagingPerPortion: {
      plat: (await portionPackagingCost(db, "plat", today)).totalEur,
      petit_dejeuner: (await portionPackagingCost(db, "petit_dejeuner", today)).totalEur,
    },
    zones,
    teams,
    causes: causeRows
      .map((c) => ({
        id: c.id,
        name: c.name,
        description: c.description,
        isOther: c.isOther,
        details: [...causeDetailsFor(c.code)],
        zoneIds: causeZoneRows.filter((cz) => cz.causeId === c.id).map((cz) => cz.zoneId),
        subzoneIds: causeSubzoneRows.filter((cs) => cs.causeId === c.id).map((cs) => cs.subzoneId),
      }))
      .sort((a, b) => Number(a.isOther) - Number(b.isOther)),
    destinations: destinationRows.map((d) => ({
      id: d.id,
      name: d.name,
      code: d.code,
      kind: d.kind,
      financialRecovery: d.financialRecovery,
      binNumberMode: d.binNumberMode,
    })),
    /** Dernier n° de poubelle noté par zone et par destination, pour préremplir la case (on ne le change qu'au changement de poubelle). */
    lastBinNumbers: await lastBinNumbers(
      db,
      zones.map((z) => z.id),
    ),
    units: unitRows.map((u) => ({ code: u.code, label: u.label, kind: u.kind, toBaseFactor: u.toBaseFactor })),
    containers: containerRows.map((r) => ({
      id: r.type.id,
      name: r.type.name,
      kind: r.type.kind,
      maxCount: r.type.maxCount,
      unitTareKg: r.tare.unitTareKg,
    })),
    products: productRows.map((p) => ({
      id: p.id,
      name: p.name,
      code: p.code,
      externalId: p.externalId,
      variant: p.variant,
      category: p.category,
      unitWeightKg: p.unitWeightKg,
      densityKgPerL: p.densityKgPerL,
      snackFamily: p.snackFamily,
      toValidate: p.toValidate,
    })),
    /** Fournisseurs proposés pour un article saisi à la main (Réception, Stockage). */
    supplierList: supplierRows.map((r) => ({ id: r.id, name: r.name })),
  };
}

export type DeclarationOptions = Awaited<ReturnType<typeof getDeclarationOptions>>;
