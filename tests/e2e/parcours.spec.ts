/**
 * Parcours de bout en bout (docs/PLAN_TESTS.md §6) : l'application de production pilotée dans Chrome, au format d'une
 * tablette Android, sur la base de test préparée par scripts/e2e-setup.ts.
 */
import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

type Account = { login: string; password: string };
const accounts = (): Record<"admin" | "equipeC" | "equipeA", Account> =>
  JSON.parse(readFileSync("node_modules/.cache/e2e-accounts.json", "utf8"));

async function login(page: Page, who: keyof ReturnType<typeof accounts>) {
  const account = accounts()[who];
  await page.goto("/connexion");
  // Logo de La Brigade de Véro : sur la page de connexion seulement.
  await expect(page.getByRole("img", { name: "La Brigade de Véro" })).toBeVisible();
  await page.getByLabel("Identifiant").fill(account.login);
  await page.getByLabel("Mot de passe").fill(account.password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("img", { name: "La Brigade de Véro" })).toHaveCount(0);
}

/** Répond aux questions de la saisie, de la zone jusqu'au récapitulatif (produit hors liste, pesée). */
async function fillLoss(page: Page, product: string, kg: string, from: "zone" | "product" = "zone") {
  if (from === "zone") {
    await page.getByRole("button", { name: /Cuisine \/ Production/ }).click();
    await page.getByRole("button", { name: /^Cuisine(?! \/)/ }).click();
  }
  await page.getByRole("button", { name: "Produit absent de la liste" }).click();
  await page.getByLabel("Nom du produit").fill(product);
  await page.getByRole("button", { name: "Matière première" }).click();
  await page.getByRole("button", { name: "Continuer" }).click();
  await page.getByRole("button", { name: /Pesée à la balance/ }).click();
  await page.getByRole("button", { name: /^Poids net/ }).click();
  await page.getByLabel("Quantité", { exact: true }).fill(kg);
  await page.getByRole("button", { name: "Continuer" }).click();
  await page.getByRole("button", { name: /Erreur de déboîtage \/ préparation/ }).click();
  await page.getByRole("button", { name: /^Ordures ménagères/ }).click();
  await expect(page.getByRole("heading", { name: "Vérifier et valider" })).toBeVisible();
}

const unique = (label: string) => `${label} ${Date.now().toString(36)}`;

test("une équipe déclare une perte, la retrouve dans l'historique et la corrige", async ({ page }) => {
  await login(page, "equipeC");
  const product = unique("Carottes");
  await page.getByRole("link", { name: /Déclarer une perte/ }).click();
  await fillLoss(page, product, "1,5");
  await page.getByRole("button", { name: "Valider la perte" }).click();
  await expect(page.getByText("Perte enregistrée")).toBeVisible();
  await expect(page.getByText(/1,5 kg/)).toBeVisible();

  await page.goto("/historique");
  await page.getByRole("link", { name: new RegExp(product) }).click();
  await page.getByRole("link", { name: "Corriger" }).click();
  await expect(page.getByRole("heading", { name: "Vérifier et valider" })).toBeVisible();
  await page.getByPlaceholder("ex. erreur de pesée").fill("Test de correction");
  await page.getByRole("button", { name: "Enregistrer la correction" }).click();
  await expect(page.getByText("Correction enregistrée")).toBeVisible();
});

test("une équipe déclare deux pertes d'un coup", async ({ page }) => {
  await login(page, "equipeC");
  await page.goto("/declarer/serie");
  await fillLoss(page, unique("Poireaux"), "2");
  await page.getByRole("button", { name: "Ajouter à la liste" }).click();
  await page.getByRole("button", { name: /Ajouter une perte \(même endroit\)/ }).click();
  await fillLoss(page, unique("Courgettes"), "0,8", "product");
  await page.getByRole("button", { name: "Ajouter à la liste" }).click();
  await page.getByRole("button", { name: "Valider les 2 pertes" }).click();
  await expect(page.getByText("2 pertes enregistrées")).toBeVisible();
});

test("une équipe ne voit pas les pertes d'une autre équipe ni l'administration", async ({ page }) => {
  await login(page, "equipeC");
  const product = unique("Céleri");
  await page.goto("/declarer");
  await fillLoss(page, product, "1");
  await page.getByRole("button", { name: "Valider la perte" }).click();
  await expect(page.getByText("Perte enregistrée")).toBeVisible();
  await page.context().clearCookies();

  await login(page, "equipeA");
  await page.goto("/historique?periode=toutes");
  await expect(page.getByRole("heading", { name: "Pertes déclarées" })).toBeVisible();
  await expect(page.getByText(product)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Administration" })).toHaveCount(0);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/$/);
  // Too Good To Go, vente flash et Linkee ne sont plus proposés aux équipes.
  await page.goto("/declarer");
  await page.getByRole("button", { name: /Cuisine \/ Production/ }).click();
  await page.getByRole("button", { name: /^Cuisine(?! \/)/ }).click();
  await page.getByRole("button", { name: "Produit absent de la liste" }).click();
  await page.getByLabel("Nom du produit").fill("Navets");
  await page.getByRole("button", { name: "Matière première" }).click();
  await page.getByRole("button", { name: "Continuer" }).click();
  await page.getByRole("button", { name: /Pesée à la balance/ }).click();
  await page.getByRole("button", { name: /^Poids net/ }).click();
  await page.getByLabel("Quantité", { exact: true }).fill("1");
  await page.getByRole("button", { name: "Continuer" }).click();
  await page.getByRole("button", { name: /Erreur de déboîtage \/ préparation/ }).click();
  await expect(page.getByRole("button", { name: /^Ordures ménagères/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Too Good To Go|Vente flash|Linkee/ })).toHaveCount(0);
});

test("sans réseau, la saisie s'ouvre, la perte est gardée puis envoyée au retour du réseau", async ({
  page,
  context,
}) => {
  await login(page, "equipeC");
  // Premier passage en ligne : le service worker s'installe et garde la page de saisie.
  await page.goto("/declarer");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await expect(page.getByRole("heading", { name: "Où a eu lieu la perte ?" })).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Où a eu lieu la perte ?" })).toBeVisible();
  const product = unique("Épinards");
  await fillLoss(page, product, "0,6");
  await page.getByRole("button", { name: "Valider la perte" }).click();
  await expect(page.getByText("Perte gardée sur cet appareil")).toBeVisible();
  await expect(page.getByText(/Hors ligne : les pertes validées sont gardées/)).toBeVisible();
  // Les autres pages ne sont pas disponibles sans réseau.
  await page.goto("/statistiques").catch(() => undefined);
  await expect(page.getByRole("heading", { name: "Hors ligne" })).toBeVisible();

  await context.setOffline(false);
  await page.goto("/declarer/en-attente");
  await expect(page.getByText("Aucune perte en attente.")).toBeVisible({ timeout: 30_000 });
  await page.goto("/historique");
  await expect(page.getByRole("link", { name: new RegExp(product) })).toBeVisible();
});

test("l'administration consulte les alertes et règle les seuils", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/alertes/analyse");
  await expect(page.getByRole("heading", { name: "Alertes d'analyse" })).toBeVisible();
  await page.goto("/admin/alertes");
  await expect(page.getByRole("heading", { name: "Alertes : mise en service et seuils" })).toBeVisible();
  // Hors service tant que l'application n'est pas lancée : rien n'est affiché (décision du 01/12/2026).
  await expect(page.getByText("Hors service : aucune alerte n'est calculée ni affichée.")).toBeVisible();
  await page.getByLabel("Date de mise en service").fill("2026-11-02");
  await page.getByRole("button", { name: "Mettre en service" }).click();
  await expect(page.getByText("Alertes en service à partir du 02/11/2026.")).toBeVisible();
  await page.getByRole("button", { name: "Mettre hors service" }).click();
  await expect(page.getByText(/Alertes hors service/)).toBeVisible();
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.getByText(/Seuils enregistrés/)).toBeVisible();
});

/** Réception, produit hors liste compté en kg, jusqu'à l'étape « N° de lot et DLC ». */
async function receptionLoss(page: Page, product: string, kg: string, from: "zone" | "product" = "zone") {
  if (from === "zone")
    await page
      .getByRole("button", { name: /Réception/ })
      .first()
      .click();
  await page.getByRole("button", { name: "Produit absent de la liste" }).click();
  await page.getByLabel("Nom du produit").fill(product);
  await page.getByRole("button", { name: "Matière première" }).click();
  await page.getByRole("button", { name: "Continuer" }).click();
  await page.getByRole("button", { name: /Pesée à la balance/ }).click();
  await page.getByLabel("Quantité", { exact: true }).fill(kg);
  await page.getByRole("button", { name: "Continuer" }).click();
  await expect(page.getByRole("heading", { name: "N° de lot et DLC" })).toBeVisible();
}

test("Réception, plusieurs pertes : poubelle et période reprises, lot non visible, deux lots sans calcul", async ({
  page,
}) => {
  await login(page, "admin");
  await page.goto("/declarer/serie");

  // 1re perte : ni lot ni DLC visibles, poubelle 4321, pertes du lundi au mercredi.
  await receptionLoss(page, unique("Crème"), "3");
  await page.getByRole("button", { name: "Ni n° de lot ni DLC visibles sur le produit" }).click();
  await page.getByRole("button", { name: /Cassé \/ ouvert pendant la manipulation/ }).click();
  await page.getByRole("button", { name: /^Les Alchimistes/ }).click();
  await expect(page.getByText("Lot non visible · DLC non visible")).toBeVisible();
  await page.getByLabel("N° de poubelle").fill("4321");
  await page.getByLabel("Date de la perte").fill("2026-11-25");
  await page.getByLabel("Pertes de plusieurs jours, jetées en une fois").check();
  await page.getByLabel(/Depuis le \(premier jour\)/).fill("2026-11-20");
  // Du vendredi 20 au mercredi 25/11 : sans le samedi ni le dimanche, 4 jours.
  await expect(page.getByText(/réparties à parts égales sur 4 jours/)).toBeVisible();
  await page.getByRole("button", { name: "Ajouter à la liste" }).click();

  // 2e perte, même endroit : deux lots, la quantité du second est calculée ; poubelle et période déjà là.
  await page.getByRole("button", { name: /Ajouter une perte \(même endroit\)/ }).click();
  await receptionLoss(page, unique("Beurre"), "10", "product");
  await page.getByRole("textbox", { name: "N° de lot", exact: true }).fill("L1");
  await page.getByRole("button", { name: "+ Ajouter un autre lot ou une autre DLC" }).click();
  await page.getByRole("textbox", { name: "N° de lot 2", exact: true }).fill("L2");
  // DLC écrite en mois et année sur le 1er lot, à l'anglaise sur le 2e (décision du 03/12/2026).
  await page.getByRole("group", { name: "Écriture de la DLC 1" }).getByRole("button", { name: "MM/AA (mois)" }).click();
  await page.getByRole("textbox", { name: "DLC 1", exact: true }).fill("0527");
  await expect(page.getByText(/Fin mai 2027/)).toBeVisible();
  await page.getByRole("textbox", { name: "DLC 2", exact: true }).fill("12/25/26");
  await page.getByRole("button", { name: /Lire en anglais : 25 décembre 2026/ }).click();
  await page.getByLabel("Quantité du lot 1").fill("4");
  await expect(page.getByText("= 6 kg, le reste")).toBeVisible();
  await page.getByRole("button", { name: "Continuer" }).click();
  await page.getByRole("button", { name: /Cassé \/ ouvert pendant la manipulation/ }).click();
  await page.getByRole("button", { name: /^Les Alchimistes/ }).click();
  await expect(page.getByText(/Lot L1 · DLC fin 05\/2027 : 4 kg ; Lot L2 · DLC 25\/12\/2026 : 6 kg/)).toBeVisible();
  await expect(page.getByLabel("N° de poubelle")).toHaveValue("4321");
  await expect(page.getByLabel("Pertes de plusieurs jours, jetées en une fois")).toBeChecked();
  await expect(page.getByLabel(/Depuis le \(premier jour\)/)).toHaveValue("2026-11-20");
  await page.getByRole("button", { name: "Ajouter à la liste" }).click();
  await page.getByRole("button", { name: "Valider les 2 pertes" }).click();
  await expect(page.getByText("2 pertes enregistrées")).toBeVisible();

  // Statistiques : jours de DLC restants des produits jetés.
  await page.goto("/statistiques/dlc");
  await expect(page.getByRole("heading", { name: /DLC restante des produits jetés/ })).toBeVisible();
});

test("Stockage, « 3. Retour non conforme » : un ou plusieurs détails à préciser", async ({ page }) => {
  await login(page, "admin");
  const product = unique("Lait");
  await page.getByRole("link", { name: /Déclarer une perte/ }).click();
  await page.getByRole("button", { name: "2. Stockage" }).click();
  await page.getByRole("button", { name: /Chambre BOF/ }).click();
  await page.getByRole("button", { name: "Produit absent de la liste" }).click();
  await page.getByLabel("Nom du produit").fill(product);
  await page.getByRole("button", { name: "Matière première" }).click();
  await page.getByRole("button", { name: "Continuer" }).click();
  await page.getByRole("button", { name: /Pesée à la balance/ }).click();
  await page.getByLabel("Quantité", { exact: true }).fill("2");
  await page.getByRole("button", { name: "Continuer" }).click();
  await page.getByRole("button", { name: "Ni n° de lot ni DLC visibles sur le produit" }).click();
  await page.getByRole("button", { name: /Retour non conforme|Mal retourné/ }).click();
  const next = page.getByRole("button", { name: "Continuer" });
  await expect(next).toBeDisabled();
  await page.getByRole("button", { name: "Retour dans la mauvaise chambre", exact: true }).click();
  await page.getByRole("button", { name: "Produit non identifiable", exact: true }).click();
  await next.click();
  await page.getByRole("button", { name: /^Les Alchimistes/ }).click();
  await expect(page.getByText("Retour dans la mauvaise chambre · Produit non identifiable")).toBeVisible();
  await page.getByLabel("N° de poubelle").fill("12");
  await page.getByRole("button", { name: "Valider la perte" }).click();
  await expect(page.getByText("Perte enregistrée")).toBeVisible();

  await page.goto("/historique");
  await page.getByRole("link", { name: new RegExp(product) }).click();
  await expect(page.getByText("Retour dans la mauvaise chambre · Produit non identifiable")).toBeVisible();
});

test("les répartitions s'affichent en anneau, avec le total au centre et la légende", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/statistiques/causes");
  const donut = page.locator("figure").filter({ has: page.getByRole("img", { name: /Classement des causes/ }) });
  await expect(donut.getByText("au total")).toBeVisible();
  const legend = donut.getByRole("list", { name: "Classement des causes" }).getByRole("listitem").first();
  await expect(legend).toContainText("%");
  // Toucher une ligne (tablette) : la part est mise en avant et son détail s'affiche.
  await expect(async () => {
    await legend.click();
    await expect(legend).toHaveClass(/bg-slate-100/, { timeout: 1000 });
  }).toPass();
  await expect(donut.getByRole("status")).toContainText("Erreur de déboîtage / préparation");
});

test("l'administration ajoute, commente puis supprime un article ; les filtres se cumulent", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/admin/produits");
  // Pas d'onglet vide (recettes, sous-recettes, produits finis ne sont pas des articles de la liste).
  await expect(page.getByRole("navigation", { name: "Type de produit" }).getByText(/^Recette/)).toHaveCount(0);
  // La liste « Choisir le produit » d'une saisie hors liste reste dans son cadre.
  const unlisted = page.getByLabel("Produit de la liste").first();
  if (await unlisted.count()) {
    const box = (await unlisted.boundingBox())!;
    const frame = (await unlisted
      .locator("xpath=ancestor::div[contains(@class,'border-amber-300')][1]")
      .boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width);
  }

  const name = unique("Article e2e");
  await page.getByRole("button", { name: "+ Ajouter un produit" }).click();
  await page.getByLabel("Nom").fill(name);
  await page.getByLabel("Type de produit").selectOption("matiere_premiere");
  await page.getByLabel("Commentaire (facultatif)").fill("Ajouté pour le test");
  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await expect(page.getByText(`Produit « ${name} » créé.`)).toBeVisible();

  await page.getByLabel("Rechercher un produit").fill(name);
  await expect(page.getByText("1 produit avec ces filtres")).toBeVisible();
  const item = page.getByRole("listitem").filter({ hasText: name });
  await expect(item.getByText("Ajouté pour le test")).toBeVisible();
  await page.getByLabel("Lieu de stockage").selectOption("aucun");
  await expect(page.getByText("1 produit avec ces filtres")).toBeVisible();

  page.once("dialog", (d) => d.accept());
  await item.getByRole("button", { name: "Supprimer" }).click();
  await expect(page.getByText(`Article « ${name} » supprimé.`)).toBeVisible();
  await expect(page.getByText("0 produit avec ces filtres")).toBeVisible();
});

test("salle des cartons : une perte de barquettes répartie entre deux causes et deux destinations", async ({
  page,
}) => {
  await login(page, "admin");
  const product = unique("Plat test");
  await page.getByRole("link", { name: /Déclarer une perte/ }).click();
  // Noms de la base de test : « 4. Produits semi-finis / Logistique », « Conditionnement des barquettes ».
  await page.getByRole("button", { name: /4\. Produits semi-finis \/ Logistique/ }).click();
  await page.getByRole("button", { name: /barquettes/i }).click();
  await page.getByRole("button", { name: "Produit absent de la liste" }).click();
  await page.getByLabel("Nom du produit").fill(product);
  await page.getByRole("button", { name: "Recette", exact: true }).click();
  await page.getByRole("button", { name: "Continuer" }).click();
  await page.getByRole("button", { name: /Pesée à la balance/ }).click();
  await page.getByLabel("Quantité", { exact: true }).fill("3");
  await page.getByRole("button", { name: "Continuer" }).click();

  // Seulement la poubelle des Alchimistes et l'attente de répartition ; les nouvelles causes numérotées.
  await expect(page.getByText("1. Tests", { exact: true })).toBeVisible();
  await expect(page.getByText("8. Autre", { exact: true })).toBeVisible();
  await expect(page.getByLabel(/Ordures ménagères/)).toHaveCount(0);
  await page.getByLabel("1. Tests – Les Alchimistes – compost (kg)").fill("1");
  await expect(page.getByText("Reste à répartir : 2 kg.")).toBeVisible();
  await page.getByLabel("3. Non-conformité POIDS – En attente de répartition (kg)").fill("1,5");
  await page.getByLabel("3. Non-conformité POIDS – Les Alchimistes – compost (kg)").fill("0,5");
  await expect(page.getByText(/Répartition complète : 3 kg, 2 causes/)).toBeVisible();
  await page.getByRole("button", { name: "Continuer" }).click();

  await expect(page.getByRole("heading", { name: "Vérifier et valider" })).toBeVisible();
  await expect(page.getByText("Enregistrées comme 2 pertes.")).toBeVisible();
  await page.getByRole("button", { name: "Valider les 2 pertes" }).click();
  await expect(page.getByText("2 pertes enregistrées (une par cause)")).toBeVisible();

  await page.goto("/historique");
  await expect(page.getByRole("link", { name: new RegExp(product) })).toHaveCount(2);
});

test("la répartition des barquettes en attente : saisie du personnel et d'une vente Too Good To Go", async ({
  page,
}) => {
  await login(page, "admin");
  await page.getByRole("link", { name: /Répartition des barquettes/ }).click();
  await expect(page.getByRole("heading", { name: "Répartition des barquettes" })).toBeVisible();
  await page.getByRole("button", { name: /^Personnel/ }).click();
  await page.getByLabel("Nombre de barquettes").fill("12");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Barquettes du personnel notées.")).toBeVisible();
  await page.getByRole("button", { name: /^Vente Too Good To Go/ }).click();
  await page.getByLabel("Barquettes vendues").fill("6");
  await page.getByLabel("Formule").fill("6P");
  await page.getByLabel("CA TTC (€)").fill("24,99");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Vente Too Good To Go notée.")).toBeVisible();
  // Rien de déclaré en barquettes dans la base de test : plus de barquettes notées que d'attente, signalé.
  await expect(page.getByText(/de plus notées? que/)).toBeVisible();
  await expect(page.getByText("24,99 €")).toBeVisible();
});
