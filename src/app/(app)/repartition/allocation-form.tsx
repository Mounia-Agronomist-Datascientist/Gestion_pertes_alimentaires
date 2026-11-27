"use client";

import { useActionState, useState } from "react";
import { Feedback } from "../admin/feedback";
import { type AllocationState, addAllocationAction } from "./actions";

const TYPES = [
  { key: "personnel", label: "Personnel", hint: "Barquettes données au personnel" },
  { key: "tgtg", label: "Vente Too Good To Go", hint: "Proposées, vendues, CA" },
  { key: "vente_flash", label: "Vente flash", hint: "Boxes vendues, CA" },
  { key: "linkee", label: "Collecte Linkee", hint: "Une ligne par plat" },
  { key: "jete", label: "Jetées", hint: "Poubelle des Alchimistes" },
  { key: "tgtg_versement", label: "Versement Too Good To Go", hint: "Montant reçu, HT" },
] as const;
type TypeKey = (typeof TYPES)[number]["key"];

function Field({
  label,
  name,
  ...props
}: { label: string; name: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="font-medium">{label}</span>
      <input name={name} className="field w-full min-w-0" {...props} />
    </label>
  );
}

export function AllocationForm({ today, lastBin }: { today: string; lastBin: string | null }) {
  const [state, action, pending] = useActionState<AllocationState, FormData>(addAllocationAction, {});
  const [type, setType] = useState<TypeKey | null>(null);

  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm">
      <h2 className="text-lg font-semibold">Noter une répartition</h2>
      <Feedback state={state} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {TYPES.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setType(t.key)}
            aria-pressed={type === t.key}
            className={`flex min-h-16 flex-col items-start justify-center rounded-xl border-2 p-3 text-left font-semibold ${type === t.key ? "border-brun-700 bg-brun-50" : "border-slate-200 bg-white"}`}
          >
            {t.label}
            <small className="font-normal text-slate-600">{t.hint}</small>
          </button>
        ))}
      </div>

      {type && (
        <form action={action} key={type} className="flex flex-col gap-3">
          <input type="hidden" name="type" value={type} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Date" name="date" type="date" required defaultValue={today} max={today} />
            {(type === "personnel" || type === "jete" || type === "linkee") && (
              <Field label="Nombre de barquettes" name="trays" inputMode="numeric" required />
            )}
            {type === "jete" && (
              <Field label="N° de poubelle (facultatif)" name="binNumber" defaultValue={lastBin ?? ""} />
            )}
            {type === "tgtg" && (
              <>
                <Field label="Barquettes proposées" name="offeredTrays" inputMode="numeric" />
                <Field label="Barquettes vendues" name="trays" inputMode="numeric" required />
                <Field label="Formule" name="formula" placeholder="ex. 6P, 2P + 1 PDJ" />
                <Field label="CA TTC (€)" name="amountEur" inputMode="decimal" />
              </>
            )}
            {type === "tgtg_versement" && (
              <Field label="Résultat réel reçu, HT (€)" name="amountEur" inputMode="decimal" required />
            )}
            {type === "vente_flash" && (
              <>
                <Field label="Code (facultatif)" name="code" placeholder="ex. VF201126" />
                <Field label="Formule" name="formula" required placeholder="ex. 12P / 12P + PDJ" />
                <Field label="Boxes vendues" name="boxes" inputMode="numeric" required />
                <Field label="Dont boxes avec petit-déjeuner" name="breakfastBoxes" inputMode="numeric" />
                <Field label="Chiffre d'affaires TTC (€)" name="amountEur" inputMode="decimal" />
              </>
            )}
            {type === "linkee" && (
              <>
                <Field label="Plat" name="dishName" required />
                <Field label="N° de lot" name="lot" placeholder="ex. L48-241126-L2-VI01" />
                <Field label="DLC" name="bestBefore" type="date" />
                <fieldset className="flex flex-col gap-1">
                  <legend className="font-medium">Collecté ?</legend>
                  <div className="flex gap-4 pt-2">
                    <label className="flex items-center gap-2">
                      <input type="radio" name="collected" value="oui" defaultChecked /> Oui
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="radio" name="collected" value="non" /> Pas encore
                    </label>
                  </div>
                </fieldset>
              </>
            )}
            {(type === "personnel" || type === "jete") && <Field label="Note (facultatif)" name="note" />}
          </div>
          {type === "vente_flash" && (
            <p className="text-sm text-slate-600">
              Barquettes comptées : boxes × le nombre de la formule (« 12P » = 12), plus 5 barquettes de petit-déjeuner
              par box avec PDJ.
            </p>
          )}
          {type === "linkee" && (
            <p className="text-sm text-slate-600">
              Le n° de lot donne le plat Melba de la semaine : poids et coût sont calculés comme pour les fichiers.
            </p>
          )}
          <button type="submit" disabled={pending} className="btn-primary">
            {pending ? "Enregistrement…" : "Enregistrer"}
          </button>
        </form>
      )}
    </section>
  );
}
