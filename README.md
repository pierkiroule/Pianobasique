# PianoBasique O•° — lutherie acoustique augmentée

Un piano. Un O•°. Une infinité de nuances.

PWA autonome, sans serveur audio ni VSTi. Le timbre choisi sur le piano physique est conservé : le MIDI ne fait que capter le jeu et les pédales, et l'augmentation acoustique reste un traitement audio. Aucune voix n'est sélectionnée, aucun instrument n'est ajouté.

## Une seule vue

L'écran tient sur une page, pensée mobile d'abord : un O•° central animé et audio-réactif, six curseurs, six actions. Plus de catalogue de morphoses, plus de rack MIDI, plus d'écrans secondaires.

Le O•° respire avec le jeu : sa teinte suit la Chaleur, son halo le Feutre, son anneau l'Espace, son échelle l'Intensité, ses aiguilles les Mécaniques. Il s'immobilise dès que le piano se tait pour économiser la batterie.

## Les six nuances

Chaque curseur est une macro : il pilote plusieurs paramètres audio et MIDI à la fois, de façon cohérente et bornée.

| Curseur | Sous le capot |
| --- | --- |
| **Feutre** | Atténue les aigus (passe-bas progressif), ajoute l'attaque fibreuse procédurale, adoucit la démo, décale la texture vers le feutre |
| **Chaleur** | Relève les graves (low-shelf), enrichit le bas-médium, réchauffe la teinte du O•°, ouvre légèrement le filtre |
| **Mécaniques** | Monte le bus marteaux / relâchements / pédales et la densité de grains procéduraux, sur des échantillons Salamander réels |
| **Résonance** | Allonge la réponse impulsionnelle (1,1 à 3,5 s), élargit le retour wet, envoie CC91 au moteur du piano |
| **Espace** | Élargit la matrice mid/side, ajoute un délai Haas court sur le côté, ouvre les azimuts binauriaux, envoie CC93 |
| **Intensité** | Mélange piano original / augmentation, à 100 % par défaut ; à 0 %, le piano est strictement intact |

Les paramètres sont bornés (`macros.js`) : pas de saturation, pas de déséquilibre fréquentiel, pas de filtre résonant agressif.

## Actions

- **Connecter mon piano** : MIDI puis USB audio, sélection automatique des ports Yamaha/Clavinova, du canal stéréo et de la sortie.
- **Essayer sans piano** : démo autonome, huit échantillons de piano originaux, aucun accès MIDI ou USB.
- **Enregistrer / Arrêter** : prise MIDI et capture PCM du piano.
- **Écouter** : rendu augmenté de la prise, avec bascule Original / Augmenté.
- **Révéler 360°** : rendu binaural HRTF guidé par les registres MIDI.
- **Exporter** : WAV 24 bits, mastering automatique appliqué si nécessaire.

## Connexion plug-and-play

1. Local Control ON sur le piano.
2. Brancher l'USB, toucher **Connecter mon piano**, autoriser MIDI puis l'entrée audio.
3. Jouer quelques notes, puis rester silencieux.

Le test anti-larsen se lance seul après le silence : un bref signal à 997 Hz est émis, et le retour est mesuré sur l'entrée USB. Si un retour est détecté, les effets restent coupés et l'application demande de désactiver l'Audio Loopback. Sinon, les effets s'activent automatiquement. La seule intervention humaine restante est de jouer quelques notes, puis de se taire.

Les réglages techniques sont masqués dans **Connexion avancée** et ne servent qu'en cas d'ambiguïté (plusieurs entrées, plusieurs sorties). Une entrée de type microphone n'est jamais choisie automatiquement.

## Ce qui reste intact

- Aucun Bank Select ni Program Change n'est envoyé : la voix physique n'est jamais modifiée.
- En jeu réel, le son direct du piano n'est pas traité par le navigateur. Seul le retour USB réverbéré est ajouté, en wet-only, sans réinjection dry : aucune latence ajoutée sur le jeu.
- Les aigus ne peuvent pas être retirés du signal direct par une couche additive. Le Feutre agit donc sur le retour wet et, hors ligne, sur l'intégralité de la capture.
- Aucune note instrumentale générée : les mécaniques sont des bruits non hauteurs, les textures sont des grains de bruit, pas un synthétiseur.
- Aucun VSTi, aucun serveur, aucune dépendance.

## Moteur

- **MasterLive** (`master-live.js`) : contexte `interactive`, entrée USB, worklet de capture, filtre, réverbération convolutive wet-only, micros virtuels, limiteur, bus mécaniques indépendant. L'IR est régénérée avec anti-rebond quand la Résonance change.
- **Matière** (`matter.js`) : cinq échantillons de mécaniques (relâchements, pédales) et attaques fibreuses procédurales, pool de 24 voix.
- **Espace** (`spatial.js`) : profils de registres, HRTF 180°/360°, micros virtuels mid/side avec délai Haas court, rendu offline complet.
- **Démo** (`demo-piano.js`) : huit échantillons Ogg, rendu offline, même traitement que le piano réel.
- **Macros** (`macros.js`) : normalisation, paramètres acoustiques bornés, contrôleurs MIDI sûrs, visuel du O•°, enveloppe de lecture, compatibilité des anciennes prises.

Le traitement hors ligne est complet : filtre, shelves, wet, mécaniques, spatialisation, compresseur puis normalisation de crête. Le mastering reste automatique, avec un profil déduit du Feutre et de la Chaleur.

## Mécaniques et crédits

Cinq échantillons Ogg mono (environ 42 Ko) : mécaniques réelles Salamander Grand Piano, **CC BY 3.0** (et non CC0). Crédits dans [mechanics/SOURCES.md](mechanics/SOURCES.md). Les attaques feutrées et les grains procéduraux sont originaux.

## Tests

```
node tests/macros.test.mjs && node tests/midi.test.mjs && node tests/live.test.mjs && node tests/spatial.test.mjs && node tests/demo.test.mjs && node tests/matter.test.mjs
```

Les tests couvrent les bornes et la monotonicité des six macros, l'absence de sélection de voix, le graphe wet-only, les micros virtuels, la capture PCM, la démo autonome, les exports WAV/SMF et le cache PWA.

## Limites assumées

- La latence aller-retour n'est pas mesurée.
- Le test anti-larsen détecte un retour audible à sa fréquence de test, il ne garantit pas l'absence de toute boucle.
- Le routage audio dépend du navigateur et du piano (validé sur CLP-825, Chrome Android) ; en cas de doute, débrancher l'USB pour écouter sur le téléphone.
- La répartition binaurale est guidée par les registres MIDI, sans séparation exacte des notes.

## PWA

GitHub Pages, déployé depuis `main`. Cache `pianobasique-o-v7` : toute modification d'asset impose de changer ce nom pour rafraîchir les installations existantes. Les prises sont conservées dans IndexedDB ; les sessions enregistrées avec l'ancienne interface sont relues et converties en macros.
