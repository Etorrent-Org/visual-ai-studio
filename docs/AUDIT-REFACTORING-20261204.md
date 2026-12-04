# Visual AI Studio — Audit et refactoring du 4 décembre 2026

## Point de départ

| Référence | Constat |
| --- | --- |
| `main` · `456e72f` | Backend et application Pro 0.3.0, configurations Free et Pro, publication Docker et restauration de l'historique IA-Art. |
| `feature/et-design-system-pilot-20261022` · `c71befa` | 25 commits devant `main`, aucun retard, 13 fichiers modifiés. Couche graphique ET, sceau et contrôles navigateur. Base du refactoring. |
| `chore/preview-7s-v3` · `f2ced91` | Branche divergente avec un workflow OVH spécifique. Aucun changement métier à reprendre. |
| ET Design System et Life Desk | Documentation des conventions consultée dans les dépôts de référence. L'adaptateur du pilote déjà présent dans le dépôt fournit les tokens sombres. |
| Infrastructure | Compose de référence consulté. Le relevé serveur fourni confirme un override et des montages supplémentaires en production. |

## Audit et corrections

| Priorité | Constat initial | Correction |
| --- | --- | --- |
| P0 | Un rapport en mémoire était réutilisable après un changement de brief, y compris pour un export ou un envoi. Les avertissements d'import disparaissaient au redémarrage. | Le rapport actif, les livrables et le statut du projet sont écrits ensemble. Rapport lié à la version et relu depuis SQLite. Les anciens fichiers restent dans leur dossier. |
| P0 | Deux fichiers portant le même nom pouvaient se remplacer pendant l'import. Un import qui échouait pouvait aussi modifier des fichiers déjà utilisés. | Les doublons sont rejetés avant copie. Chaque paquet possède son répertoire. L'application conserve le précédent paquet si la nouvelle transaction échoue. |
| P0 | Les fichiers importés ou historiques étaient servis à partir du chemin de base sans vérification complète du périmètre. | Résolution dans le volume du projet et de sa version. Les anciens chemins plats sont relus via leur équivalent local. Empreinte vérifiée avant ZIP et webhook, contenus servis avec `nosniff`. |
| P1 | Des requêtes simultanées pouvaient écraser le statut ou le brief avec un instantané périmé. | Mise à jour conditionnelle SQLite sur dernière modification. Un conflit rend une réponse 409. Un retour distant n'écrase plus un projet modifié durant l'envoi. |
| P1 | La bibliothèque exigeait un tableau large sur mobile. Une réouverture renvoyait toujours au brief et ignorait les résultats persistés. | Cartes filtrables, recherche insensible aux accents, réouverture au dernier état métier et navigation par étapes. |
| P1 | Autosauvegarde peu visible, départ précipité et accès clavier aux dialogues incomplet. | Enregistrement séquencé, état du brouillon, sauvegarde avant de quitter le brief, dialogues natifs, indication de progression et chargement récupérable. |
| P1 | Le montage Docker de référence mélangeait la cible et la configuration de production pour une éventuelle recette. | Compose isolé, données fictives, port local, utilisateur non privilégié et intégrations désactivées côté serveur. |
| P2 | Des composants de présentation et toute la bibliothèque de projets résidaient dans App.tsx. La CI reconstruisait l'image deux fois sur PR. | Bibliothèque, dialogues et stockage web extraits. Retrait de Framer Motion. CI recentrée sur lint, types, tests, recette conteneur et navigateur. |

## Résultats locaux

- Les contrôles Ruff et mypy passent, ainsi que 57 tests Python. Starlette signale un avertissement de dépréciation lié à son client de test HTTP.
- Le build Vite passe avec le contrôle du thème. Le JavaScript principal passe de 393,93 à 268,54 kB, et de 123,81 à 82,64 kB en gzip. Ces mesures concernent les fichiers produits par Vite.
- L'audit Python a identifié Pillow 12.3.0. Le minimum de la dépendance passe à 13.0.0, version corrective indiquée par les avis. Les imports restent limités aux formats pris en charge.
- L'audit npm complet ne signale plus d'avis sur le lockfile testé, après la mise à jour de Vite et source-map-js.
- Le parcours Chromium passe à 1440 × 900, 768 × 1024 et 390 × 844. Les 18 captures couvrent projets, brief, prompt, import et galerie, export et administration. Contrôle du clavier sur l'approbation et la fermeture du dialogue.
- La préproduction exécutée localement s'appuyait sur FastAPI et un dossier SQLite temporaire. La variante Docker est vérifiée séparément en CI.

## Compatibilité

Le contrat public de Studio Visuel et le multipart n8n sont conservés. Les paramètres du webhook, le header d'authentification, les fichiers, l'identifiant de projet, la version et l'idempotence gardent le format existant. Les tests simulent le webhook. La base SQLite ajoute une table de rapports, sans changement imposé aux colonnes historiques. La variante statique Free et le package Studio Visuel gardent leur flux existant.

## Vérification et limites

- La référence locale avant refactoring exécutait 51 tests. Les tests ajoutés couvrent la reprise après redémarrage, la version du résultat, le rejet des noms en double, le changement de fichier après import, les anciens chemins Windows et le blocage des intégrations en préproduction.
- La CI fournit un contrôle Docker et des captures sur trois résolutions. Consulte les exécutions du SHA de livraison pour le résultat distant. Les contrôles de sauvegarde et de compatibilité sur le serveur réel font partie des conditions de bascule. Le socle de recette avec n8n réel exige un webhook de test et un espace Notion de test.
- Les paquets remplacés sont conservés sur disque. Un audit de stockage est nécessaire avant une éventuelle suppression. Une instance utilisant plusieurs processus et des volumes mutables externes requiert une recette dédiée avant d'augmenter le nombre de workers.

## Évolutions proposées

| Priorité | Évolution | Critère d'acceptation |
| --- | --- | --- |
| P0 avant production | Vérifier une restauration complète et rejouer le parcours sur une copie de l'historique. | Base intègre, fichiers retrouvés, restauration et rollback chronométrés, aucune écriture Notion de production. |
| P1 | Protéger l'administration derrière l'accès privé HTTPS et limiter les destinations n8n au périmètre administré. | Profil d'accès testé, appel n8n de recette et destinations internes autorisées explicitement. |
| P1 | Ajouter la consultation des anciennes versions et paquets ainsi qu'une politique de rétention réversible. | Historique lisible, taille par projet et simulation de nettoyage. |
| P2 | Paginer et afficher une galerie interprojets. | Recherche et ouverture rapides sur un jeu de données représentatif, affichage correct mobile. |
| P2 | Centraliser les mises à jour du Design System via une distribution privée versionnée si le canal est validé. | Synchronisation traçable et builds publics sans artefacts privés. |
