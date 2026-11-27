import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as s from "@/db/schema";
import { seed } from "@/db/seed/seed";
import { createAccount } from "@/modules/auth/accounts";
import { allZoneIds } from "../helpers/zones";
import type { AuthUser } from "@/modules/auth/permissions";
import { ForbiddenError } from "@/modules/auth/permissions";
import { loadAuthUser } from "@/modules/auth/service";
import { getDeclarationDetail, listDeclarations } from "@/modules/declarations/queries";
import {
  BatchLineError,
  cancelDeclaration,
  correctDeclaration,
  createDeclaration,
  createDeclarationBatch,
  DeclarationConflictError,
  DeclarationError,
} from "@/modules/declarations/service";
import { createTestDb } from "../helpers/test-db";
import { allowDeclaredSales } from "../helpers/ventes-declarees";

// Jeudi 12/11/2026 à 10h (Paris) : semaine S47.
const NOW = new Date("2026-11-12T09:00:00Z");
const PASSWORD = "mot-de-passe-test";

describe("déclaration de perte", () => {
  let t: Awaited<ReturnType<typeof createTestDb>>;
  const id: Record<string, string> = {};
  let teamC: AuthUser;
  let respCond: AuthUser;
  let respPlonge: AuthUser;
  let admin: AuthUser;
  let direction: AuthUser;

  /** Identifiant d'un élément du référentiel par « type:code » ; échoue si absent. */
  function ref(key: string): string {
    const value = id[key];
    if (!value) throw new Error(`Référence de test inconnue : ${key}`);
    return value;
  }

  async function byCode<T extends { id: string; code: string | null }>(rows: T[], prefix: string) {
    for (const r of rows) if (r.code) id[`${prefix}:${r.code}`] = r.id;
  }

  beforeAll(async () => {
    t = await createTestDb();
    await seed(t.db);
    await allowDeclaredSales(t.db);
    await byCode(await t.db.select().from(s.subzones), "sz");
    await byCode(await t.db.select().from(s.zones), "zone");
    await byCode(await t.db.select().from(s.causes), "cause");
    await byCode(await t.db.select().from(s.destinations), "dest");
    await byCode(await t.db.select().from(s.containerTypes), "ct");
    for (const team of await t.db.select().from(s.teams)) id[`team:${team.letter}`] = team.id;

    // Produits de test (fictifs).
    const inserted = await t.db
      .insert(s.products)
      .values([
        { category: "sous_recette", code: "T-PUREE", name: "Purée test", defaultUnit: "kg" },
        {
          category: "produit_fini",
          code: "T-BARQ",
          name: "Barquette test",
          defaultUnit: "barquette",
          unitWeightKg: 0.35,
        },
        { category: "sous_recette", code: "T-SAUCE", name: "Sauce test", defaultUnit: "l", densityKgPerL: 1.05 },
        { category: "consommable", code: "T-FILM", name: "Film test", defaultUnit: "piece" },
      ])
      .returning();
    await byCode(inserted, "product");

    const mk = async (login: string, roleCode: string, extra: object = {}) =>
      loadAuthUser(
        t.db,
        await createAccount(t.db, { login, displayName: login, roleCode, password: PASSWORD, ...extra }),
      );
    teamC = await mk("equipe-c", "equipe", { teamId: ref("team:C"), zoneIds: await allZoneIds(t.db) });
    respCond = await mk("resp-cond", "resp_zone", { zoneIds: [ref("zone:CONDITIONNEMENT")] });
    respPlonge = await mk("resp-plonge", "resp_zone", { zoneIds: [ref("zone:PLONGE")] });
    admin = await mk("admin", "admin");
    direction = await mk("direction", "direction");
  });

  afterAll(async () => {
    await t.close();
  });

  /** Déclaration minimale valide en cuisine, modifiable par cas de test. */
  function cuisine(overrides: Record<string, unknown> = {}) {
    return {
      occurredOn: "2026-11-12",
      subzoneId: ref("sz:CUI_CUISINE"),
      product: { productId: ref("product:T-PUREE") },
      method: "pesee",
      quantity: 4.2,
      unitCode: "kg",
      causeId: ref("cause:ERREUR_PREPARATION"),
      destinations: [{ destinationId: ref("dest:ALCHIMISTES"), quantity: 4.2, binNumber: "1" }],
      ...overrides,
    };
  }

  async function load(declarationId: string) {
    const [row] = await t.db.select().from(s.lossDeclarations).where(eq(s.lossDeclarations.id, declarationId));
    return row!;
  }

  describe("attribution", () => {
    it("en cuisine, un compte équipe déclare pour son équipe (imposée par la session)", async () => {
      const r = await createDeclaration(t.db, teamC, cuisine({ teamId: ref("team:A") }), NOW);
      const row = await load(r.id);
      expect(row.teamId).toBe(ref("team:C"));
      expect(row.responsibility).toBe("equipe");
      expect(row.createdBy).toBe(teamC.id);
    });

    it("hors cuisine, la perte d'une équipe est attribuée à la zone, l'équipe restant l'auteur", async () => {
      const r = await createDeclaration(
        t.db,
        teamC,
        cuisine({
          subzoneId: ref("sz:CON_BARQUETTES"),
          product: { productId: ref("product:T-BARQ") },
          method: "comptage",
          quantity: 10,
          unitCode: "barquette",
          causeId: ref("cause:CON_NC_SCELLAGE"),
          destinations: [{ destinationId: ref("dest:ALCHIMISTES"), quantity: 10 }],
        }),
        NOW,
      );
      const row = await load(r.id);
      expect(row).toMatchObject({ teamId: null, responsibility: "zone", createdBy: teamC.id });
    });

    it("un responsable de cuisine (admin) doit choisir l'équipe", async () => {
      await expect(createDeclaration(t.db, admin, cuisine(), NOW)).rejects.toThrow(/Choisissez l'équipe/);
      const r = await createDeclaration(t.db, admin, cuisine({ teamId: ref("team:B") }), NOW);
      expect((await load(r.id)).teamId).toBe(ref("team:B"));
    });

    it("un responsable de zone ne déclare que dans sa zone", async () => {
      await expect(createDeclaration(t.db, respPlonge, cuisine({ teamId: ref("team:B") }), NOW)).rejects.toThrow(
        /vos zones/,
      );
    });

    it("la direction ne peut pas déclarer", async () => {
      await expect(createDeclaration(t.db, direction, cuisine(), NOW)).rejects.toThrow(ForbiddenError);
    });

    it("refuse une équipe désactivée pour la semaine", async () => {
      const [s47] = await t.db
        .select()
        .from(s.productionWeeks)
        .where(and(eq(s.productionWeeks.year, 2026), eq(s.productionWeeks.number, 47)));
      await t.db.insert(s.teamWeekStatus).values({ teamId: ref("team:H"), productionWeekId: s47!.id, active: false });
      await expect(createDeclaration(t.db, admin, cuisine({ teamId: ref("team:H") }), NOW)).rejects.toThrow(
        /pas active/,
      );
    });
  });

  describe("semaines et déclarations tardives", () => {
    it("rattache la perte à la semaine de sa date réelle", async () => {
      const r = await createDeclaration(t.db, teamC, cuisine(), NOW);
      expect(r.isLate).toBe(false);
    });

    it("signale une perte de la semaine précédente comme tardive, sans changer sa date", async () => {
      const r = await createDeclaration(t.db, teamC, cuisine({ occurredOn: "2026-11-11" }), NOW);
      const row = await load(r.id);
      expect(r.isLate).toBe(true);
      expect(row.occurredOn).toBe("2026-11-11");
      expect(row.productionWeekId).not.toBe(row.declaredWeekId);
    });

    it("refuse une date dans le futur", async () => {
      await expect(createDeclaration(t.db, teamC, cuisine({ occurredOn: "2026-11-13" }), NOW)).rejects.toThrow(/futur/);
    });
  });

  describe("quantités", () => {
    it("pesée en gastros sur échelle : tare déduite et versions de tare conservées", async () => {
      const r = await createDeclaration(
        t.db,
        teamC,
        cuisine({
          quantity: null,
          unitCode: null,
          tare: {
            grossKg: 60,
            gastros: [{ containerTypeId: ref("ct:GASTRO_1"), count: 10 }],
            supportTypeId: ref("ct:ECHELLE_CLASSIQUE"),
          },
          destinations: [{ destinationId: ref("dest:ALCHIMISTES"), quantity: 28, binNumber: "1" }],
        }),
        NOW,
      );
      const row = await load(r.id);
      expect(row).toMatchObject({ quantity: 60, tareTotalKg: 32, netQuantity: 28, netKg: 28, kgStatus: "pese" });
      const containers = await t.db
        .select()
        .from(s.declarationContainers)
        .where(eq(s.declarationContainers.declarationId, r.id));
      expect(containers.map((c) => c.tareKgSnapshot).sort((a, b) => a - b)).toEqual([11, 21]);
    });

    it("une tare modifiée après coup ne change pas la déclaration enregistrée", async () => {
      const r = await createDeclaration(
        t.db,
        teamC,
        cuisine({
          quantity: null,
          unitCode: null,
          tare: { grossKg: 10, gastros: [{ containerTypeId: ref("ct:GASTRO_4"), count: 2 }] },
          destinations: [{ destinationId: ref("dest:ALCHIMISTES"), quantity: 5.5, binNumber: "1" }],
        }),
        NOW,
      );
      const [current] = await t.db
        .select()
        .from(s.containerTares)
        .where(eq(s.containerTares.containerTypeId, ref("ct:GASTRO_4")));
      await t.db.update(s.containerTares).set({ validTo: "2026-11-12" }).where(eq(s.containerTares.id, current!.id));
      await t.db
        .insert(s.containerTares)
        .values({ containerTypeId: ref("ct:GASTRO_4"), unitTareKg: 2.4, validFrom: "2026-11-13" });
      expect((await load(r.id)).netKg).toBe(5.5);
    });

    it("refuse un poids brut inférieur à la tare", async () => {
      await expect(
        createDeclaration(
          t.db,
          teamC,
          cuisine({
            quantity: null,
            unitCode: null,
            tare: { grossKg: 2, gastros: [{ containerTypeId: ref("ct:GASTRO_1"), count: 3 }] },
          }),
          NOW,
        ),
      ).rejects.toThrow(/supérieur à la tare/);
    });

    it("convertit les barquettes avec le poids unitaire (méthode « conversion automatique »)", async () => {
      const r = await createDeclaration(
        t.db,
        respCond,
        cuisine({
          subzoneId: ref("sz:CON_BARQUETTES"),
          product: { productId: ref("product:T-BARQ") },
          method: "comptage",
          quantity: 12,
          unitCode: "barquette",
          causeId: ref("cause:CON_NC_POIDS"),
          destinations: [
            { destinationId: ref("dest:EN_ATTENTE"), quantity: 8 },
            { destinationId: ref("dest:ALCHIMISTES"), quantity: 4 },
          ],
        }),
        NOW,
      );
      const row = await load(r.id);
      expect(row).toMatchObject({
        netKg: 4.2,
        kgStatus: "converti",
        measurementMethod: "conversion_reference",
        conversionFactorUsed: 0.35,
      });
      const dest = await t.db
        .select()
        .from(s.declarationDestinations)
        .where(eq(s.declarationDestinations.declarationId, r.id));
      expect(dest.map((d) => d.netKg).sort()).toEqual([1.4, 2.8]);
    });

    it("Cuisine/production, aux 4 postes : pièces, pesée ou estimation ; ni contenants comptés ; consommables comptés", async () => {
      const two = [{ destinationId: ref("dest:ALCHIMISTES"), quantity: 2, binNumber: "1" }];
      await expect(
        createDeclaration(
          t.db,
          teamC,
          cuisine({ method: "estimation_manuelle", quantity: 2, unitCode: "kg", destinations: two }),
          NOW,
        ),
      ).resolves.toBeTruthy();
      await expect(
        createDeclaration(
          t.db,
          teamC,
          cuisine({ method: "comptage", quantity: 2, unitCode: "piece", destinations: two }),
          NOW,
        ),
      ).resolves.toBeTruthy();
      await expect(
        createDeclaration(
          t.db,
          teamC,
          cuisine({ method: "comptage", quantity: 2, unitCode: "contenant", destinations: two }),
          NOW,
        ),
      ).rejects.toThrow(/Unité non proposée/);
      await expect(
        createDeclaration(
          t.db,
          teamC,
          cuisine({
            product: { freeLabel: "Film étirable", category: "consommable" },
            method: "pesee",
            quantity: 2,
            unitCode: "kg",
            destinations: two,
          }),
          NOW,
        ),
      ).rejects.toThrow(/Unité non proposée/);
    });

    it("convertit les litres avec la densité, jamais 1 L = 1 kg", async () => {
      const withDensity = await createDeclaration(
        t.db,
        teamC,
        cuisine({
          subzoneId: ref("sz:CUI_DEBOITAGE"),
          product: { productId: ref("product:T-SAUCE") },
          method: "estimation_manuelle",
          quantity: 2,
          unitCode: "l",
          destinations: [{ destinationId: ref("dest:ALCHIMISTES"), quantity: 2, binNumber: "1" }],
        }),
        NOW,
      );
      expect((await load(withDensity.id)).netKg).toBe(2.1);
      const freeLabel = await createDeclaration(
        t.db,
        teamC,
        cuisine({
          subzoneId: ref("sz:CUI_DEBOITAGE"),
          product: { freeLabel: "Jus inconnu", category: "matiere_premiere" },
          method: "estimation_manuelle",
          quantity: 2,
          unitCode: "l",
          destinations: [{ destinationId: ref("dest:ALCHIMISTES"), quantity: 2, binNumber: "1" }],
        }),
        NOW,
      );
      expect(await load(freeLabel.id)).toMatchObject({
        netKg: null,
        kgStatus: "non_converti",
        productUnlisted: true,
        productName: "Jus inconnu",
      });
    });

    it("un consommable reste en unités, jamais en kg alimentaires", async () => {
      const r = await createDeclaration(
        t.db,
        respCond,
        cuisine({
          subzoneId: ref("sz:CON_BARQUETTES"),
          product: { productId: ref("product:T-FILM") },
          method: "comptage",
          quantity: 30,
          unitCode: "piece",
          causeId: ref("cause:CON_INTEGRITE"),
          destinations: [{ destinationId: ref("dest:ALCHIMISTES"), quantity: 30 }],
        }),
        NOW,
      );
      expect(await load(r.id)).toMatchObject({ netKg: null, kgStatus: "sans_objet" });
    });

    it("refuse une unité non proposée pour la méthode", async () => {
      await expect(createDeclaration(t.db, teamC, cuisine({ unitCode: "l" }), NOW)).rejects.toThrow(
        /Unité non proposée/,
      );
    });
  });

  describe("causes", () => {
    it("refuse une cause d'une autre zone", async () => {
      await expect(
        createDeclaration(t.db, teamC, cuisine({ causeId: ref("cause:CON_SCELLAGE") }), NOW),
      ).rejects.toThrow(/cette zone/);
    });

    it("une cause réservée à un poste n'est acceptée qu'à ce poste", async () => {
      const [restricted] = await t.db
        .insert(s.causes)
        .values({ name: "Cause du déboîtage (test)", status: "active", displayOrder: 900 })
        .returning();
      await t.db.insert(s.causeZones).values({ causeId: restricted!.id, zoneId: ref("zone:CUISINE") });
      await t.db.insert(s.causeSubzones).values({ causeId: restricted!.id, subzoneId: ref("sz:CUI_DEBOITAGE") });
      await expect(createDeclaration(t.db, teamC, cuisine({ causeId: restricted!.id }), NOW)).rejects.toThrow(
        /sous-zone/,
      );
      const r = await createDeclaration(
        t.db,
        teamC,
        cuisine({ subzoneId: ref("sz:CUI_DEBOITAGE"), causeId: restricted!.id }),
        NOW,
      );
      expect(r.id).toBeTruthy();
    });

    it("« Autres causes » est acceptée partout", async () => {
      const r = await createDeclaration(
        t.db,
        teamC,
        cuisine({ causeId: ref("cause:AUTRES"), comment: "Bac renversé" }),
        NOW,
      );
      expect(await load(r.id)).toMatchObject({ causeName: "Autres causes", comment: "Bac renversé" });
    });
  });

  describe("destinations", () => {
    it("répartit 20 kg entre quatre destinations", async () => {
      const r = await createDeclaration(
        t.db,
        teamC,
        cuisine({
          quantity: 20,
          destinations: [
            { destinationId: ref("dest:DON"), quantity: 5 },
            { destinationId: ref("dest:VENTE_FLASH"), quantity: 8 },
            { destinationId: ref("dest:REUTILISATION"), quantity: 4 },
            { destinationId: ref("dest:ALCHIMISTES"), quantity: 3, binNumber: "1" },
          ],
        }),
        NOW,
      );
      expect(await t.db.$count(s.declarationDestinations, eq(s.declarationDestinations.declarationId, r.id))).toBe(4);
    });

    it("exige une justification en cas d'écart, et la conserve", async () => {
      const unbalanced = cuisine({ quantity: 20, destinations: [{ destinationId: ref("dest:DON"), quantity: 17 }] });
      await expect(createDeclaration(t.db, teamC, unbalanced, NOW)).rejects.toThrow(/il reste 3 à affecter/);
      const r = await createDeclaration(
        t.db,
        teamC,
        { ...unbalanced, destinationGapJustification: "3 kg non récupérables" },
        NOW,
      );
      expect((await load(r.id)).destinationGapJustification).toBe("3 kg non récupérables");
    });
  });

  describe("historisation", () => {
    it("enregistre la version 1 complète et une entrée d'audit", async () => {
      const r = await createDeclaration(t.db, teamC, cuisine(), NOW);
      const [revision] = await t.db
        .select()
        .from(s.declarationRevisions)
        .where(eq(s.declarationRevisions.declarationId, r.id));
      expect(revision).toMatchObject({ revision: 1, status: "validee", changedBy: teamC.id });
      expect((revision!.data as { declaration: { productName: string } }).declaration.productName).toBe("Purée test");
      const audit = await t.db
        .select()
        .from(s.auditLog)
        .where(and(eq(s.auditLog.entity, "loss_declaration"), eq(s.auditLog.entityId, r.id)));
      expect(audit.map((a) => a.action)).toEqual(["create"]);
    });

    it("conserve le nom du produit au moment de la saisie (instantané)", async () => {
      const r = await createDeclaration(t.db, teamC, cuisine(), NOW);
      await t.db
        .update(s.products)
        .set({ name: "Purée renommée" })
        .where(eq(s.products.id, ref("product:T-PUREE")));
      expect((await load(r.id)).productName).toBe("Purée test");
    });

    it("n'enregistre rien si la saisie est refusée", async () => {
      const before = await t.db.$count(s.lossDeclarations);
      await expect(
        createDeclaration(t.db, teamC, cuisine({ causeId: ref("cause:CON_SCELLAGE") }), NOW),
      ).rejects.toThrow(DeclarationError);
      expect(await t.db.$count(s.lossDeclarations)).toBe(before);
    });
  });

  describe("corrections, annulations et historique", () => {
    let teamA: AuthUser;
    // Perte du 12/11 : dernier jour du délai le 19/11, hors délai le 20/11.
    const DAY_8 = new Date("2026-11-20T08:00:00Z");

    beforeAll(async () => {
      teamA = await loadAuthUser(
        t.db,
        await createAccount(t.db, {
          login: "equipe-a",
          displayName: "equipe-a",
          roleCode: "equipe",
          teamId: ref("team:A"),
          password: PASSWORD,
        }),
      );
    });

    async function linesOf(declarationId: string) {
      return t.db
        .select()
        .from(s.declarationDestinations)
        .where(eq(s.declarationDestinations.declarationId, declarationId));
    }

    it("une correction crée la version 2, garde la version 1 et la date de saisie initiale", async () => {
      const created = await createDeclaration(t.db, teamC, cuisine(), NOW);
      const later = new Date("2026-11-12T13:00:00Z");
      await correctDeclaration(
        t.db,
        teamC,
        created.id,
        cuisine({
          quantity: 3.8,
          destinations: [{ destinationId: ref("dest:ALCHIMISTES"), quantity: 3.8, binNumber: "1" }],
        }),
        { reason: "Erreur de pesée", expectedRevision: 1 },
        later,
      );
      const row = await load(created.id);
      expect(row).toMatchObject({ status: "corrigee", revision: 2, netKg: 3.8 });
      expect(row.declaredAt.toISOString()).toBe(NOW.toISOString());

      const lines = await linesOf(created.id);
      expect(lines.map((l) => [l.revision, l.quantity]).sort()).toEqual([
        [1, 4.2],
        [2, 3.8],
      ]);

      const revisions = await t.db
        .select()
        .from(s.declarationRevisions)
        .where(eq(s.declarationRevisions.declarationId, created.id));
      expect(revisions.find((r) => r.revision === 2)).toMatchObject({ status: "corrigee", reason: "Erreur de pesée" });

      const [audit] = await t.db
        .select()
        .from(s.auditLog)
        .where(and(eq(s.auditLog.entityId, created.id), eq(s.auditLog.action, "update")));
      expect((audit!.before as { declaration: { netKg: number } }).declaration.netKg).toBe(4.2);
      expect((audit!.after as { declaration: { netKg: number } }).declaration.netKg).toBe(3.8);
    });

    it("exige un motif", async () => {
      const created = await createDeclaration(t.db, teamC, cuisine(), NOW);
      await expect(
        correctDeclaration(t.db, teamC, created.id, cuisine(), { reason: " ", expectedRevision: 1 }, NOW),
      ).rejects.toThrow(/motif/);
    });

    it("refuse une correction faite sur une version périmée (modification simultanée)", async () => {
      const created = await createDeclaration(t.db, teamC, cuisine(), NOW);
      await correctDeclaration(
        t.db,
        teamC,
        created.id,
        cuisine({ comment: "1" }),
        { reason: "premier", expectedRevision: 1 },
        NOW,
      );
      await expect(
        correctDeclaration(
          t.db,
          teamC,
          created.id,
          cuisine({ comment: "2" }),
          { reason: "second", expectedRevision: 1 },
          NOW,
        ),
      ).rejects.toThrow(DeclarationConflictError);
    });

    it("une équipe ne voit ni ne corrige les déclarations d'une autre équipe", async () => {
      const created = await createDeclaration(t.db, teamC, cuisine(), NOW);
      await expect(
        correctDeclaration(t.db, teamA, created.id, cuisine(), { reason: "test", expectedRevision: 1 }, NOW),
      ).rejects.toThrow(/introuvable/);
      expect(await getDeclarationDetail(t.db, teamA, created.id, NOW)).toBeNull();
      expect((await listDeclarations(t.db, teamA)).some((d) => d.id === created.id)).toBe(false);
    });

    it("une équipe corrige jusqu'à une semaine après la fin de la semaine de production ; ensuite, un responsable", async () => {
      const created = await createDeclaration(t.db, teamC, cuisine(), NOW); // perte du 12/11, semaine S47 (12/11 → 18/11)
      const lastDay = new Date("2026-11-25T18:00:00Z"); // 18/11 + 7 jours
      const tooLate = new Date("2026-11-26T08:00:00Z");
      expect((await getDeclarationDetail(t.db, teamC, created.id, DAY_8))?.canModify).toBe(true);
      expect((await getDeclarationDetail(t.db, teamC, created.id, lastDay))?.canModify).toBe(true);
      expect((await getDeclarationDetail(t.db, teamC, created.id, tooLate))?.canModify).toBe(false);
      // Correction après le délai de déclaration (7 jours après la perte) mais dans le délai de correction : acceptée.
      await correctDeclaration(
        t.db,
        teamC,
        created.id,
        cuisine(),
        { reason: "pesée corrigée", expectedRevision: 1 },
        lastDay,
      );
      await expect(
        correctDeclaration(t.db, teamC, created.id, cuisine(), { reason: "trop tard", expectedRevision: 2 }, tooLate),
      ).rejects.toThrow(/responsable/);
      await correctDeclaration(
        t.db,
        admin,
        created.id,
        cuisine({ teamId: ref("team:C") }),
        { reason: "correction responsable", expectedRevision: 2 },
        tooLate,
      );
      expect((await load(created.id)).revision).toBe(3);
    });

    it("une équipe déclare une perte jusqu'à 7 jours après ; au-delà, seul un responsable le peut", async () => {
      expect((await createDeclaration(t.db, teamC, cuisine({ occurredOn: "2026-11-05" }), NOW)).isLate).toBe(true);
      await expect(createDeclaration(t.db, teamC, cuisine({ occurredOn: "2026-11-04" }), NOW)).rejects.toThrow(
        /plus de 7 jours/,
      );
      const byAdmin = await createDeclaration(
        t.db,
        admin,
        cuisine({ occurredOn: "2026-11-04", teamId: ref("team:C") }),
        NOW,
      );
      expect(byAdmin.id).toBeTruthy();
    });

    it("indique le nombre de jours entre la perte et sa saisie", async () => {
      const sameDay = await createDeclaration(t.db, teamC, cuisine(), NOW);
      const twoDays = await createDeclaration(t.db, teamC, cuisine({ occurredOn: "2026-11-10" }), NOW);
      expect((await getDeclarationDetail(t.db, teamC, sameDay.id, NOW))?.delayDays).toBe(0);
      expect((await getDeclarationDetail(t.db, teamC, twoDays.id, NOW))?.delayDays).toBe(2);
    });

    it("un responsable de zone corrige dans sa zone uniquement", async () => {
      const inCond = await createDeclaration(
        t.db,
        teamC,
        cuisine({
          subzoneId: ref("sz:CON_BARQUETTES"),
          causeId: ref("cause:CON_NC_SCELLAGE"),
          destinations: [{ destinationId: ref("dest:ALCHIMISTES"), quantity: 4.2 }],
        }),
        NOW,
      );
      const inKitchen = await createDeclaration(t.db, teamC, cuisine(), NOW);
      expect((await getDeclarationDetail(t.db, respCond, inCond.id, NOW))?.canModify).toBe(true);
      expect(await getDeclarationDetail(t.db, respCond, inKitchen.id, NOW)).toBeNull();
      // L'équipe auteur voit aussi sa saisie faite au conditionnement.
      expect(await getDeclarationDetail(t.db, teamC, inCond.id, NOW)).not.toBeNull();
    });

    it("une annulation garde la déclaration consultable mais la sort de la liste par défaut", async () => {
      const created = await createDeclaration(t.db, teamC, cuisine(), NOW);
      await cancelDeclaration(t.db, teamC, created.id, { reason: "Doublon", expectedRevision: 1 }, NOW);
      expect(await load(created.id)).toMatchObject({ status: "annulee", revision: 2 });
      expect((await listDeclarations(t.db, teamC)).some((d) => d.id === created.id)).toBe(false);
      expect((await listDeclarations(t.db, teamC, { includeCancelled: true })).some((d) => d.id === created.id)).toBe(
        true,
      );
      const detail = await getDeclarationDetail(t.db, teamC, created.id, NOW);
      expect(detail?.canModify).toBe(false);
      expect(detail?.destinations).toHaveLength(1);
      expect(detail?.revisions.map((r) => r.status)).toEqual(["annulee", "validee"]);
      await expect(
        correctDeclaration(
          t.db,
          admin,
          created.id,
          cuisine({ teamId: ref("team:C") }),
          { reason: "essai", expectedRevision: 2 },
          NOW,
        ),
      ).rejects.toThrow(/annulée/);
    });

    it("la direction ne lit pas le détail des déclarations", async () => {
      expect(await listDeclarations(t.db, direction)).toEqual([]);
    });
  });
});

describe("déclaration groupée", () => {
  let t: Awaited<ReturnType<typeof createTestDb>>;
  let teamC: AuthUser;
  const ref: Record<string, string> = {};
  const NOW = new Date("2026-11-12T16:00:00Z");

  beforeAll(async () => {
    t = await createTestDb();
    await seed(t.db);
    for (const r of await t.db.select().from(s.subzones)) ref[`sz:${r.code}`] = r.id;
    for (const r of await t.db.select().from(s.causes)) if (r.code) ref[`cause:${r.code}`] = r.id;
    for (const r of await t.db.select().from(s.destinations)) ref[`dest:${r.code}`] = r.id;
    const [team] = await t.db.select().from(s.teams).where(eq(s.teams.letter, "C"));
    teamC = await loadAuthUser(
      t.db,
      await createAccount(t.db, {
        login: "equipe-c",
        displayName: "equipe-c",
        roleCode: "equipe",
        teamId: team!.id,
        password: PASSWORD,
      }),
    );
  });

  afterAll(async () => {
    await t.close();
  });

  const line = (quantity: number, causeCode = "ERREUR_PREPARATION") => ({
    occurredOn: "2026-11-12",
    subzoneId: ref["sz:CUI_DEBOITAGE"],
    product: { freeLabel: "Produit test", category: "sous_recette" },
    method: "pesee",
    quantity,
    unitCode: "kg",
    causeId: ref[`cause:${causeCode}`],
    destinations: [{ destinationId: ref["dest:ALCHIMISTES"], quantity, binNumber: "1" }],
  });

  it("enregistre toutes les lignes dans un même lot", async () => {
    const created = await createDeclarationBatch(t.db, teamC, [line(1), line(2), line(3)], NOW);
    expect(created).toHaveLength(3);
    const rows = await t.db.select().from(s.lossDeclarations);
    expect(new Set(rows.map((r) => r.batchId)).size).toBe(1);
    expect(rows[0]!.batchId).not.toBeNull();
    expect(await t.db.$count(s.declarationRevisions)).toBe(3);
  });

  it("n'enregistre rien si une seule ligne est invalide, et indique laquelle", async () => {
    const before = await t.db.$count(s.lossDeclarations);
    const error = await createDeclarationBatch(t.db, teamC, [line(1), line(2, "CON_SCELLAGE"), line(3)], NOW).catch(
      (e) => e,
    );
    expect(error).toBeInstanceOf(BatchLineError);
    expect(error.lineIndex).toBe(1);
    expect(error.message).toMatch(/^Ligne 2 : .*zone/);
    expect(await t.db.$count(s.lossDeclarations)).toBe(before);
  });

  it("refuse une liste vide", async () => {
    await expect(createDeclarationBatch(t.db, teamC, [], NOW)).rejects.toThrow(/vide/);
  });

  it("salle des cartons : une perte répartie entre causes devient une perte par cause (27/11/2026)", async () => {
    const admin = await loadAuthUser(
      t.db,
      await createAccount(t.db, {
        login: "admin-cartons",
        displayName: "admin-cartons",
        roleCode: "admin",
        password: PASSWORD,
      }),
    );
    const tray = (causeCode: string, destinations: [string, number][]) => ({
      occurredOn: "2026-11-12",
      subzoneId: ref["sz:CON_BARQUETTES"],
      product: { freeLabel: "Plat test", category: "recette" },
      method: "pesee",
      quantity: destinations.reduce((sum, [, q]) => sum + q, 0),
      unitCode: "kg",
      causeId: ref[`cause:${causeCode}`],
      destinations: destinations.map(([code, quantity]) => ({ destinationId: ref[`dest:${code}`], quantity })),
    });
    const created = await createDeclarationBatch(
      t.db,
      admin,
      [
        tray("CON_TESTS", [["ALCHIMISTES", 0.6]]),
        tray("CON_INTEGRITE", [
          ["ALCHIMISTES", 0.9],
          ["EN_ATTENTE", 0.6],
        ]),
      ],
      NOW,
    );
    expect(created.map((d) => d.netQuantity)).toEqual([0.6, 1.5]);
    // Seulement la poubelle des Alchimistes ou l'attente de répartition à ce poste ; l'attente nulle part ailleurs.
    await expect(createDeclarationBatch(t.db, admin, [tray("CON_TESTS", [["ORDURES", 1]])], NOW)).rejects.toThrow(
      /Ordures ménagères/,
    );
    await expect(
      createDeclarationBatch(
        t.db,
        teamC,
        [{ ...line(1), destinations: [{ destinationId: ref["dest:EN_ATTENTE"], quantity: 1 }] }],
        NOW,
      ),
    ).rejects.toThrow(/En attente de répartition/);
    // Les anciennes causes de la salle des cartons ne sont plus proposées au poste des barquettes.
    await expect(
      createDeclarationBatch(t.db, admin, [tray("CON_SCELLAGE", [["ALCHIMISTES", 1]])], NOW),
    ).rejects.toThrow(/sous-zone/);
  });
});
