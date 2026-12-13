# LavageAuto

[Ouvrir la carte](https://cleementt26.github.io/carte-lavages-auto/)

Carte interactive des stations de lavage en France. Le site fonctionne en HTML, CSS et JavaScript, sans compilation ni compte utilisateur.

## Base du 13 décembre 2026

La carte présente 1 135 stations sur 1 147 fiches conservées. Les 12 fiches dont la méthode reste indéterminée ne sont pas affichées. Les contrôles sont documentaires. Les sources et les dates figurent dans chaque fiche. Les données ne décrivent pas la disponibilité en temps réel.

| Méthode | Stations |
| --- | ---: |
| Sans contact automatique | 49 |
| Rouleaux automatiques | 973 |
| Haute pression manuelle | 394 |
| Detailing professionnel | 30 |

Une station peut proposer plusieurs méthodes. Les chiffres ci-dessus excluent les compléments communautaires chargés à la demande.

La mise à jour ajoute dix centres et documente le nouveau robot sans brosse de Louvigny. Elle conserve les identifiants historiques et la clé locale des favoris `wash2-favorites`.

## Utilisation

- La recherche accepte un nom, une adresse, un code postal, le numéro ou le nom du département. Les accents, tirets et abréviations St et Ste sont pris en compte.
- Les méthodes se combinent par union et les équipements par intersection. Un équipement absent des données n’est pas garanti absent sur place.
- Déplacer la carte puis choisir « Rechercher dans cette zone » limite la liste à la vue courante. Sur téléphone, le bouton « Liste » ou un glissement sur la poignée permet de déplier les résultats.
- « Mon trajet » calcule un itinéraire et retient les stations à une distance de 1 à 30 km du tracé. Cette distance est géométrique et ne mesure pas un détour routier.
- Les notes et favoris sont locaux au navigateur et au domaine. Le lien partagé d’une station de la base porte son identifiant, par exemple `#station=1001`. Les notes et la position n’y figurent pas.
- La géolocalisation est déclenchée sur demande. Le tri autour d’un point utilise la distance à vol d’oiseau.

## Données et dépendances

- [Stations historiques sans contact](SOURCES.md) dans `stations.json` et [ajouts individuels](SOURCES-AUTRES.md) dans `stations-autres.json`.
- [Total Wash](SOURCES-TOTALWASH.md) dans `stations-totalwash.json`, import du 29 septembre 2026 et reclassement du 30 septembre. Les catégories reflètent les programmes et équipements publiés, indépendamment de l’enseigne.
- [Natural Earth](https://www.naturalearthdata.com/), domaine public. Pays au 1:10 millions via QGIS, routes, cours d’eau et relief ombré. Les fichiers `france.json` et `relief.webp` sont limités à l’Europe occidentale pour la vue nationale.
- [OpenStreetMap](https://www.openstreetmap.org/copyright), données sous ODbL. Tuiles détaillées au zoom local et points communautaires via Overpass avec confirmation explicite de la lance haute pression en libre-service.
- Géoplateforme et Nominatim pour les lieux, OSRM pour les trajets. Ces services externes peuvent être temporairement indisponibles.
- Leaflet 1.9.4 et Leaflet.markercluster 1.5.3, licences incluses dans `leaflet.LICENSE` et `leaflet.markercluster.LICENSE`. Plus Jakarta Sans, licence OFL dans ``.

## Développement

Servir ce dossier en HTTP, par exemple avec `python3 -m http.server 8080`, puis ouvrir [la carte locale](http://localhost:8080/). Les chemins relatifs permettent de déployer le même dossier à la racine d’un domaine ou dans un sous-répertoire GitHub Pages.

Vérifier la syntaxe des scripts avec `node --check app.js`, `node --check atlas.js` et `node --check route.js`. Pour contrôler une mise à jour, comparer les résultats de « Haute-Savoie » et « 74 », ouvrir la station 3001, tester les favoris et rouvrir le lien de la fiche sur mobile. Les tests de trajet nécessitent un accès réseau.
