"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { toProductionLocalDate } from "@/domain/semaine-production";
import { requireUser } from "@/modules/auth/next-session";
import { ForbiddenError } from "@/modules/auth/permissions";
import { AllocationError, addAllocation, deleteAllocation } from "@/modules/repartition";

export interface AllocationState {
  error?: string;
  message?: string;
}

const LABELS: Record<string, string> = {
  personnel: "Barquettes du personnel notées",
  jete: "Barquettes jetées notées",
  tgtg: "Vente Too Good To Go notée",
  tgtg_versement: "Versement Too Good To Go noté",
  vente_flash: "Vente flash notée",
  linkee: "Collecte Linkee notée",
};

const field = (f: FormData, k: string) => {
  const v = f.get(k);
  return v == null ? "" : String(v).trim().replace(",", ".");
};
const orNull = (v: string) => (v === "" ? null : v);

export async function addAllocationAction(_prev: AllocationState, formData: FormData): Promise<AllocationState> {
  const user = await requireUser();
  const type = field(formData, "type");
  const raw = {
    type,
    date: field(formData, "date"),
    trays: field(formData, "trays"),
    note: field(formData, "note"),
    binNumber: field(formData, "binNumber"),
    offeredTrays: orNull(field(formData, "offeredTrays")),
    formula: String(formData.get("formula") ?? ""),
    amountEur: type === "tgtg_versement" ? field(formData, "amountEur") : orNull(field(formData, "amountEur")),
    code: field(formData, "code"),
    boxes: field(formData, "boxes"),
    breakfastBoxes: field(formData, "breakfastBoxes") || "0",
    dishName: String(formData.get("dishName") ?? ""),
    lot: field(formData, "lot"),
    bestBefore: orNull(field(formData, "bestBefore")),
    collected: formData.get("collected") === "oui",
  };
  try {
    const r = await addAllocation(db, user, raw, toProductionLocalDate(new Date()));
    revalidatePath("/repartition");
    revalidatePath("/");
    return { message: `${LABELS[r.type] ?? "Saisie notée"}.` };
  } catch (e) {
    if (e instanceof AllocationError || e instanceof ForbiddenError) return { error: e.message };
    throw e;
  }
}

export async function deleteAllocationAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const table = formData.get("table") === "allocation" ? "allocation" : "surplus";
  await deleteAllocation(db, user, { table, id: String(formData.get("id") ?? "") });
  revalidatePath("/repartition");
  revalidatePath("/");
}
