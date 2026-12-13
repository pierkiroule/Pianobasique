# PianoBasique •°
Jouer. Enregistrer. Écouter. Masteriser.

Application statique monopage, sans dépendance, sans compte, sans serveur audio. Chrome/Edge HTTPS recommandés. Démo intégrée sans piano.

## Flux
1. Relier le piano USB MIDI, conserver Local Control actif. Aucune sortie MIDI ni audio n'est envoyée pendant l'enregistrement.
2. Enregistrer la prise (5 minutes maximum), y compris vélocité, notes, pédales et autres messages reçus. Dernière prise et réglages dans IndexedDB, sauvegarde périodique. Export SMF type 0 (messages de canal ; les événements système restent dans la prise locale).
3. Régler delay MIDI (notes répétées), arpégiateur (ordre, tempo, division, octaves, swing, gate, mix), harmonisation, vélocité, humanisation, réverbération CC91. Aucun changement de la prise originale.
4. Preview original ou FX : synthèse procédurale de piano Web Audio hors ligne, sustain CC64, réverbération locale. Le timbre n'est pas celui du Yamaha. Certains contrôleurs (pitch bend, aftertouch, pédale douce, sostenuto) sont conservés dans le MIDI mais pas interprétés par le synthétiseur local.
5. Mastering hors ligne : EQ, compression douce, normalisation de crête et RMS, export WAV 24 bits. Pas de mesure LUFS certifiée.
6. Facultatif : sélectionner explicitement le périphérique USB audio ET la sortie MIDI du piano. L'application rejoue la prise transformée et enregistre la sortie USB via MediaRecorder, sans monitoring, puis décode et masterise. Codec natif du navigateur, possiblement avec pertes. Le support de CC91 et le timbre dépendent de l'instrument. Ne pas jouer pendant le rendu. Le piano peut être audible physiquement.

## Routage et limites
La preview locale et le master utilisent HTMLAudioElement avec sélection de sortie lorsque setSinkId est disponible. Android peut imposer sa route USB : sélectionner « Ce téléphone » dans les réglages média système si possible. Aucun retour MIDI pendant la preview locale. Aucun flux audio de l'entrée vers la sortie. Audio Loopback n'a pas besoin d'être modifié pour la capture MIDI ; pour le rendu USB, aucune lecture audio de l'application n'est active. Ne pas confondre cela avec une garantie matérielle : respecter les recommandations du fabricant. L'autorisation micro temporaire permet de révéler les noms des entrées, elle est immédiatement arrêtée ; seule l'entrée explicitement choisie est enregistrée.

## Tester
Ouvrir index.html sur un serveur HTTPS ou localhost. Tester avec le bouton démo, puis connecter le piano. GitHub Pages : Settings > Pages > Source : GitHub Actions. Workflow avec vérifications Node puis déploiement. Test matériel et navigateur réel à effectuer.
