-- Cuisine / Production (décision du 03/12/2026) : « 10. Erreur de déboîtage / préparation » précise qu'il s'agit d'une
-- différence par rapport aux recettes prévues. Seulement si la cause porte encore l'ancien nom ; les pertes déjà
-- enregistrées gardent le nom de la cause au moment de la saisie.
UPDATE causes
SET name = '10. Erreur de déboîtage / préparation (différence par rapport aux recettes prévues)'
WHERE code = 'ERREUR_PREPARATION' AND name = '10. Erreur de déboîtage / préparation';
