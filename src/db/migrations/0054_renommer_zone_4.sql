-- Zone 4 (décision du 03/12/2026) : « 4. Produits finis (salle des cartons) » devient « 4. Produits semi-finis /
-- Logistique ». Seulement si la zone porte encore ce nom (ou le nom des données initiales) : un nom changé depuis
-- l'administration n'est pas écrasé. Le code de la zone (CONDITIONNEMENT) ne change pas.
UPDATE zones
SET name = '4. Produits semi-finis / Logistique'
WHERE code = 'CONDITIONNEMENT' AND name IN ('4. Produits finis (salle des cartons)', 'Conditionnement');
