/**
 * Page « Répartition des barquettes » (décisions du 27/11/2026) : le collègue qui récupère les barquettes « en attente
 * de répartition » de la salle des cartons note ce qu'elles deviennent — ventes Too Good To Go, ventes flash,
 * collectes Linkee, personnel, barquettes jetées. Cette page remplace ses tableaux : les ventes et collectes vont dans
 * `surplus_entries` (mêmes statistiques que les fichiers), personnel et barquettes jetées dans `tray_allocations`.
 */
import { and, desc, eq, gte, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import * as s from "@/db/schema";
import type { Db } from "@/db/types";
import { type OutflowKind, flashTrays, trayStock } from "@/domain/repartition-surplus";
import { addDays } from "@/domain/semaine-production";
import { writeAudit } from "@/modules/audit/audit";
import { type AuthUser, can, requirePermission } from "@/modules/auth/permissions";
import { matchLinkeeRecipes } from "@/modules/imports/surplus/service";
import { parseLot } from "@/modules/imports/surplus/parse-surplus";

export class AllocationError extends Error {}

export const canAllocate = (user: AuthUser) => can(user, "surplus.allocate");

/** Barquettes déclarées « En attente de répartition » (version en vigueur, pertes non annulées), par jour et unité. */
async function waitingLines(db: Db) {
  return db
    .select({
      date: s.lossDeclarations.occurredOn,
      unitCode: s.lossDeclarations.netUnitCode,
      quantity: sql<number>`sum(${s.declarationDestinations.quantity})`.mapWith(Number),
      kg: sql<number | null>`sum(${s.declarationDestinations.netKg})`.mapWith((v) => (v == null ? null : Number(v))),
    })
    .from(s.declarationDestinations)
    .innerJoin(
      s.lossDeclarations,
      and(
        eq(s.lossDeclarations.id, s.declarationDestinations.declarationId),
        eq(s.lossDeclarations.revision, s.declarationDestinations.revision),
      ),
    )
    .innerJoin(s.destinations, eq(s.destinations.id, s.declarationDestinations.destinationId))
    .where(and(eq(s.destinations.kind, "attente"), ne(s.lossDeclarations.status, "annulee")))
    .groupBy(s.lossDeclarations.occurredOn, s.lossDeclarations.netUnitCode);
}

/** Saisies de la page : ventes, versements et collectes (sans dépôt de fichier), personnel et barquettes jetées. */
async function manualEntries(db: Db, from?: string) {
  const [surplus, allocations] = await Promise.all([
    db
      .select()
      .from(s.surplusEntries)
      .where(
        and(
          isNull(s.surplusEntries.importId),
          isNull(s.surplusEntries.replacedByImportId),
          from ? gte(s.surplusEntries.occurredOn, from) : undefined,
        ),
      )
      .orderBy(desc(s.surplusEntries.occurredOn), desc(s.surplusEntries.createdAt)),
    db
      .select()
      .from(s.trayAllocations)
      .where(from ? gte(s.trayAllocations.occurredOn, from) : undefined)
      .orderBy(desc(s.trayAllocations.occurredOn), desc(s.trayAllocations.createdAt)),
  ]);
  return { surplus, allocations };
}

/** Stock en attente, sorties et personnel compté d'office. */
export async function trayStockStatus(db: Db, user: AuthUser, today: string) {
  requirePermission(user, "surplus.allocate");
  const [waiting, manual, days] = await Promise.all([
    waitingLines(db),
    manualEntries(db),
    db.select({ day: s.productionDays.day }).from(s.productionDays).where(eq(s.productionDays.isProductionDay, true)),
  ]);
  const inflows = waiting.filter((w) => w.unitCode === "barquette").map((w) => ({ date: w.date, trays: w.quantity }));
  const outflows: { date: string; trays: number; kind: OutflowKind }[] = [
    ...manual.surplus
      .filter((e) => e.kind !== "versement")
      .map((e) => ({ date: e.occurredOn, trays: e.trays + e.breakfastTrays, kind: e.source as OutflowKind })),
    ...manual.allocations.map((a) => ({ date: a.occurredOn, trays: a.trays, kind: a.kind as OutflowKind })),
  ];
  const result = trayStock({ inflows, outflows, productionDays: new Set(days.map((d) => d.day)), today });
  // Pertes « en attente » pesées ou estimées en kg : pas comptées en barquettes, montrées à part.
  const notCounted = waiting.filter((w) => w.unitCode !== "barquette");
  return {
    ...result,
    notCountedKg: notCounted.reduce((sum, w) => sum + (w.kg ?? 0), 0),
    notCountedLines: notCounted.length,
  };
}

/** Nombre de barquettes en attente (alerte de l'accueil) ; 0 sans le droit. */
export async function waitingTrayCount(db: Db, user: AuthUser, today: string): Promise<number> {
  if (!canAllocate(user)) return 0;
  return Math.max(0, (await trayStockStatus(db, user, today)).stock);
}

/** Pertes « en attente » des derniers jours : date, plat, cause, quantité. */
export async function recentWaitingLosses(db: Db, user: AuthUser, today: string, days = 14) {
  requirePermission(user, "surplus.allocate");
  return db
    .select({
      id: s.lossDeclarations.id,
      date: s.lossDeclarations.occurredOn,
      productName: s.lossDeclarations.productName,
      causeName: s.lossDeclarations.causeName,
      quantity: s.declarationDestinations.quantity,
      unitCode: s.lossDeclarations.netUnitCode,
    })
    .from(s.declarationDestinations)
    .innerJoin(
      s.lossDeclarations,
      and(
        eq(s.lossDeclarations.id, s.declarationDestinations.declarationId),
        eq(s.lossDeclarations.revision, s.declarationDestinations.revision),
      ),
    )
    .innerJoin(s.destinations, eq(s.destinations.id, s.declarationDestinations.destinationId))
    .where(
      and(
        eq(s.destinations.kind, "attente"),
        ne(s.lossDeclarations.status, "annulee"),
        gte(s.lossDeclarations.occurredOn, addDays(today, -days)),
      ),
    )
    .orderBy(desc(s.lossDeclarations.occurredOn), s.lossDeclarations.productName);
}

export type JournalLine = {
  id: string | null;
  table: "surplus" | "allocation" | null;
  date: string;
  kind: OutflowKind | "versement";
  trays: number;
  label: string;
  amountEur: number | null;
  automatic: boolean;
};

/** Journal des répartitions des derniers jours, personnel compté d'office compris. */
export async function allocationJournal(db: Db, user: AuthUser, today: string, days = 31): Promise<JournalLine[]> {
  requirePermission(user, "surplus.allocate");
  const from = addDays(today, -days);
  const [manual, status] = await Promise.all([manualEntries(db, from), trayStockStatus(db, user, today)]);
  const fmtNum = (n: number) => n.toLocaleString("fr-FR");
  const lines: JournalLine[] = [
    ...manual.surplus.map((e): JournalLine => {
      const kind: JournalLine["kind"] = e.kind === "versement" ? "versement" : (e.source as OutflowKind);
      const details =
        e.source === "tgtg"
          ? e.kind === "versement"
            ? "Versement reçu (HT après commission)"
            : [e.offeredTrays != null ? `${fmtNum(e.offeredTrays)} proposées` : null, e.formula].filter(Boolean)
          : e.source === "vente_flash"
            ? [
                e.code,
                e.formula,
                e.boxes != null
                  ? `${fmtNum(e.boxes)} boxes${e.breakfastBoxes ? ` dont ${e.breakfastBoxes} avec PDJ` : ""}`
                  : null,
              ].filter(Boolean)
            : [e.dishName, e.lot ? `lot ${e.lot}` : null, e.collected === false ? "pas encore collecté" : null].filter(
                Boolean,
              );
      return {
        id: e.id,
        table: "surplus",
        date: e.occurredOn,
        kind,
        trays: e.trays + e.breakfastTrays,
        label: Array.isArray(details) ? details.join(" · ") : details,
        amountEur: e.amountEur,
        automatic: false,
      };
    }),
    ...manual.allocations.map((a): JournalLine => ({
      id: a.id,
      table: "allocation",
      date: a.occurredOn,
      kind: a.kind as OutflowKind,
      trays: a.trays,
      label: [a.binNumber ? `poubelle n° ${a.binNumber}` : null, a.note].filter(Boolean).join(" · "),
      amountEur: null,
      automatic: false,
    })),
    ...status.autoStaff
      .filter((d) => d.date >= from)
      .map((d): JournalLine => ({
        id: null,
        table: null,
        date: d.date,
        kind: "personnel",
        trays: d.trays,
        label: "Compté d'office : rien de noté pour le personnel ce jour-là (300 au plus)",
        amountEur: null,
        automatic: true,
      })),
  ];
  return lines.sort((a, b) => b.date.localeCompare(a.date));
}

// ─── Saisie ───────────────────────────────────────────────────────────────────

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date invalide");
const count = (label: string) =>
  z.coerce
    .number({ error: `${label} : nombre attendu` })
    .int(`${label} : nombre entier attendu`)
    .min(0, `${label} : nombre positif attendu`)
    .max(100_000);
const positive = (label: string) => count(label).min(1, `${label} : au moins 1`);
const amount = z.coerce.number({ error: "Montant illisible" }).min(0).max(1_000_000).nullable();
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .optional();

export const allocationSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("personnel"), date: isoDate, trays: positive("Barquettes"), note: optionalText(200) }),
  z.object({
    type: z.literal("jete"),
    date: isoDate,
    trays: positive("Barquettes"),
    binNumber: optionalText(20),
    note: optionalText(200),
  }),
  z.object({
    type: z.literal("tgtg"),
    date: isoDate,
    offeredTrays: count("Barquettes proposées").nullable(),
    trays: positive("Barquettes vendues"),
    formula: optionalText(60),
    amountEur: amount,
  }),
  z.object({
    type: z.literal("tgtg_versement"),
    date: isoDate,
    amountEur: z.coerce.number().positive("Montant reçu ?"),
  }),
  z.object({
    type: z.literal("vente_flash"),
    date: isoDate,
    code: optionalText(30),
    formula: z.string().trim().min(1, "Formule ?").max(60),
    boxes: positive("Boxes vendues"),
    breakfastBoxes: count("Boxes avec petit-déjeuner"),
    amountEur: amount,
  }),
  z.object({
    type: z.literal("linkee"),
    date: isoDate,
    dishName: z.string().trim().min(1, "Plat ?").max(120),
    lot: optionalText(60),
    bestBefore: isoDate.nullable(),
    trays: positive("Barquettes"),
    collected: z.boolean(),
  }),
]);
export type AllocationInput = z.input<typeof allocationSchema>;

export async function addAllocation(db: Db, user: AuthUser, raw: unknown, today: string, now = new Date()) {
  requirePermission(user, "surplus.allocate");
  const parsed = allocationSchema.safeParse(raw);
  if (!parsed.success) throw new AllocationError(parsed.error.issues[0]?.message ?? "Saisie incomplète");
  const input = parsed.data;
  if (input.date > today) throw new AllocationError("La date ne peut pas être dans le futur");
  if (input.type === "vente_flash" && input.breakfastBoxes > input.boxes)
    throw new AllocationError("Plus de boxes avec petit-déjeuner que de boxes vendues");
  if (input.type === "tgtg" && input.offeredTrays != null && input.trays > input.offeredTrays)
    throw new AllocationError("Plus de barquettes vendues que proposées");

  const [week] = await db
    .select({ id: s.productionWeeks.id })
    .from(s.productionWeeks)
    .where(sql`${s.productionWeeks.startDate} <= ${input.date} and ${s.productionWeeks.endDate} >= ${input.date}`);

  return db.transaction(async (tx) => {
    let entity: "tray_allocation" | "surplus_entry";
    let id: string;
    if (input.type === "personnel" || input.type === "jete") {
      const [row] = await tx
        .insert(s.trayAllocations)
        .values({
          kind: input.type,
          occurredOn: input.date,
          trays: input.trays,
          binNumber: input.type === "jete" ? (input.binNumber ?? null) : null,
          note: input.note ?? null,
          createdBy: user.id,
          createdAt: now,
        })
        .returning({ id: s.trayAllocations.id });
      entity = "tray_allocation";
      id = row!.id;
    } else {
      const base = {
        importId: null,
        occurredOn: input.date,
        productionWeekId: week?.id ?? null,
        createdBy: user.id,
        createdAt: now,
      };
      let values: typeof s.surplusEntries.$inferInsert;
      if (input.type === "tgtg")
        values = {
          ...base,
          source: "tgtg",
          kind: "vente",
          trays: input.trays,
          offeredTrays: input.offeredTrays,
          formula: input.formula ?? null,
          amountEur: input.amountEur,
        };
      else if (input.type === "tgtg_versement")
        values = { ...base, source: "tgtg", kind: "versement", trays: 0, amountEur: input.amountEur };
      else if (input.type === "vente_flash") {
        const trays = flashTrays(input.formula, input.boxes, input.breakfastBoxes);
        if (!trays)
          throw new AllocationError(
            "Formule sans nombre de barquettes par box : écrivez par exemple « 10P » ou « 12P + PDJ »",
          );
        values = {
          ...base,
          source: "vente_flash",
          kind: "vente",
          trays: trays.trays,
          breakfastTrays: trays.breakfastTrays,
          boxes: input.boxes,
          breakfastBoxes: input.breakfastBoxes,
          formula: input.formula,
          code: input.code ?? null,
          amountEur: input.amountEur,
        };
      } else {
        const lot = input.lot ? parseLot(input.lot) : null;
        const line = {
          date: input.date,
          trays: input.trays,
          lot: input.lot ?? null,
          producedOn: lot?.producedOn ?? null,
          dishCode: lot?.dishCode ?? null,
        };
        const { recipeOf } = await matchLinkeeRecipes(tx, [line]);
        const recipe = recipeOf.get(0);
        values = {
          ...base,
          source: "linkee",
          kind: "don",
          trays: input.trays,
          dishName: input.dishName,
          lot: input.lot ?? null,
          dishCode: line.dishCode,
          producedOn: line.producedOn,
          bestBefore: input.bestBefore,
          collected: input.collected,
          weekRecipeId: recipe?.id ?? null,
          netKg: recipe?.netKg ?? null,
          costEur: recipe?.costEur ?? null,
        };
      }
      const [row] = await tx.insert(s.surplusEntries).values(values).returning({ id: s.surplusEntries.id });
      entity = "surplus_entry";
      id = row!.id;
    }
    await writeAudit(tx, {
      userId: user.id,
      action: "create",
      entity,
      entityId: id,
      after: input,
      occurredAt: now,
    });
    return { id, type: input.type };
  });
}

/** Supprime une saisie de la page (jamais une ligne venue d'un fichier). */
export async function deleteAllocation(
  db: Db,
  user: AuthUser,
  ref: { table: "surplus" | "allocation"; id: string },
  now = new Date(),
) {
  requirePermission(user, "surplus.allocate");
  if (!z.uuid().safeParse(ref.id).success) throw new AllocationError("Saisie introuvable");
  return db.transaction(async (tx) => {
    if (ref.table === "allocation") {
      const [row] = await tx.delete(s.trayAllocations).where(eq(s.trayAllocations.id, ref.id)).returning();
      if (!row) throw new AllocationError("Saisie introuvable");
      await writeAudit(tx, {
        userId: user.id,
        action: "delete",
        entity: "tray_allocation",
        entityId: row.id,
        before: row,
        occurredAt: now,
      });
      return;
    }
    const [row] = await tx
      .delete(s.surplusEntries)
      .where(and(eq(s.surplusEntries.id, ref.id), isNull(s.surplusEntries.importId)))
      .returning();
    if (!row) throw new AllocationError("Saisie introuvable (une ligne d'un fichier ne se supprime pas ici)");
    await writeAudit(tx, {
      userId: user.id,
      action: "delete",
      entity: "surplus_entry",
      entityId: row.id,
      before: row,
      occurredAt: now,
    });
  });
}

/** Dernier n° de poubelle noté pour des barquettes jetées (prérempli). */
export async function lastBinNumber(db: Db): Promise<string | null> {
  const [row] = await db
    .select({ bin: s.trayAllocations.binNumber })
    .from(s.trayAllocations)
    .where(and(eq(s.trayAllocations.kind, "jete"), sql`${s.trayAllocations.binNumber} is not null`))
    .orderBy(desc(s.trayAllocations.createdAt))
    .limit(1);
  return row?.bin ?? null;
}
