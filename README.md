# PianoBasique •°
Jouer. Enregistrer. Écouter. Masteriser.

Application statique monopage, sans dépendance, sans compte. Chrome HTTPS recommandé. Le seul moteur sonore est le piano numérique connecté.

## Flux
1. Relier le piano USB MIDI, conserver Local Control actif. Enregistrer la prise (5 minutes maximum). Aucun audio USB pendant le jeu. Retour MIDI uniquement si FX live activé. Dernière prise et réglages sauvegardés dans IndexedDB.
2. Régler les effets non destructifs : delay par notes MIDI, arpégiateur, harmonisation, vélocité, humanisation, réverbération CC91 (selon compatibilité du piano).
3. Configurer explicitement l'entrée USB audio du piano et sa sortie MIDI. Choisir Original ou Preview FX : la prise est rejouée sur le moteur matériel, le son est capturé en PCM via AudioWorklet, sans monitoring ni codec compressé. Garder l'onglet visible et ne pas jouer durant le rendu en temps réel. Le piano peut être audible physiquement durant cette opération.
4. La capture audio est arrêtée avant toute lecture de la preview. Écouter le WAV sur la sortie audio choisie. Aucun piano virtuel ni SoundFont.
5. Masteriser le WAV capturé hors ligne (EQ, compression douce, normalisation de crête et RMS). Export WAV 24 bits. Pas de mesure LUFS certifiée. Export MIDI original ou avec effets également disponible.

## FX live
Activer FX live avant de jouer (ou pendant la prise). Local Control ON : la voix native reste audible, seules les couches delay, harmonisation et arpège reviennent au piano sur le canal 2. Source clavier canal 1, réception ALL ou 1+2. Sélectionner la même voix CFX ou Bösendorfer sur le piano et dans le rack. La dynamique et la réverbération CC91 modulent les couches FX, pas le clavier natif. Le mode Dual n’est pas pris en charge en live ; le canal 2 reçu est ignoré lorsque le rack live est actif. Le bouton Couper les FX libère le canal 2 et annule les échos. Le rendu coupe automatiquement le live. Les réglages du rack sont verrouillés pendant la prise ; la preview FX recalcule les couches à partir du MIDI original, avec un timing potentiellement légèrement différent. Le MIDI original reste intact pour le jeu monocanal.

## Routage et limites
La capture est muette côté navigateur (gain zéro, aucune réinjection audio). Le loopback n'a pas à être modifié pour la phase MIDI. Le routage de lecture est géré par HTMLAudioElement avec sélection de sortie lorsque setSinkId est disponible. Android peut imposer sa route USB : sélectionner « Ce téléphone » dans les réglages média système si possible. Impossible de garantir cette route depuis une application Web seule. Aucun monitoring pendant la capture ; respecter les recommandations matérielles du constructeur. Les contrôleurs et timbres dépendent du piano. Le rendu USB est une capture stéréo, pas un rendu instantané. Le mode démo charge une séquence MIDI, dont le son nécessite également le piano.

## Tests et déploiement
node tests/midi.test.mjs ; GitHub Pages via Actions. Test physique Yamaha et Android à effectuer.
