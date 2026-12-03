import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as s from "@/db/schema";
import { seed } from "@/db/seed/seed";
import { createAccount } from "@/modules/auth/accounts";
import type { AuthUser } from "@/modules/auth/permissions";
import { loadAuthUser } from "@/modules/auth/service";
import { createDeclaration } from "@/modules/declarations/service";
import { dlcGap } from "@/modules/statistiques/dlc";
import { createTestDb } from "../helpers/test-db";

describe("DLC restante des produits jetés en Réception et en Stockage (R51)", () => {
  let t: Awaited<ReturnType<typeof createTestDb>>;
  let admin: AuthUser;
  const NOW = new Date("2026-11-13T10:00:00Z");
  const S47 = { kind: "semaine" as const, year: 2026, number: 47 };
  const id = async (table: typeof s.subzones | typeof s.causes | typeof s.destinations, code: string) =>
    (await t.db.select().from(table).where(eq(table.code, code)))[0]!.id;
  const declare = async (name: string, kg: number, extra: Record<string, unknown>, destination = "ALCHIMISTES") =>
    createDeclaration(
      t.db,
      admin,
      {
        occurredOn: "2026-11-12",
        subzoneId: await id(s.subzones, "REC_RECEPTION"),
        product: { freeLabel: name, category: "matiere_premiere" },
        method: "pesee",
        quantity: kg,
        unitCode: "kg",
        causeId: await id(s.causes, "REC_CASSE_MANIP"),
        destinations: [{ destinationId: await id(s.destinations, destination), quantity: kg }],
        ...extra,
      },
      NOW,
    );

  beforeAll(async () => {
    t = await createTestDb();
    await seed(t.db);
    admin = await loadAuthUser(
      t.db,
      await createAccount(t.db, {
        login: "admin",
        displayName: "Administration",
        roleCode: "admin",
        password: "mot-de-passe-admin",
      }),
    );
  });

  afterAll(async () => {
    await t.close();
  });

  it("répartit les kg par jours de DLC restants, lot par lot, sans les retours fournisseur", async () => {
    // Jetée le 12/11 : 6 kg avec encore 1 jour, 4 kg DLC dépassée de 2 jours.
    await declare("Crème", 10, {
      lots: [
        { lotNumber: "A", dlc: "2026-11-13", quantity: 6 },
        { lotNumber: "B", dlc: "2026-11-10", quantity: 4 },
      ],
    });
    // DLC en mois et année : fin novembre, 18 jours.
    await declare("Farine", 5, { lots: [{ lotNumber: null, dlc: "2026-11-30", quantity: 5, dlcMonth: true }] });
    // Sans DLC visible, et sans lot : DLC inconnue.
    await declare("Lait", 3, { lots: [{ lotNumber: null, dlc: null, quantity: 3, dlcHidden: true }] });
    await declare("Beurre", 2, {});
    // Retour fournisseur : pas une perte, hors du calcul.
    await declare("Yaourt", 7, { lots: [{ lotNumber: "R", dlc: "2026-11-20", quantity: 7 }] }, "RETOUR_FOURNISSEUR");

    const { report } = await dlcGap(t.db, admin, S47, {});
    expect(report.totalKg).toBe(20);
    expect(report.knownKg).toBe(15);
    expect(report.validKg).toBe(11);
    expect(report.oneDayKg).toBe(11);
    expect(report.buckets.find((b) => b.key === "j1")!.kg).toBe(6);
    expect(report.buckets.find((b) => b.key === "depassee")!.kg).toBe(4);
    expect(report.buckets.find((b) => b.key === "j8")!.kg).toBe(5);
    // (6×1 − 4×2 + 5×18) / 15 = 5,9 jours.
    expect(report.meanDays).toBe(5.9);
    expect(report.validProducts.map((p) => p.name)).toEqual(["Crème", "Farine"]);
  });
});
