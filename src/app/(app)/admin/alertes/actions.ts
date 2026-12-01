"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { AlertSettingsError, updateAlertSettings } from "@/modules/alertes/consultation";
import { AlertsStartError, setAlertsStartDate } from "@/modules/alertes/reglages";
import { requireUser } from "@/modules/auth/next-session";
import { ForbiddenError } from "@/modules/auth/permissions";

export interface SettingsActionState {
  error?: string;
  message?: string;
}

const number = (v: FormDataEntryValue | null) =>
  Number(
    String(v ?? "")
      .replace(",", ".")
      .trim() || NaN,
  );

export async function updateAlertSettingsAction(
  _prev: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const admin = await requireUser();
  try {
    await updateAlertSettings(db, admin, {
      unusualPercent: number(formData.get("unusualPercent")),
      minKg: number(formData.get("minKg")),
      recurrenceWeeks: number(formData.get("recurrenceWeeks")),
      stablePercent: number(formData.get("stablePercent")),
    });
  } catch (e) {
    if (e instanceof AlertSettingsError || e instanceof ForbiddenError) return { error: e.message };
    throw e;
  }
  revalidatePath("/admin/alertes");
  return {
    message: "Seuils enregistrés. Ils s'appliquent à la prochaine analyse de nuit et aux tendances dès maintenant.",
  };
}

/** Mise en service des alertes (décision du 01/12/2026) : une date, ou « hors service ». */
export async function setAlertsStartAction(
  _prev: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const admin = await requireUser();
  const off = formData.get("intent") === "off";
  const date = off ? null : String(formData.get("start") ?? "").trim() || null;
  if (!off && !date) return { error: "Indiquez la date de mise en service, ou mettez les alertes hors service." };
  try {
    await setAlertsStartDate(db, admin, date);
  } catch (e) {
    if (e instanceof AlertsStartError || e instanceof ForbiddenError) return { error: e.message };
    throw e;
  }
  revalidatePath("/admin/alertes");
  revalidatePath("/");
  revalidatePath("/alertes");
  return {
    message: date
      ? `Alertes en service à partir du ${date.split("-").reverse().join("/")}.`
      : "Alertes hors service : rien n'est calculé ni affiché.",
  };
}
