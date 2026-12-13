# PianoBasique •°
Jouer. Enregistrer. Écouter. Masteriser.

Application statique monopage, sans dépendance, sans compte. Chrome HTTPS recommandé. Le seul moteur sonore est le piano numérique connecté.

## Flux
1. Relier le piano USB MIDI, conserver Local Control actif. Enregistrer la prise (5 minutes maximum). Aucun audio USB ni retour MIDI pendant le jeu. Dernière prise et réglages sauvegardés dans IndexedDB.
2. Régler les effets non destructifs : delay par notes MIDI, arpégiateur, harmonisation, vélocité, humanisation, réverbération CC91 (selon compatibilité du piano).
3. Configurer explicitement l'entrée USB audio du piano et sa sortie MIDI. Choisir Original ou Preview FX : la prise est rejouée sur le moteur matériel, le son est capturé en PCM via AudioWorklet, sans monitoring ni codec compressé. Garder l'onglet visible et ne pas jouer durant le rendu en temps réel. Le piano peut être audible physiquement durant cette opération.
4. La capture audio est arrêtée avant toute lecture de la preview. Écouter le WAV sur la sortie audio choisie. Aucun piano virtuel ni SoundFont.
5. Masteriser le WAV capturé hors ligne (EQ, compression douce, normalisation de crête et RMS). Export WAV 24 bits. Pas de mesure LUFS certifiée. Export MIDI original ou avec effets également disponible.

## Routage et limites
La capture est muette côté navigateur (gain zéro, aucune réinjection audio). Le loopback n'a pas à être modifié pour la phase MIDI. Le routage de lecture est géré par HTMLAudioElement avec sélection de sortie lorsque setSinkId est disponible. Android peut imposer sa route USB : sélectionner « Ce téléphone » dans les réglages média système si possible. Impossible de garantir cette route depuis une application Web seule. Aucun monitoring pendant la capture ; respecter les recommandations matérielles du constructeur. Les contrôleurs et timbres dépendent du piano. Le rendu USB est une capture stéréo, pas un rendu instantané. Le mode démo charge une séquence MIDI, dont le son nécessite également le piano.

## Tests et déploiement
node tests/midi.test.mjs ; GitHub Pages via Actions. Test physique Yamaha et Android à effectuer.
