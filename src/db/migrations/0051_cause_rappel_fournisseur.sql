-- Réception (décision du 03/12/2026) : nouvelle cause « 6. Rappel fournisseur » (le fournisseur annonce un retrait ou
-- un rappel du produit), après « 5. Corps étranger / contamination ». Classement proposé, à valider dans
-- Administration → Causes : famille « Fournisseur / matière première », inévitable de notre côté.
-- Base neuve (migrations avant les données initiales) : rien à faire, les données initiales la créent.
DO $$
DECLARE
  z uuid;
  new_id uuid;
BEGIN
  SELECT id INTO z FROM zones WHERE code = 'RECEPTION';
  IF z IS NULL OR EXISTS (SELECT 1 FROM causes WHERE code = 'REC_RAPPEL') THEN
    RETURN;
  END IF;
  INSERT INTO causes (code, name, description, family, avoidability, classification_validated, status, display_order)
  VALUES (
    'REC_RAPPEL',
    '6. Rappel fournisseur',
    'Le fournisseur annonce un retrait ou un rappel du produit',
    'fournisseur_matiere'::cause_family,
    'inevitable'::cause_avoidability,
    false,
    'active',
    630
  )
  RETURNING id INTO new_id;
  INSERT INTO cause_zones (cause_id, zone_id) VALUES (new_id, z);
END $$;
