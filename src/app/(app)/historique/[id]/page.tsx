import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db/client";
import { lotLabel } from "@/domain/lots";
import { productLabel } from "@/domain/produits";
import { formatProductionWeek } from "@/domain/semaine-production";
import { requireUser } from "@/modules/auth/next-session";
import { PRODUCT_CATEGORY_LABELS } from "@/modules/declarations/input";
import { getDeclarationDetail } from "@/modules/declarations/queries";
import { fmtDateTime, fmtDay, fmtNumber, fmtQuantity, STATUS_LABELS, STATUS_STYLES, UNIT_LABELS } from "../format";
import { CancelForm } from "./cancel-form";
import { RecoveredForm } from "./recovered-form";

const euroFormat = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const fmtEuro = (n: number) => euroFormat.format(n);

export const metadata = { title: "Détail d'une perte — Pertes" };

/** Champs comparés d'une version à l'autre pour indiquer ce qui a changé. */
const TRACKED_FIELDS: Record<string, string> = {
  occurredOn: "date",
  subzoneId: "lieu",
  teamId: "équipe",
  productName: "produit",
  netQuantity: "quantité",
  netUnitCode: "unité",
  tareTotalKg: "tare",
  causeName: "cause",
  causeDetails: "détail de la cause",
  lots: "lots et DLC",
  comment: "commentaire",
};

type Snapshot = { declaration: Record<string, unknown>; destinations?: { destinationId: string; quantity: number }[] };

function changedFields(current: Snapshot, previous: Snapshot | undefined): string[] {
  if (!previous) return [];
  const labels = Object.entries(TRACKED_FIELDS)
    .filter(([key]) => JSON.stringify(current.declaration[key]) !== JSON.stringify(previous.declaration[key]))
    .map(([, label]) => label);
  const dest = (s: Snapshot) => JSON.stringify((s.destinations ?? []).map((d) => [d.destinationId, d.quantity]).sort());
  if (dest(current) !== dest(previous)) labels.push("destinations");
  return [...new Set(labels)];
}

export default async function DeclarationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ annulee?: string; recette?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const { annulee, recette } = await searchParams;
  const detail = await getDeclarationDetail(db, user, id).catch(() => null);
  if (!detail) notFound();
  const d = detail.declaration;

  return (
    <div className="flex flex-col gap-4">
      <Link href="/historique" className="self-start rounded-xl px-2 py-2 font-medium text-slate-700">
        ← Historique
      </Link>
      {recette && (
        <p role="status" className="rounded-xl bg-emerald-50 p-3 text-emerald-800">
          Recette encaissée enregistrée : le coût net est recalculé, l&apos;ancienne version reste dans
          l&apos;historique.
        </p>
      )}
      {annulee && (
        <p role="status" className="rounded-xl bg-emerald-50 p-3 text-emerald-800">
          Déclaration annulée. Elle reste visible ici avec son historique.
        </p>
      )}

      <div className="flex items-start justify-between gap-3">
        <h1 className="text-2xl font-bold">{productLabel(d.productName, d.productCode)}</h1>
        <span className={`rounded-full px-3 py-1 text-sm font-medium ${STATUS_STYLES[d.status]}`}>
          {STATUS_LABELS[d.status]}
        </span>
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-2xl bg-white p-4">
        <dt className="text-slate-500">Quantité</dt>
        <dd className="font-semibold">
          {fmtQuantity(d.netQuantity, d.netUnitCode, d.netKg)}
          {d.packagingLabel && <span className="block text-sm font-normal text-slate-600">{d.packagingLabel}</span>}
          {d.kgStatus === "non_converti" && (
            <span className="block text-sm font-normal text-amber-700">Non convertie en kg</span>
          )}
        </dd>
        {d.tareTotalKg != null && (
          <>
            <dt className="text-slate-500">Pesée</dt>
            <dd>
              Brut {fmtNumber(d.quantity)} kg − tare {fmtNumber(d.tareTotalKg)} kg
              <ul className="text-sm text-slate-600">
                {detail.containers.map((c) => (
                  <li key={c.containerTypeId}>
                    {c.kind === "gastro" ? `${c.count} × ${c.name}` : c.name} : {fmtNumber(c.tareKg)} kg
                  </li>
                ))}
              </ul>
            </dd>
          </>
        )}
        <dt className="text-slate-500">Produit</dt>
        <dd>
          {productLabel(d.productName, d.productCode)}{" "}
          <span className="text-sm text-slate-500">({PRODUCT_CATEGORY_LABELS[d.productCategory]})</span>
          {d.productUnlisted && (
            <span className="block text-sm text-amber-700">Hors liste : à rattacher au référentiel</span>
          )}
        </dd>
        {d.costImportId && (
          <>
            <dt className="text-slate-500">Coût brut</dt>
            <dd>
              {d.grossCostEur != null
                ? `≈ ${fmtEuro(d.grossCostEur)}`
                : d.materialCostEur != null
                  ? `≈ ${fmtEuro(d.materialCostEur)}`
                  : "non calculable"}
              <span className="block text-sm text-slate-500">
                Matières : {d.materialCostEur != null ? fmtEuro(d.materialCostEur) : "—"}
                {d.costPerUnitEur != null && ` (${fmtEuro(d.costPerUnitEur)} l'unité)`}
                {d.costPerKgEur != null && ` (${fmtEuro(d.costPerKgEur)} le kg)`}
              </span>
              <span className="block text-sm text-slate-500">
                Emballages : {d.packagingCostEur != null ? fmtEuro(d.packagingCostEur) : "—"}
              </span>
              {(d.costDetails as { packagingComplete?: boolean | null } | null)?.packagingComplete === false && (
                <span className="block text-sm text-amber-700">
                  Un emballage n&apos;avait pas de coût à la date de la perte : montant des emballages incomplet.
                </span>
              )}
              <span className="block text-sm text-slate-500">Main-d&apos;œuvre : non imputée (méthode à définir)</span>
              {d.recoveredEur != null && (
                <span className="block font-medium">
                  Recettes encaissées : − {fmtEuro(d.recoveredEur)} · coût net{" "}
                  {d.netCostEur != null ? `≈ ${fmtEuro(d.netCostEur)}` : "—"}
                </span>
              )}
              <span className="block text-sm text-slate-500">
                Coûts du tome Melba de la semaine
                {d.costComputedAt && `, calculés le ${fmtDateTime(d.costComputedAt)}`}
              </span>
            </dd>
          </>
        )}
        <dt className="text-slate-500">Cause</dt>
        <dd>
          {d.causeName}
          {d.causeDetails?.length ? (
            <span className="block text-sm text-slate-500">{d.causeDetails.join(" · ")}</span>
          ) : null}
        </dd>
        <dt className="text-slate-500">Destination</dt>
        <dd>
          <ul>
            {detail.destinations.map((x) => (
              <li key={x.destinationId}>
                {x.name} : {fmtNumber(x.quantity)} {UNIT_LABELS[d.netUnitCode] ?? d.netUnitCode}
                {x.binNumber && <span className="text-sm text-slate-500"> · poubelle n° {x.binNumber}</span>}
                {x.financialRecovery && (
                  <span className="text-sm text-slate-500">
                    {" "}
                    · {x.recoveredAmount != null ? `${fmtEuro(x.recoveredAmount)} encaissés` : "recette à saisir"}
                  </span>
                )}
              </li>
            ))}
          </ul>
          {d.destinationGapJustification && (
            <span className="block text-sm text-amber-700">Écart justifié : {d.destinationGapJustification}</span>
          )}
        </dd>
        {(d.lots?.length || detail.photos.length > 0) && (
          <>
            <dt className="text-slate-500">Lots et DLC</dt>
            <dd className="flex flex-col gap-2">
              {d.lots?.length ? (
                <ul>
                  {d.lots.map((l, i) => (
                    <li key={i}>
                      {lotLabel(l)} : {fmtNumber(l.quantity)} {UNIT_LABELS[d.netUnitCode] ?? d.netUnitCode}
                    </li>
                  ))}
                </ul>
              ) : null}
              {detail.photos.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {detail.photos.map((p, i) => (
                    <a
                      key={p.id}
                      href={`/historique/${d.id}/photo/${p.id}`}
                      target="_blank"
                      rel="noopener"
                      className="block"
                      aria-label={`Photo ${i + 1} du lot et de la DLC`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- photo privée servie par l'application */}
                      <img
                        src={`/historique/${d.id}/photo/${p.id}`}
                        alt={`Photo ${i + 1} du lot et de la DLC`}
                        className="size-24 rounded-lg border border-slate-200 object-cover"
                      />
                    </a>
                  ))}
                </div>
              )}
              {detail.photos.length > 0 && (
                <span className="text-sm text-slate-500">Photos gardées 3 mois, puis effacées.</span>
              )}
            </dd>
          </>
        )}
        <dt className="text-slate-500">Lieu</dt>
        <dd>
          {detail.zoneName} › {detail.subzoneName}
        </dd>
        <dt className="text-slate-500">Responsable</dt>
        <dd>
          {detail.teamLetter
            ? `Équipe ${detail.teamLetter} – ${detail.teamColorName}`
            : `Responsable de zone (${detail.zoneName})`}
        </dd>
        <dt className="text-slate-500">Date</dt>
        <dd>
          {fmtDay(d.occurredOn)}
          {d.occurredTime && ` à ${d.occurredTime.slice(0, 5)}`} — {formatProductionWeek(detail.productionWeek)}
          {d.periodStart && (
            <span className="block text-sm text-slate-600">
              Pertes de plusieurs jours : du {fmtDay(d.periodStart)} au {fmtDay(d.occurredOn)}, réparties à parts égales
              dans les statistiques
            </span>
          )}
          {d.isLate && <span className="block text-sm text-amber-700">Déclaration tardive</span>}
        </dd>
        <dt className="text-slate-500">Saisie</dt>
        <dd>
          {fmtDateTime(d.declaredAt)} par {detail.authorName}
          <span className={`block text-sm ${detail.delayDays > 0 ? "text-amber-700" : "text-slate-500"}`}>
            {detail.delayDays === 0
              ? "Saisie le jour même"
              : `Saisie ${detail.delayDays} jour${detail.delayDays > 1 ? "s" : ""} après la perte`}
          </span>
        </dd>
        {d.comment && (
          <>
            <dt className="text-slate-500">Commentaire</dt>
            <dd>{d.comment}</dd>
          </>
        )}
      </dl>

      {detail.canModify && (
        <div className="flex flex-col gap-3">
          <Link href={`/historique/${d.id}/corriger`} className="btn-primary flex items-center justify-center">
            Corriger
          </Link>
          {detail.destinations.some((x) => x.financialRecovery) && (
            <RecoveredForm
              id={d.id}
              revision={d.revision}
              lines={detail.destinations
                .filter((x) => x.financialRecovery)
                .map((x) => ({ destinationId: x.destinationId, name: x.name, recoveredAmount: x.recoveredAmount }))}
            />
          )}
          <CancelForm id={d.id} revision={d.revision} />
        </div>
      )}
      {!detail.canModify && d.status !== "annulee" && (
        <p className="text-sm text-slate-500">La période de correction est terminée : demandez à un responsable.</p>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Historique des versions</h2>
        <ol className="flex flex-col gap-2">
          {detail.revisions.map((r, i) => {
            const data = r.data as Snapshot;
            const changes = changedFields(data, detail.revisions[i + 1]?.data as Snapshot | undefined);
            return (
              <li key={r.revision} className="rounded-2xl bg-white p-3 text-sm">
                <p className="font-medium">
                  Version {r.revision} — {STATUS_LABELS[r.status]} le {fmtDateTime(r.changedAt)} par {r.changedByName}
                </p>
                {r.reason && <p>Motif : {r.reason}</p>}
                {changes.length > 0 && <p className="text-slate-600">Modifié : {changes.join(", ")}</p>}
                <p className="text-slate-500">
                  {productLabel(String(data.declaration.productName), data.declaration.productCode as string | null)} ·{" "}
                  {fmtQuantity(
                    Number(data.declaration.netQuantity),
                    String(data.declaration.netUnitCode),
                    data.declaration.netKg == null ? null : Number(data.declaration.netKg),
                  )}{" "}
                  · {String(data.declaration.causeName)}
                </p>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
