"use client";

import { useActionState } from "react";
import { Feedback } from "../feedback";
import { type SettingsActionState, setAlertsStartAction } from "./actions";

/** Mise en service des alertes : tant qu'aucune date n'est fixée, rien n'est calculé ni affiché. */
export function StartForm({ start, today }: { start: string | null; today: string }) {
  const [state, action, pending] = useActionState<SettingsActionState, FormData>(setAlertsStartAction, {});
  return (
    <form action={action} className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm">
      <h2 className="text-lg font-semibold">Mise en service</h2>
      <p
        className={`rounded-xl p-3 font-medium ${start ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-950"}`}
      >
        {start
          ? `En service depuis le ${start.split("-").reverse().join("/")}.`
          : "Hors service : aucune alerte n'est calculée ni affichée."}
      </p>
      <p className="text-sm text-slate-600">
        Alertes « saisie incomplète » (150 kg estimés par plage sans déclaration) et alertes d&apos;analyse. Rien
        n&apos;est contrôlé ni affiché avant cette date : à fixer au lancement officiel de l&apos;application, une fois
        les équipes formées.
      </p>
      <label className="flex flex-col gap-1">
        <span className="font-medium">Date de mise en service</span>
        <input name="start" type="date" defaultValue={start ?? today} className="field w-48" />
      </label>
      <Feedback state={state} />
      <div className="flex flex-wrap gap-3">
        <button type="submit" name="intent" value="on" disabled={pending} className="btn-primary">
          {start ? "Changer la date" : "Mettre en service"}
        </button>
        {start && (
          <button type="submit" name="intent" value="off" disabled={pending} className="btn-secondary">
            Mettre hors service
          </button>
        )}
      </div>
    </form>
  );
}
