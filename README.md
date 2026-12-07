# Island

Une île musique façon MacBook, collée en haut de l'écran Windows.
Fork allégé de [Ripple](https://github.com/TopMyster/Ripple) (licence MIT, © Piko Can Fly) :
on a gardé uniquement la musique et refait l'île.

## Lancer

1. Installer **Node.js LTS** (https://nodejs.org) si ce n'est pas déjà fait.
2. Double-cliquer sur **`LANCER.bat`**. La première fois, il installe les dépendances (1 à 2 minutes).

Pour créer une version installable : **`CREER-EXE.bat`** → le zip se trouve dans `out\make\zip\win32\x64\`.
Dézippe-le où tu veux et lance `island.exe`.

## Utilisation

- **Survol** : version compacte. **Clic** : île ouverte avec 4 onglets (Musique, Paroles, Minuteur, Météo) et la roue des réglages.
- **Molette** sur l'île : volume. **Glisser à deux doigts** (ou **Maj + molette**) : morceau suivant / précédent.
- **Touches volume du clavier** : le volume s'affiche dans l'île à la place de l'indicateur de Windows.
- **Plusieurs sources** (Spotify + YouTube…) : clique sur une pastille pour la piloter, même en pause.
- **Nom de l'appli** sous l'artiste : ramène cette appli au premier plan.
- **Aléatoire / boucle** : grisés si l'appli ne les transmet pas à Windows.
- **Alertes** : volume, casque connecté, charge et batterie faible (portable), fin du minuteur.
- L'île se **cache toute seule en plein écran** (jeux, vidéos).
- **Raccourcis** par défaut : `Ctrl+Alt+Espace`, `Ctrl+Alt+→`, `Ctrl+Alt+←` (modifiables).
- **Réglages** : clic sur l'icône près de l'horloge, ou la roue dans l'île ouverte.

## Nouveautés

- **Paroles** : visibles dans l'encoche sans survoler (elle s'élargit), sur 2 lignes si la phrase est longue.
- **Tiroir** : glisse un fichier sur l'île pour le garder, reprends-le depuis l'onglet Tiroir (glisser vers l'extérieur, ouvrir, afficher dans le dossier).
- **Notifications** Discord, WhatsApp, mails… dans l'île (clic = ouvrir l'appli).
- **Appel en cours** (Discord, Teams…) : durée + bouton pour couper le micro.
- **Points caméra / micro** : vert = caméra, orange = micro.
- **Captures d'écran** : aperçu à glisser, ouvrir ou mettre dans le tiroir.
- **Pomodoro** dans l'onglet Minuteur, avec « ne pas déranger » pendant la concentration.
- **Enregistrement OBS** : REC + durée dans l'encoche, pause / arrêt depuis l'île (Réglages → Enregistrement d'écran).
- **Pochettes perso** : dossier `Images\Island Pochettes`. Les morceaux sans pochette sont listés dans « Pochettes manquantes.txt » ; ajoute « Artiste - Titre.jpg » ou glisse l'image sur la pochette vide de l'île ouverte.
- **Cache des pochettes par album** : une image par album dans `%APPDATA%\Island\Cache pochettes` ; quand l'album est connu, tous ses titres sont préchargés et ont leur pochette dès la première écoute (même sur YouTube). Vidable dans les réglages.
- **Journal de diagnostic** : `%APPDATA%\Island\island.log` (Réglages → Général, ou clic droit sur l'icône).

## Structure

- `src/main.js` : fenêtres, icône, raccourcis, pochettes en ligne, paroles (LRCLIB), météo (Open-Meteo).
- `src/main/` : tiroir, notifications Windows, captures d'écran.
- `src/helper/helper.ps1` : un seul PowerShell qui suit la musique, le volume, la sortie audio et le plein écran.
- `src/Island.jsx`, `src/island/`, `src/ui.jsx`, `src/hooks.js`, `src/lib.js`, `src/App.css` : l'île.
- `src/Settings.jsx`, `src/Settings.css` : la fenêtre de réglages.
