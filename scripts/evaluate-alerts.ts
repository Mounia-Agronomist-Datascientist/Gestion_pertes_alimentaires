// Évalue les alertes : « rien de noté » (chaque jour) et alertes d'analyse des semaines terminées (pertes
// inhabituelles). À planifier chaque jour en production (ex. 22h, après l'équipe H).
// Usage : npm run alertes:evaluer
import "dotenv/config";

const { db, sqlClient } = await import("../src/db/client");
const { evaluateMissingDeclarations } = await import("../src/modules/alertes/service");
const { evaluateLossAlerts } = await import("../src/modules/alertes/analyse");
const { loadAlertsStartDate } = await import("../src/modules/alertes/reglages");
// Date de mise en service réglée dans Administration → Alertes (vide : aucune alerte).
const startDate = await loadAlertsStartDate(db);
if (!startDate) console.warn("Alertes hors service (aucune date de mise en service) : aucune alerte n'est évaluée.");
const result = await evaluateMissingDeclarations(db, { startDate });
console.log(`Alertes « rien de noté » créées : ${result.created} ; régularisées : ${result.regularized}.`);
const analysis = await evaluateLossAlerts(db, { startDate });
console.log(
  `Alertes d'analyse (${analysis.weeks} semaine(s) revue(s)) : ${analysis.created} créée(s), ${analysis.updated} mise(s) à jour, ${analysis.removed} retirée(s).`,
);
await sqlClient.end();
