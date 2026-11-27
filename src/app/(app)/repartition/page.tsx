import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { OUTFLOW_LABELS } from "@/domain/repartition-surplus";
import { toProductionLocalDate } from "@/domain/semaine-production";
import { requireUser } from "@/modules/auth/next-session";
import {
  allocationJournal,
  canAllocate,
  lastBinNumber,
  recentWaitingLosses,
  trayStockStatus,
} from "@/modules/repartition";
import { deleteAllocationAction } from "./actions";
import { AllocationForm } from "./allocation-form";
import { DeleteAllocation } from "./delete-allocation";

export const metadata = { title: "Répartition des barquettes — Pertes" };

const dayFormat = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short" });
const fmtDay = (d: string) => dayFormat.format(new Date(`${d}T12:00:00Z`));
const num = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
const euro = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

export default async function RepartitionPage() {
  const user = await requireUser();
  if (!canAllocate(user)) redirect("/");
  const today = toProductionLocalDate(new Date());
  const [status, losses, journal, lastBin] = await Promise.all([
    trayStockStatus(db, user, today),
    recentWaitingLosses(db, user, today),
    allocationJournal(db, user, today),
    lastBinNumber(db),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <Link href="/" className="self-start rounded-xl px-2 py-2 font-medium text-slate-700">
        ← Accueil
      </Link>
      <h1 className="text-2xl font-bold">Répartition des barquettes</h1>
      <p className="text-sm text-slate-600">
        Barquettes mises « en attente de répartition » en salle des cartons : notez ce qu&apos;elles deviennent
        (personnel, ventes, Linkee, poubelle). Cette page remplace les tableaux Too Good To Go, ventes flash et Linkee.
        Un jour de production sans rien de noté pour le personnel, 300 barquettes au plus lui sont comptées
        d&apos;office.
      </p>

      <section
        className={`rounded-2xl p-4 shadow-sm ${status.stock > 0 ? "border-2 border-amber-300 bg-amber-50" : status.stock < 0 ? "border-2 border-red-300 bg-red-50" : "bg-white"}`}
        aria-label="Barquettes en attente"
      >
        <p className="text-sm text-slate-600">Barquettes en attente de répartition</p>
        <p className="text-4xl font-bold tabular-nums">{num(Math.max(0, status.stock))}</p>
        {status.stock < 0 && (
          <p className="font-medium text-red-800">
            {num(-status.stock)} barquette{status.stock < -1 ? "s" : ""} de plus notée{status.stock < -1 ? "s" : ""} que
            les barquettes déclarées en attente : vérifiez les saisies.
          </p>
        )}
        <p className="text-sm text-slate-600">
          {num(status.totalIn)} déclarées en attente · {num(status.totalOut)} réparties
        </p>
        {status.notCountedLines > 0 && (
          <p className="text-sm text-slate-600">
            Plus {num(status.notCountedKg)} kg en attente pesés ou estimés (non comptés en barquettes).
          </p>
        )}
      </section>

      <AllocationForm today={today} lastBin={lastBin} />

      <section className="flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="text-lg font-semibold">Pertes mises en attente (14 derniers jours)</h2>
        {losses.length === 0 ? (
          <p className="text-slate-600">Aucune.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {losses.map((l) => (
              <li key={l.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  <span className="text-slate-500">{fmtDay(l.date)}</span> · {l.productName}
                  <small className="block text-slate-500">{l.causeName}</small>
                </span>
                <span className="font-semibold tabular-nums">
                  {num(l.quantity)} {l.unitCode === "barquette" ? "barq." : l.unitCode}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="text-lg font-semibold">Répartitions notées (31 derniers jours)</h2>
        {journal.length === 0 ? (
          <p className="text-slate-600">Rien de noté.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {journal.map((j, i) => (
              <li key={j.id ?? `auto-${i}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className="text-slate-500">{fmtDay(j.date)}</span> ·{" "}
                  <strong>{j.kind === "versement" ? "Versement Too Good To Go" : OUTFLOW_LABELS[j.kind]}</strong>
                  {j.label && <small className="block text-slate-500">{j.label}</small>}
                </span>
                <span className="flex items-center gap-3">
                  <span className="tabular-nums">
                    {j.kind !== "versement" && `${num(j.trays)} barq.`}
                    {j.amountEur != null && ` ${euro(j.amountEur)}`}
                  </span>
                  {j.id && j.table && <DeleteAllocation id={j.id} table={j.table} action={deleteAllocationAction} />}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
