# Préproduction, déploiement et retour arrière

## Préproduction locale

Prérequis de la recette conteneurisée : Docker Engine avec BuildKit et Docker Compose. Depuis un checkout de la révision à tester :

```bash
docker compose --env-file /dev/null -f deploy/compose.preview.yaml config -q
docker compose --env-file /dev/null -f deploy/compose.preview.yaml up --build --wait --wait-timeout 60
curl -fsS http://127.0.0.1:13093/api/health
```

Ouvrir http://127.0.0.1:13093. Le port est publié sur la boucle locale. Pour une instance distante, utiliser un tunnel SSH avec vérification de la clé hôte. Le projet Compose a son propre nom, utilise un utilisateur non privilégié et démarre sur une base SQLite vierge en mémoire via tmpfs. Les fichiers d'essai disparaissent à l'arrêt du conteneur. Aucun volume de production ni secret n'est monté. Le mode préproduction refuse les appels d'administration qui configurent ou testent n8n ainsi que l'envoi des livrables. L'export ZIP local fonctionne.

```bash
docker compose --env-file /dev/null -f deploy/compose.preview.yaml down
```

### Recette sans Docker

Utiliser Python 3.12 et Node 22. Compiler avec `npm ci --prefix web && npm run build --prefix web`, puis installer `python -m pip install -e '.[web,web-dev]' playwright` dans un venv et `python -m playwright install chromium`.

```bash
export VISUAL_AI_PREVIEW=1
export VISUAL_AI_DATA_DIR="$(mktemp -d)"
export VISUAL_AI_WEB_DIST="$PWD/web/dist"
python -m uvicorn visual_ai_studio.web_app:app --host 127.0.0.1 --port 13093
```

Dans un autre terminal, venv activé :

```bash
ET_TEST_BASE_URL=http://127.0.0.1:13093 python tests/visual/test_et_interface.py
```

Le script crée des projets fictifs, vérifie l'autosauvegarde, le prompt, l'import, la galerie, la validation après rechargement, le ZIP, les modales et le blocage des intégrations. Captures dans `artifacts/et-visual/`. Pour une autre exécution, démarrer avec un nouveau dossier temporaire.

## Préparer la bascule

1. Obtenir l'accord pour la mise en production. Relever le service, le projet Compose, l'ordre exact des fichiers Compose, les montages et l'ID d'image exécutée avec `docker inspect`, sans afficher toute la configuration ou le fichier d'environnement. Réserver un port pour la préproduction et garder la production sur sa frontière réseau privée. Prévoir un administrateur disponible pour la recette.
2. Vérifier la dernière sauvegarde, ses volumes couverts et un essai de restauration dans un répertoire isolé. Couvrir SQLite, les imports et références, les répertoires propres à l'application, les fichiers Compose et la configuration secrète. Inclure les espaces de sortie partagés que la bascule pourrait affecter. Protéger la sauvegarde et le répertoire de restauration contre les lectures non autorisées.
3. Construire depuis le SHA testé et donner à l'image un tag propre à ce SHA. Conserver l'image exacte en cours par son ID et lui donner un tag local de retour arrière. Vérifier le résultat au moyen de `docker image inspect`. Ces tags sont locaux.
4. Si nécessaire, tester la lecture d'une copie privée assainie de la base historique, avec ses fichiers et les mêmes chemins **dans le conteneur**. Monter la copie uniquement dans un environnement isolé et conserver `VISUAL_AI_PREVIEW=1`. Une copie brute de SQLite ouverte peut omettre des transactions WAL. Utiliser l'API SQLite Online Backup pour prendre une copie de la base active, ou arrêter brièvement le service pour capturer la base et les fichiers au même point de cohérence. Lancer `PRAGMA integrity_check` sur la copie et vérifier qu'elle retourne `ok`.

### Bascule après accord

1. Sur le serveur, avec le bon projet et ses fichiers Compose inchangés, arrêter uniquement le service Visual AI Studio. S'assurer qu'aucun autre processus n'écrit dans ses données. Prendre le snapshot final des volumes de l'application et de ses fichiers Compose, enregistrer un inventaire et des empreintes. Vérifier la base d'une copie restaurée. En cas d'échec, relancer le service sur sa configuration originale et arrêter la bascule.
2. Ajouter un fichier Compose d'override de livraison qui modifie seulement `image:` pour le service ciblé. Reprendre le nom de projet et la liste de fichiers Compose existante dans le même ordre, puis ajouter ce fichier en dernier. Contrôler le rendu avec `docker compose ... config -q`. Avec la même liste de fichiers, exécuter `docker compose ... up -d --no-deps --no-build --pull never --wait --wait-timeout 120 <service>`.
3. Confirmer l'ID d'image, les montages, la santé et l'accès à l'interface depuis le réseau prévu. Vérifier une lecture historique, puis le parcours de bout en bout avec un projet de recette. Réserver l'envoi réel à un webhook de recette autorisé. Vérifier les journaux côté application et workflow en limitant les sorties aux informations non sensibles.

### Retour arrière

1. Arrêter uniquement le service Visual AI Studio. Conserver une copie séparée des données après bascule afin de pouvoir récupérer les modifications créées entre-temps. Les autres applications peuvent avoir modifié des espaces partagés pendant la bascule. Ne les restaurer qu'après avoir identifié les fichiers propres à Visual AI Studio.
2. Restaurer l'ensemble cohérent SQLite et fichiers du snapshot final, ainsi que l'ordre et les valeurs des fichiers Compose d'origine. Pointer vers l'ID d'image conservé avec le tag local de retour arrière. La version précédente ignore la table additive des rapports, mais le snapshot est nécessaire pour retrouver l'état d'origine des dossiers et des projets.
3. Relancer le service sans reconstruction ni récupération distante. Confirmer l'image, les montages, la santé et l'ouverture d'un projet historique. Conserver les preuves du retour arrière et la copie des écritures après bascule.

Références : [Docker Compose up](https://docs.docker.com/reference/cli/docker/compose/up/) · [SQLite Online Backup](https://www.sqlite.org/backup.html)
