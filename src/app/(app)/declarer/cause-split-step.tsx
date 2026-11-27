"use client";

import { type CauseGrid, causeLinesOf, checkCauseSplit } from "@/domain/repartition-causes";

/**
 * Salle des cartons, poste « Barquettes jetées » (décision du 27/11/2026) : la quantité perdue se répartit entre les
 * causes, et chaque cause entre la poubelle des Alchimistes et « En attente de répartition ».
 */
export function CauseSplitStep({
  causes,
  destinations,
  grid,
  onChange,
  total,
  totalLabel,
  unit,
  comment,
  onCommentChange,
  singleCauseOnly,
  onContinue,
}: {
  causes: { id: string; name: string; description: string | null; isOther: boolean }[];
  destinations: { id: string; name: string }[];
  grid: CauseGrid;
  onChange: (grid: CauseGrid) => void;
  total: number;
  totalLabel: string;
  unit: string;
  comment: string;
  onCommentChange: (v: string) => void;
  /** Correction ou série : une seule cause par perte. */
  singleCauseOnly: string | null;
  onContinue: () => void;
}) {
  const set = (causeId: string, destinationId: string, text: string) =>
    onChange({ ...grid, [causeId]: { ...grid[causeId], [destinationId]: text } });
  // Une cause qui n'est plus proposée à ce poste (correction d'une ancienne perte) ne compte pas : à rechoisir.
  const shown = Object.fromEntries(Object.entries(grid).filter(([id]) => causes.some((c) => c.id === id)));
  const check = checkCauseSplit(total, shown);
  const lines = causeLinesOf(
    grid,
    causes.map((c) => c.id),
  );
  const otherUsed = lines.some((l) => causes.find((c) => c.id === l.causeId)?.isOther);
  const tooManyCauses = !!singleCauseOnly && lines.length > 1;
  const fmt = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 3 });
  const blocked = check.status !== "ok" || (otherUsed && !comment.trim()) || tooManyCauses;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-slate-700">
        Répartissez les <strong>{totalLabel}</strong> entre les causes, et pour chaque cause entre la poubelle et
        l&apos;attente de répartition. Une seule cause ? Remplissez seulement sa ligne.
      </p>
      {causes.map((c) => {
        const used = lines.some((l) => l.causeId === c.id);
        return (
          <fieldset
            key={c.id}
            className={`flex flex-col gap-2 rounded-2xl border-2 p-3 ${used ? "border-brun-700 bg-brun-50" : "border-transparent bg-white"}`}
          >
            <legend className="sr-only">{c.isOther ? "8. Autre" : c.name}</legend>
            <p className="font-semibold">
              {c.isOther ? "8. Autre" : c.name}
              {(c.isOther ? "À expliquer en commentaire" : c.description) && (
                <small className="block font-normal text-slate-600">
                  {c.isOther ? "À expliquer en commentaire" : c.description}
                </small>
              )}
            </p>
            <div className="grid grid-cols-2 gap-2">
              {destinations.map((d) => (
                <label key={d.id} className="flex min-w-0 flex-col gap-1 text-sm">
                  <span className="text-slate-700">{d.name}</span>
                  <input
                    className="field w-full min-w-0 text-right text-base"
                    inputMode="decimal"
                    aria-label={`${c.isOther ? "8. Autre" : c.name} – ${d.name} (${unit})`}
                    placeholder="0"
                    value={grid[c.id]?.[d.id] ?? ""}
                    onChange={(e) => set(c.id, d.id, e.target.value)}
                  />
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}

      {otherUsed && (
        <label className="flex flex-col gap-1 rounded-xl bg-white p-3">
          <span className="font-medium">Expliquez « 8. Autre » (commentaire obligatoire)</span>
          <textarea
            className="field min-h-20 py-2"
            value={comment}
            onChange={(e) => onCommentChange(e.target.value)}
            maxLength={1000}
            placeholder="Ce qui s'est passé"
          />
        </label>
      )}

      <p
        role="status"
        className={`sticky bottom-2 rounded-xl p-3 font-medium shadow-sm ${check.status === "ok" && !tooManyCauses ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-900"}`}
      >
        {tooManyCauses
          ? singleCauseOnly
          : check.status === "ok"
            ? `Répartition complète : ${totalLabel}${lines.length > 1 ? `, ${lines.length} causes (une perte par cause)` : ""}.`
            : check.status === "vide"
              ? `À répartir : ${totalLabel}.`
              : check.status === "reste"
                ? `Reste à répartir : ${fmt(check.remaining)} ${unit}.`
                : check.status === "trop"
                  ? `Trop réparti : ${fmt(check.excess)} ${unit} de plus que la perte.`
                  : check.message}
      </p>
      <button type="button" className="btn-primary" disabled={blocked} onClick={onContinue}>
        Continuer
      </button>
    </div>
  );
}
