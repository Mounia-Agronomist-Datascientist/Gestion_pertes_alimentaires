/** Seuils et mise en service des alertes (docs/PHASE6.md), enregistrés en base (`alert_settings`). */
import { eq } from "drizzle-orm";
import * as s from "@/db/schema";
import type { Db } from "@/db/types";
import { type AlertSettings, DEFAULT_ALERT_SETTINGS } from "@/domain/pertes-inhabituelles";
import type { LocalDate } from "@/domain/semaine-production";
import { writeAudit } from "@/modules/audit/audit";
import { type AuthUser, requirePermission } from "@/modules/auth/permissions";

export async function loadAlertSettings(db: Db): Promise<AlertSettings> {
  const [row] = await db.select().from(s.alertSettings).where(eq(s.alertSettings.id, 1));
  return row
    ? {
        unusualRate: row.unusualRate,
        minKg: row.minKg,
        recurrenceWeeks: row.recurrenceWeeks,
        trendStableRate: row.trendStableRate,
      }
    : DEFAULT_ALERT_SETTINGS;
}

/**
 * Date de mise en service des alertes (décision du 01/12/2026) : « saisie incomplète » et alertes d'analyse ne sont
 * ni calculées ni affichées avant. null : alertes hors service (tant que l'application n'est pas lancée).
 */
export async function loadAlertsStartDate(db: Db): Promise<LocalDate | null> {
  const [row] = await db
    .select({ start: s.alertSettings.alertsStartDate })
    .from(s.alertSettings)
    .where(eq(s.alertSettings.id, 1));
  return row?.start ?? null;
}

export class AlertsStartError extends Error {}

/** Fixe (ou retire, avec null) la date de mise en service. Inscrit au journal d'audit. */
export async function setAlertsStartDate(
  db: Db,
  admin: AuthUser,
  value: string | null,
  now = new Date(),
): Promise<LocalDate | null> {
  requirePermission(admin, "referentiel.manage");
  const start = value?.trim() || null;
  if (start && !/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new AlertsStartError("Date de mise en service invalide");
  const before = await loadAlertsStartDate(db);
  await db
    .insert(s.alertSettings)
    .values({ id: 1, alertsStartDate: start, updatedAt: now, updatedBy: admin.id })
    .onConflictDoUpdate({
      target: s.alertSettings.id,
      set: { alertsStartDate: start, updatedAt: now, updatedBy: admin.id },
    });
  await writeAudit(db, {
    userId: admin.id,
    action: "update",
    entity: "alert_settings",
    entityId: null,
    before: { alertsStartDate: before },
    after: { alertsStartDate: start },
    occurredAt: now,
  });
  return start;
}
