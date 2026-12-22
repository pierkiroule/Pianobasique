# PianoBasique •° — lutherie acoustique augmentée

PWA autonome, sans serveur audio ni VSTi en jeu réel. Le timbre choisi sur le piano physique (CFX, Bösendorfer, etc.) est conservé. Le MIDI est un capteur du jeu et des pédales, pas un générateur de nouvelles notes dans le parcours normal. Les huit morphoses sont Piano nu, Feutré, Cinématique, Velours, Cristallin, Sensible, Organique et Immersif. Les fonctions historiques de rack MIDI sont masquées et désactivées dans le parcours.

## Connexion simplifiée
- Local Control ON ; Audio Loopback OFF (réglage sur le piano, pas de commande MIDI générique documentée).
- Brancher USB et toucher **Connecter mon piano**. Autoriser MIDI puis audio. Les ports Yamaha/Clavinova sont sélectionnés quand ils sont non ambigus. Une entrée USB générique unique est proposée, mais exige une confirmation de sa provenance. En cas d'ambiguïté, choisir explicitement l'entrée USB, jamais un microphone.
- Jouer quelques notes, puis rester silencieux et toucher **Activer les effets audio**. Confirmer Loopback OFF si nécessaire ; le signal de test doit être entendu exclusivement sur le piano. Après test et confirmation, les effets sont activés automatiquement. Si un test échoue, le retour reste coupé.
- Le retour USB est réverbéré uniquement, adaptatif et borné. Les mécaniques non instrumentales, déclenchées par MIDI, ont une sortie indépendante et sont également verrouillées par le test. Aucune réinjection dry. Le test détecte une boucle suffisamment audible à sa fréquence de test, il ne garantit pas l'absence de toute boucle. La latence aller-retour n'est pas mesurée.
- On peut couper l'audio, changer de périphérique ou simplement jouer en mode MIDI seul. La capture PCM se fait séparément du retour audio. Le navigateur et le piano peuvent imposer leur propre routage ; valider sur CLP-825, notamment Chrome Android.

## Morphoses et matière
Chaque morphose part à 100 %. La pédale centrale module le niveau live ; le relâchement fige le niveau. Les profils modulent chaleur, brillance, réverbération, densité et mécaniques. Feutré utilise des attaques de bruit fibreux procédural, et un EQ plus sombre dans le Studio. Sensible privilégie les relâchements et bruits de pédale authentiques. Les textures ne produisent aucune note instrumentale. Les variations de hauteur, amplitude et placement suivent les notes MIDI d'origine. Le curseur Matière mécanique ajuste la couche sonore.
- Les cinq échantillons Ogg mono réutilisés pèsent environ 42 Ko et sont mis en cache par la PWA. Ce sont des véritables mécaniques Salamander Grand Piano, sous CC BY 3.0 et non CC0 ; crédits dans [mechanics/SOURCES.md](mechanics/SOURCES.md). Les attaques procédurales sont originales.
- En live, le son direct est intact : enlever des aigus du son natif sans le faire transiter par le navigateur n'est pas possible. Le Studio peut sculpter l'intégralité de la capture. L'effet mécanique et la réverbération ajoutent une latence propre, mais ne retardent pas le piano direct.
- Enregistrement MIDI + PCM, comparaison Original/FX sans refaire la prise si la capture brute existe en mémoire ; la capture USB est rejouée sur la voix physique sélectionnée si aucun PCM n'existe. Aucun Bank Select ou Program Change envoyé pendant la capture.
- Le Studio stéréo garde la preview traitée ; le rendu 180°/360° repart du PCM sec et resynthétise matière et acoustique. L'export est WAV 24 bits. La répartition binaurale est guidée par les registres MIDI, sans séparation exacte des notes. L'export utilise le niveau sélectionné au rendu, pas l'automation complète de la pédale live.

## Démo sans piano
Les huit samples instrumentaux Ogg synthétiques pré-rendus originaux servent exclusivement à une démonstration autonome de la transformation. La démo joue un extrait original, avec pédales et déclenchements mécaniques, sans MIDI physique ou permission USB. Le rendu peut être joué ou exporté au casque ; la qualité acoustique de la démo ne reproduit pas exactement celle du piano physique.

## Tests
`node tests/midi.test.mjs && node tests/live.test.mjs && node tests/spatial.test.mjs && node tests/demo.test.mjs && node tests/matter.test.mjs`

GitHub Pages déployé depuis main ; PWA installable et hors ligne après initialisation du cache.
