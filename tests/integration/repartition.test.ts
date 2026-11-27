import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as s from "@/db/schema";
import { seed } from "@/db/seed/seed";
import { createAccount } from "@/modules/auth/accounts";
import type { AuthUser } from "@/modules/auth/permissions";
import { loadAuthUser } from "@/modules/auth/service";
import { createDeclaration } from "@/modules/declarations/service";
import { saveSurplusImport } from "@/modules/imports/surplus/service";
import {
  addAllocation,
  allocationJournal,
  deleteAllocation,
  trayStockStatus,
  waitingTrayCount,
} from "@/modules/repartition";
import { createTestDb } from "../helpers/test-db";

const NOW = new Date("2026-11-27T10:00:00Z");
const TODAY = "2026-11-27";

describe("répartition des barquettes en attente (27/11/2026)", () => {
  let t: Awaited<ReturnType<typeof createTestDb>>;
  let admin: AuthUser;
  let colleague: AuthUser;
  let team: AuthUser;

  beforeAll(async () => {
    t = await createTestDb();
    await seed(t.db);
    const zone = (await t.db.select().from(s.zones).where(eq(s.zones.code, "CONDITIONNEMENT")))[0]!.id;
    const account = async (login: string, roleCode: string) =>
      loadAuthUser(
        t.db,
        await createAccount(t.db, {
          login,
          displayName: login,
          roleCode,
          password: "mot-de-passe-test",
          zoneIds: [zone],
        }),
      );
    admin = await account("admin", "admin");
    colleague = await account("repartition", "repartition");
    team = await account("resp-cartons", "resp_zone");

    // Une perte en salle des cartons : 2 kg à la poubelle, 3 kg en attente (le 26/11).
    const ref = async (table: typeof s.subzones | typeof s.causes | typeof s.destinations, code: string) =>
      (await t.db.select().from(table).where(eq(table.code, code)))[0]!.id;
    const d = await createDeclaration(
      t.db,
      admin,
      {
        occurredOn: "2026-11-26",
        subzoneId: await ref(s.subzones, "CON_BARQUETTES"),
        product: { freeLabel: "Plat test", category: "recette" },
        method: "pesee",
        quantity: 5,
        unitCode: "kg",
        causeId: await ref(s.causes, "CON_NC_POIDS"),
        destinations: [
          { destinationId: await ref(s.destinations, "ALCHIMISTES"), quantity: 2 },
          { destinationId: await ref(s.destinations, "EN_ATTENTE"), quantity: 3 },
        ],
      },
      NOW,
    );
    // Pesée en kg : pas comptée en barquettes. Une perte comptée en barquettes : 40 en attente (même jour).
    const status = await trayStockStatus(t.db, admin, TODAY);
    expect(status).toMatchObject({ stock: 0, notCountedLines: 1, notCountedKg: 3 });
    await t.db.update(s.lossDeclarations).set({ netUnitCode: "barquette" }).where(eq(s.lossDeclarations.id, d.id));
    await t.db
      .update(s.declarationDestinations)
      .set({ quantity: 40 })
      .where(eq(s.declarationDestinations.declarationId, d.id));
  });

  afterAll(async () => {
    await t.close();
  });

  it("seuls l'administration et le rôle « Répartition des surplus » y ont accès", async () => {
    expect(await waitingTrayCount(t.db, team, TODAY)).toBe(0);
    await expect(trayStockStatus(t.db, team, TODAY)).rejects.toThrow();
    await expect(addAllocation(t.db, team, { type: "personnel", date: TODAY, trays: 1 }, TODAY)).rejects.toThrow();
  });

  it("chaque saisie retire ses barquettes du stock ; ventes et collectes vont dans les statistiques des surplus", async () => {
    // Le 26/11 est un jour de production terminé sans personnel noté : jusqu'à 300 comptées d'office.
    const days = await t.db.select().from(s.productionDays).where(eq(s.productionDays.day, "2026-11-26"));
    expect(days[0]?.isProductionDay).toBe(true);
    expect((await trayStockStatus(t.db, colleague, TODAY)).stock).toBe(0);

    // Personnel noté le 26/11 : plus rien d'office ce jour-là.
    await addAllocation(t.db, colleague, { type: "personnel", date: "2026-11-26", trays: "10" }, TODAY, NOW);
    expect(await waitingTrayCount(t.db, colleague, TODAY)).toBe(30);

    await addAllocation(
      t.db,
      colleague,
      {
        type: "tgtg",
        date: TODAY,
        offeredTrays: "20",
        trays: "12",
        formula: "6P",
        amountEur: "49,98".replace(",", "."),
      },
      TODAY,
      NOW,
    );
    await addAllocation(
      t.db,
      colleague,
      { type: "vente_flash", date: TODAY, formula: "12P", boxes: "1", breakfastBoxes: "0", amountEur: null },
      TODAY,
      NOW,
    );
    await addAllocation(
      t.db,
      colleague,
      {
        type: "linkee",
        date: TODAY,
        dishName: "Plat test",
        lot: "L48-261126-L2-VI01",
        bestBefore: null,
        trays: "3",
        collected: true,
      },
      TODAY,
      NOW,
    );
    await addAllocation(t.db, colleague, { type: "jete", date: TODAY, trays: "2", binNumber: "4" }, TODAY, NOW);
    await addAllocation(t.db, colleague, { type: "tgtg_versement", date: TODAY, amountEur: "120" }, TODAY, NOW);
    // 30 − 12 − 12 − 3 − 2 = 1.
    expect(await waitingTrayCount(t.db, colleague, TODAY)).toBe(1);

    const manual = await t.db.select().from(s.surplusEntries);
    expect(manual.map((e) => [e.source, e.kind, e.trays, e.importId])).toEqual(
      expect.arrayContaining([
        ["tgtg", "vente", 12, null],
        ["vente_flash", "vente", 12, null],
        ["linkee", "don", 3, null],
        ["tgtg", "versement", 0, null],
      ]),
    );
    expect(manual.find((e) => e.source === "linkee")).toMatchObject({ dishCode: "VI01", producedOn: "2026-11-26" });

    const journal = await allocationJournal(t.db, colleague, TODAY);
    expect(journal.map((j) => j.kind).sort()).toEqual(
      ["jete", "linkee", "personnel", "tgtg", "versement", "vente_flash"].sort(),
    );
  });

  it("refuse une date future, une formule sans nombre par box et plus de vendues que de proposées", async () => {
    await expect(
      addAllocation(t.db, colleague, { type: "personnel", date: "2026-11-28", trays: "1" }, TODAY),
    ).rejects.toThrow(/futur/);
    await expect(
      addAllocation(
        t.db,
        colleague,
        { type: "vente_flash", date: TODAY, formula: "Box", boxes: "1", breakfastBoxes: "0", amountEur: null },
        TODAY,
      ),
    ).rejects.toThrow(/par box/);
    await expect(
      addAllocation(
        t.db,
        colleague,
        { type: "tgtg", date: TODAY, offeredTrays: "5", trays: "6", amountEur: null },
        TODAY,
      ),
    ).rejects.toThrow(/proposées/);
  });

  it("une saisie se supprime ; une ligne d'un fichier non", async () => {
    const jete = (await t.db.select().from(s.trayAllocations).where(eq(s.trayAllocations.kind, "jete")))[0]!;
    await deleteAllocation(t.db, colleague, { table: "allocation", id: jete.id }, NOW);
    expect(await waitingTrayCount(t.db, colleague, TODAY)).toBe(3);
  });

  it("la page remplace les fichiers : un fichier ignore les jours à partir de son démarrage", async () => {
    const line = (date: string) => ({
      kind: "vente" as const,
      date,
      trays: 10,
      breakfastTrays: 0,
      offeredTrays: 10,
      boxes: null,
      breakfastBoxes: null,
      formula: "6P",
      amountEur: 40,
      code: null,
      note: null,
      dishName: null,
      lot: null,
      dishCode: null,
      producedOn: null,
      bestBefore: null,
      collected: null,
    });
    const saved = await saveSurplusImport(
      t.db,
      admin,
      {
        source: "tgtg",
        fileName: "VENTES TGTG.xlsx",
        sheets: ["TGTG2026"],
        periodFrom: "2026-11-20",
        periodTo: TODAY,
        entries: [line("2026-11-20"), line(TODAY)],
        warnings: [],
      },
      NOW,
    );
    expect(saved).toMatchObject({ entries: 1, ignored: 1, start: "2026-11-26", periodTo: "2026-11-25" });
    // Les saisies de la page ne sont pas remplacées par le fichier.
    const manual = await t.db.select().from(s.surplusEntries).where(eq(s.surplusEntries.source, "tgtg"));
    expect(manual.filter((e) => e.importId == null && e.replacedByImportId == null)).toHaveLength(2);
    await expect(
      saveSurplusImport(
        t.db,
        admin,
        {
          source: "tgtg",
          fileName: "VENTES TGTG.xlsx",
          sheets: ["TGTG2026"],
          periodFrom: TODAY,
          periodTo: TODAY,
          entries: [line(TODAY)],
          warnings: [],
        },
        NOW,
      ),
    ).rejects.toThrow(/rien à importer/);
  });
});
