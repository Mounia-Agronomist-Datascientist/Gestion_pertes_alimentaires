import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { periodLabel } from "@/domain/periodes";
import { requireUser } from "@/modules/auth/next-session";
import { dlcGap } from "@/modules/statistiques/dlc";
import { adjacentOf, canReadStats } from "@/modules/statistiques/facts";
import {
  BarTable,
  Card,
  euro,
  FilterForm,
  num,
  type Params,
  PeriodNav,
  pct,
  scopeNote,
  Stat,
  StatsTabs,
  statsContext,
} from "../shared";

export const metadata = { title: "DLC restante — Statistiques — Pertes" };

const plural = (n: number) => `${n} perte${n > 1 ? "s" : ""}`;
const days = (n: number) => `${num.format(Math.abs(n))} jour${Math.abs(n) >= 2 ? "s" : ""}`;

/**
 * DLC restante des produits jetés (décision du 03/12/2026, R51) : combien de jours de DLC il restait aux produits
 * jetés en Réception et en Stockage, pour repérer ceux qui auraient pu être cuisinés.
 */
export default async function DlcPage({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await requireUser();
  if (!canReadStats(user)) redirect("/");
  const params = await searchParams;
  const ctx = await statsContext(user, params);
  const [{ withCosts, report: r }, previous, next] = await Promise.all([
    dlcGap(db, user, ctx.period, ctx.filters),
    adjacentOf(db, ctx.period, -1),
    adjacentOf(db, ctx.period, 1),
  ]);
  const path = "/statistiques/dlc";
  const note = scopeNote(user, ctx.compareTeams);
  const share = (kg: number) => (r.knownKg > 0 ? pct.format(kg / r.knownKg) : "—");

  return (
    <div className="flex flex-col gap-4">
      <Link href="/" className="self-start rounded-xl px-2 py-2 font-medium text-slate-700">
        ← Accueil
      </Link>
      <h1 className="text-2xl font-bold">DLC restante des produits jetés — {periodLabel(ctx.period)}</h1>
      {note && <p className="text-sm text-slate-600">{note}</p>}
      <StatsTabs user={user} ctx={ctx} active="dlc" />
      <PeriodNav path={path} ctx={ctx} previous={previous} next={next} />
      <FilterForm path={path} ctx={ctx} />

      {r.knownKg === 0 ? (
        <Card title="Aucune DLC notée">
          <p className="text-slate-600">
            Aucune perte de la Réception ou du Stockage avec une DLC notée sur cette période
            {r.totalKg > 0 ? ` (${num.format(r.totalKg)} kg de pertes, sans DLC)` : ""}. La DLC se note à l&apos;étape «
            N° de lot et DLC » de la saisie.
          </p>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label="Encore dans leur DLC le jour où ils sont jetés"
              value={share(r.validKg)}
              change={`${num.format(r.validKg)} kg${r.validEur != null ? ` · ${euro.format(r.validEur)}` : ""}`}
            />
            <Stat
              label="Au moins 1 jour de DLC restant"
              value={share(r.oneDayKg)}
              change={`${num.format(r.oneDayKg)} kg`}
            />
            <Stat
              label="Écart moyen entre la DLC et le jour jeté"
              value={r.meanDays == null ? "—" : r.meanDays >= 0 ? `+${days(r.meanDays)}` : `−${days(r.meanDays)}`}
              change={r.meanDays != null && r.meanDays < 0 ? "DLC dépassée en moyenne" : "Moyenne pondérée par les kg"}
            />
            <Stat
              label="Pertes avec une DLC notée"
              value={r.totalKg > 0 ? pct.format(r.knownKg / r.totalKg) : "—"}
              change={`${num.format(r.knownKg)} kg sur ${num.format(r.totalKg)} kg`}
            />
          </div>

          <Card title="Jours de DLC restants le jour où le produit est jeté">
            <BarTable
              caption="Kg jetés selon les jours de DLC restants"
              rows={r.buckets.map((b) => ({
                key: b.key,
                label: b.label,
                value: b.kg,
                text: `${num.format(b.kg)} kg`,
                detail:
                  b.losses > 0
                    ? [plural(b.losses), withCosts && b.eur != null ? euro.format(b.eur) : null]
                        .filter(Boolean)
                        .join(" · ")
                    : undefined,
              }))}
            />
            <p className="text-xs text-slate-500">
              Parts calculées sur les kg dont la DLC est notée. Une perte à plusieurs lots est répartie selon la
              quantité de chaque lot ; une perte de plusieurs jours compte au jour où elle est jetée (la date de la
              perte). Une DLC notée en mois et année compte jusqu&apos;au dernier jour du mois.
            </p>
          </Card>

          <Card title="Produits jetés encore dans leur DLC : à cuisiner plutôt qu'à jeter ?">
            {r.validProducts.length === 0 ? (
              <p className="text-slate-600">Aucun : tous les produits jetés avaient dépassé leur DLC.</p>
            ) : (
              <BarTable
                caption="Produits jetés encore dans leur DLC"
                rows={r.validProducts.map((p) => ({
                  key: p.name,
                  label: p.name,
                  value: p.kg,
                  text: `${num.format(p.kg)} kg`,
                  detail: [
                    plural(p.losses),
                    `encore ${days(p.meanDays)} de DLC en moyenne`,
                    withCosts && p.eur != null ? euro.format(p.eur) : null,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                }))}
              />
            )}
            <p className="text-xs text-slate-500">
              Une sous-recette cuisinée se garde 3 jours à partir de sa fabrication, au frais et couverte : un produit
              encore dans sa DLC le jour où il est jeté aurait pu être cuisiné. À vérifier au cas par cas (produit
              entamé, chaîne du froid, DDM plutôt que DLC).
            </p>
          </Card>
        </>
      )}
    </div>
  );
}
