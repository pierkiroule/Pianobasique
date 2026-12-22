# PianoBasique O•° — lutherie acoustique augmentée

Un piano. Un O•°. Une infinité de nuances.

PWA autonome sans VSTi en jeu live. Le mode Yamaha (par défaut) pilote directement le moteur sonore du Clavinova par MIDI. Le mode Clavier direct / effets USB reste disponible dans Connexion avancée.

## Une seule vue

L'écran tient sur une page, pensée mobile d'abord : un O•° central animé et audio-réactif, six curseurs, six actions. Plus de catalogue de morphoses, plus de rack MIDI, plus d'écrans secondaires.

Le O•° respire avec le jeu : sa teinte suit la Chaleur, son halo le Feutre, son anneau l'Espace, son échelle l'Intensité, ses aiguilles les Mécaniques. Il s'immobilise dès que le piano se tait pour économiser la batterie.

## Les six nuances

Chaque curseur est une macro : il pilote plusieurs paramètres audio et MIDI à la fois, de façon cohérente et bornée.

| Curseur | Sous le capot |
| --- | --- |
| **Feutre** | Pilote CC74, vélocité et CC67 en mode Yamaha ; atténue les aigus (passe-bas progressif), adoucit la démo,  |
| **Chaleur** | Relève les graves (low-shelf), enrichit le bas-médium, réchauffe la teinte du O•°, ouvre légèrement le filtre |
| **Mécaniques** | Monte uniquement les relâchements et la pédale forte Salamander, à niveau discret. Aucun bruit d’attaque ni grain généré. |
| **Résonance** | Allonge la réponse impulsionnelle (1,1 à 3,5 s), élargit le retour wet, envoie CC91 au moteur du piano |
| **Espace** | Élargit la matrice mid/side, ajoute un délai Haas court sur le côté, ouvre les azimuts binauriaux, envoie CC93 |
| **Intensité** | Mélange piano original / augmentation, à 100 % par défaut ; à 0 %, la morphose est neutre (voix MIDI sélectionnée en mode Yamaha) |

Les paramètres sont bornés (`macros.js`) : pas de saturation, pas de déséquilibre fréquentiel, pas de filtre résonant agressif.

## Actions

- **Connecter mon piano** : pont MIDI Yamaha, sans demande audio ; capture USB facultative, mode USB historique disponible.
- **Essayer sans piano** : démo autonome, huit échantillons de piano originaux, aucun accès MIDI ou USB.
- **Enregistrer / Arrêter** : prise MIDI et capture PCM du piano.
- **Écouter** : rendu augmenté de la prise, avec bascule Original / Augmenté.
- **Révéler 360°** : rendu binaural HRTF guidé par les registres MIDI.
- **Exporter** : WAV 24 bits, mastering automatique appliqué si nécessaire.

## Yamaha live — CLP-825

Validé à l'oreille sur le CLP-825 : Bösendorfer, canal 1, feutre 50 %, stéréo équilibrée. Les mêmes trames sont maintenant intégrées :
- Banque 108, LSB 6 pour Bösendorfer (défaut), LSB 0 pour CFX Grand ; programme 1 (octet 0).
- Local Control OFF pendant le pont MIDI, note et pédales 64/66/67 retransmises sur le canal choisi.
- Feutre CC74 de 64 à 16, vélocités adoucies avec la courbe éprouvée, pédale douce CC67 automatique à 60 % ; Intensité module le feutre.
- Aucun panoramique CC10, aucune réinjection audio, aucun message système retransmis ; déduplication des CC.
- Retour clavier natif, changement de configuration et fermeture tentent de rétablir Local Control ON. Une coupure USB brutale peut empêcher le retour : reconnecter le même port ou réactiver Local Control manuellement (DEMO/SONG + PIANO/VOICE + B3 sur le CLP-825).

Le bouton Connecter mon piano active le mode Yamaha après identification des ports. Pour enregistrer l'audio, activer explicitement Capture audio USB : aucun monitoring. Les prises MIDI conservent les notes originales et les réglages natifs de la prise, utilisés lors d'une relecture matérielle. L'export MIDI reste une performance brute. Le WAV et la révélation 360° nécessitent une capture USB ; le traitement hors ligne s'ajoute à la capture native. La référence audio est la capture du piano telle qu'elle a été jouée, pas un feutre inversé.

Les autres nuances (Chaleur, Mécaniques, Résonance, Espace) sont réservées au traitement audio hors ligne dans ce mode. Le mode historique Clavier direct / effets USB conserve Local Control ON et son test anti-larsen, en wet-only. Il n'envoie pas de sélection de voix. Les commandes natives restent expérimentales sur d'autres modèles Yamaha. 

## Moteur

- **MasterLive** (`master-live.js`) : contexte `interactive`, entrée USB, worklet de capture, filtre, réverbération convolutive wet-only, micros virtuels, limiteur, bus mécaniques indépendant. L'IR est régénérée avec anti-rebond quand la Résonance change.
- **Matière** (`matter.js`) : cinq échantillons de mécaniques réelles (relâchements, pédale forte), fondus courts et densité limitée.
- **Espace** (`spatial.js`) : profils de registres, HRTF 180°/360°, micros virtuels mid/side avec délai Haas court, rendu offline complet.
- **Démo** (`demo-piano.js`) : huit échantillons Ogg, rendu offline, même traitement que le piano réel.
- **Macros** (`macros.js`) : normalisation, paramètres acoustiques bornés, contrôleurs MIDI sûrs, visuel du O•°, enveloppe de lecture, compatibilité des anciennes prises.

Le traitement hors ligne est complet : filtre, shelves, wet, mécaniques, spatialisation, compresseur puis normalisation de crête. Le mastering reste automatique, avec un profil déduit du Feutre et de la Chaleur.

## Mécaniques et crédits

Cinq échantillons Ogg mono (environ 42 Ko) : mécaniques réelles Salamander Grand Piano, **CC BY 3.0** (et non CC0). Crédits dans [mechanics/SOURCES.md](mechanics/SOURCES.md). Aucun bruit procédural n'est généré. Les mécaniques additionnelles sont désactivées par défaut.

## Tests

```
node tests/macros.test.mjs && node tests/midi.test.mjs && node tests/live.test.mjs && node tests/spatial.test.mjs && node tests/demo.test.mjs && node tests/matter.test.mjs
```

Les tests couvrent les bornes et la monotonicité des six macros, la sélection documentée des voix Yamaha uniquement en mode natif, le graphe wet-only, les micros virtuels, la capture PCM, la démo autonome, les exports WAV/SMF et le cache PWA.

## Limites assumées

- La latence aller-retour n'est pas mesurée.
- Le test anti-larsen détecte un retour audible à sa fréquence de test, il ne garantit pas l'absence de toute boucle.
- Le routage audio dépend du navigateur et du piano (validé sur CLP-825, Chrome Android) ; en cas de doute, débrancher l'USB pour écouter sur le téléphone.
- La répartition binaurale est guidée par les registres MIDI, sans séparation exacte des notes.

## PWA

GitHub Pages, déployé depuis `main`. Cache `pianobasique-o-v10` : toute modification d'asset impose de changer ce nom pour rafraîchir les installations existantes. Les prises sont conservées dans IndexedDB ; les sessions enregistrées avec l'ancienne interface sont relues et converties en macros.


## Consolidation V10

Les mécaniques ne génèrent plus de bruit synthétique ni de grain. Les seuls sons ajoutés, si le curseur est activé, sont des échantillons réels, avec fondus de 12 ms, gain plafonné, au plus trois déclenchements par fenêtre de 80 ms. Le mode Yamaha garde son effet natif pendant le jeu. Au rendu, le feutre déjà enregistré n'est pas appliqué une deuxième fois. La capture PCM se termine avant la fermeture du moteur et le rendu est lancé à la demande. Les commandes de connexion et de rendu sont verrouillées pendant les transitions. Les sons du piano réel et les anciennes prises MIDI restent conservés.
