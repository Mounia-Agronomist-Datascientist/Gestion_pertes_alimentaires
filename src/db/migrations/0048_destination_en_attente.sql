-- Salle des cartons, poste « Barquettes jetées » (décisions du 27/11/2026) :
-- - destination « En attente de répartition » (type « attente ») : barquettes mises de côté, qu'un collègue répartit
--   ensuite entre le personnel, la vente flash, Linkee, Too Good To Go ou la poubelle ;
-- - 7 causes numérotées propres à ce poste (« 8. Autre » est la cause « Autres causes », proposée partout) ;
-- - les 15 anciennes causes de la salle des cartons ne sont plus proposées au poste des barquettes (elles restent au
--   poste des encas, à retravailler) ; les pertes déjà enregistrées gardent leur cause.
--
-- Le type « destination_kind » est recréé (et non complété par ADD VALUE) : toutes les migrations s'appliquent dans
-- une seule transaction, et une valeur ajoutée par ADD VALUE ne peut pas servir avant la fin de la transaction.
ALTER TABLE "destinations" DROP CONSTRAINT "destinations_recovery_only_for_sales";--> statement-breakpoint
ALTER TABLE "destinations" ALTER COLUMN "kind" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "public"."destination_kind";--> statement-breakpoint
CREATE TYPE "public"."destination_kind" AS ENUM('destruction', 'compost', 'don', 'personnel', 'vente', 'reutilisation', 'retour_fournisseur', 'autre', 'attente');--> statement-breakpoint
ALTER TABLE "destinations" ALTER COLUMN "kind" SET DATA TYPE "public"."destination_kind" USING "kind"::"public"."destination_kind";--> statement-breakpoint
ALTER TABLE "destinations" ADD CONSTRAINT "destinations_recovery_only_for_sales" CHECK (not "destinations"."financial_recovery" or "destinations"."kind" = 'vente');--> statement-breakpoint
INSERT INTO "destinations" ("code", "name", "kind", "financial_recovery", "declarable", "display_order")
VALUES ('EN_ATTENTE', 'En attente de répartition', 'attente', false, true, 1)
ON CONFLICT ("code") DO NOTHING;--> statement-breakpoint
DO $$
DECLARE
  z uuid := (SELECT id FROM zones WHERE code = 'CONDITIONNEMENT');
  sz uuid := (SELECT id FROM subzones WHERE code = 'CON_BARQUETTES');
  c record;
  new_id uuid;
BEGIN
  IF z IS NULL OR sz IS NULL THEN
    RETURN;
  END IF;

  -- Anciennes causes de la salle des cartons : retirées du poste des barquettes seulement. Sans restriction, une cause
  -- est proposée dans toutes les sous-zones de ses zones : on la restreint à toutes ces sous-zones sauf les barquettes.
  FOR c IN
    SELECT ca.id FROM causes ca JOIN cause_zones cz ON cz.cause_id = ca.id
    WHERE cz.zone_id = z AND NOT ca.is_other
  LOOP
    IF EXISTS (SELECT 1 FROM cause_subzones WHERE cause_id = c.id) THEN
      DELETE FROM cause_subzones WHERE cause_id = c.id AND subzone_id = sz;
    ELSE
      INSERT INTO cause_subzones (cause_id, subzone_id)
      SELECT c.id, s.id FROM subzones s JOIN cause_zones cz ON cz.zone_id = s.zone_id
      WHERE cz.cause_id = c.id AND s.id <> sz
      ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;

  -- Nouvelles causes, propres au poste des barquettes (classement proposé, à valider dans Administration → Causes).
  FOR c IN
    SELECT * FROM (VALUES
      (1, 'CON_TESTS', '1. Tests', 'Test d''oxygène, de scellage ou de température', 'inherente', 'inevitable'),
      (2, 'CON_NC_SCELLAGE', '2. Non-conformité SCELLAGE', 'Barquette mal scellée, aliment dans le scellage', 'equipement_process', 'evitable'),
      (3, 'CON_NC_POIDS', '3. Non-conformité POIDS', 'Poids inférieur ou supérieur au poids théorique', 'organisation', 'evitable'),
      (4, 'CON_NC_CUISSON', '4. Non-conformité CUISSON', 'Trop ou pas assez cuit', 'equipement_process', 'evitable'),
      (5, 'CON_NC_INGREDIENT', '5. Non-conformité INGRÉDIENT', 'Changement de référence, allergène, etc.', 'organisation', 'evitable'),
      (6, 'CON_INTEGRITE', '6. Intégrité de la barquette', 'Barquette écrasée, cornée, abîmée…', 'organisation', 'evitable'),
      (7, 'CON_SALE', '7. Barquette sale', NULL, 'hygiene', 'evitable')
    ) AS v(ord, code, name, description, family, avoidability)
  LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM causes WHERE code = c.code);
    INSERT INTO causes (code, name, description, family, avoidability, classification_validated, status, display_order)
    VALUES (c.code, c.name, c.description, c.family::cause_family, c.avoidability::cause_avoidability, false, 'active', 700 + c.ord)
    RETURNING id INTO new_id;
    INSERT INTO cause_zones (cause_id, zone_id) VALUES (new_id, z);
    INSERT INTO cause_subzones (cause_id, subzone_id) VALUES (new_id, sz);
  END LOOP;
END $$;
