# PianoBasique O•° — édition Android

L'APK embarque exactement la même interface que la PWA. Seuls les transports changent : MIDI
Android au lieu de Web MIDI, moteur audio Kotlin au lieu de WebAudio. Aucun écran n'est
redessiné, aucun réglage n'est dupliqué.

## Ce qui tourne où

| Élément | Emplacement |
|---|---|
| Interface, macros, flux anti-boucle | `index.html` + modules, copiés dans les assets à la compilation |
| Pont vue ↔ natif | `native-bridge.js` (inactif sur le Web) |
| Capture USB | `audio/Engine.kt` — `AudioRecord`, 48 kHz flottant stéréo, `UNPROCESSED` |
| Lecture | `audio/Engine.kt` — `AudioTrack` `MODE_STREAM` + `PERFORMANCE_MODE_LOW_LATENCY` |
| Acoustique | `audio/LiveChain.kt` — chaîne V22 : filtres, convolution, micros virtuels, délai, limiteur |
| Réverbération | `audio/ImpulseResponse.kt` + `audio/PartitionedConvolver.kt` — la réponse de la V22, convoluée sans latence ajoutée |
| Macros | `audio/Macros.kt` — mêmes champs que `acousticParams()` |
| Mécaniques | `audio/Matter.kt` + `audio/SampleBank.kt` — les Ogg de la PWA, décodés une fois |
| MIDI | `midi/MidiHub.kt` — API MIDI Android |

La WebView ne traite aucun échantillon audio. Elle affiche, et elle décide de la voix Yamaha :
le moteur ne touche jamais la sélection de voix.

## Acoustique : la chaîne V22, portée telle quelle

La version native ne réinvente pas le son. Elle rejoue l'ordre exact de `master-live.js` :

```
entrée USB ─┬─ hp 100 ─ lp wetCut ─ lowshelf 180 ─ highshelf 6500 ─ convolution V22
            │      └ virtualMics 2×2 ─ gain wet ─ compresseur ─ plafond tanh ─ portail anti-larsen ─┐
            ├─ hp 180 ─ lp 4200 ─ délai fini (3 répétitions) ─────────────────────────────────────────┤
            ├─ mécaniques échantillonnées (rel28/52/76, pédale) ──────────────────────────────────────┤
            └─ ambiance générée (hors portail, hors délai) ──────────────────────────────────────────┴─ sortie
```

Points qui font la différence avec l'ancien moteur Kotlin — et avec un simple « wrapper WebView » :

- **Convolution stéréo au lieu d'une FDN.** `ImpulseResponse.kt` reproduit `makeImpulse()` : même
  générateur pseudo-aléatoire, même décroissance `exp(-6,9·t/T)`, mêmes réflexions à
  35/57/89/127 ms, même normalisation d'énergie. L'IR est calculée une fois par réglage
  (`seconds`), hors du thread audio.
- **Convolution FFT partitionnée sans latence.** `PartitionedConvolver.kt` garde une tête FIR
  directe de 64 échantillons, puis des partitions de 512 à 4096 échantillons : la sortie est
  échantillon-exacte face à une convolution directe, sans le moindre bloc de retard, et coûte
  ~22× moins que le temps réel sur JVM (mesuré par `ConvolverTest`).
- **Micros virtuels.** La matrice 2×2 (`direct = (1+w)/2`, `cross = (1−w)/2`, largeur bornée
  1…1,25) remplace l'élargisseur à retard de phase : l'image stéréo vient de la réverbération,
  pas d'un déphasage qui colorait le médium.
- **Gain staging adaptatif.** `Dynamics.fxLevels` et `Dynamics.ambienceGain` sont la copie des
  fonctions de `spatial.js` : wet ∝ 1/(1 + densité·0,032 + niveau·2), plafond 0,85, delay 0,8,
  ambiance atténuée à mesure que le jeu se densifie.
- **Compresseur + plafond doux.** `V22Limiter` applique le seuil −9 dB, ratio 8, genou 6 dB,
  attaque 3 ms, release 150 ms, puis la courbe `.78 + .14·tanh((x−.78)/.14)` de la PWA.
- **Mécaniques fidèles.** `Matter.kt` reprend `matterGains()` : rel28/rel52/rel76 selon la
  hauteur, release et pédale, mémoire de vélocité par touche, plafond 3 voix par famille,
  panoramique ±0,3.
- **Ambiance hors portail.** Comme dans la PWA, le lit sonore continue même quand le retour est
  coupé : il n'entre ni dans le délai ni dans l'anti-larsen.

### Écarts assumés

| Élément | V22 (WebAudio) | Android natif |
|---|---|---|
| Réverbération | ConvolverNode (FFT interne du navigateur) | Convolution partitionnée maison, échantillon-exacte |
| Compresseur | `DynamicsCompressorNode` (courbe interne) | Même seuil/ratio/genou/constantes, courbe soft-knee explicite |
| Bruit d'ambiance | généré à 24 kHz puis rééchantillonné | généré à la fréquence de sortie, mêmes filtres et même RMS cible |
| Délai | `DelayNode` à temps fractionnaire | ligne de retard à interpolation linéaire |

Aucun de ces écarts ne change le niveau, la réponse en fréquence ni le comportement du portail
au-delà de −40 dB. Les tests comparatifs (`V22ReferenceTest`) mesurent l'IR, la corrélation
stéréo, les niveaux wet/delay, la matrice des micros et la courbe du limiteur contre des valeurs
extraites des sources Web par `tests/v22-reference.mjs`.

## Compiler

```bash
export ANDROID_HOME=$HOME/Android/Sdk      # plateformes 35 + build-tools 35.0.0
gradle -p android :app:testDebugUnitTest   # tests du DSP, des macros et du routage
gradle -p android :app:assembleDebug       # APK de test
gradle -p android :app:assembleRelease     # APK signé si les secrets sont présents
```

Java 21 est requis. `gradle/actions/setup-gradle` installe Gradle 8.13 dans la CI, aucune
installation locale n'est donc nécessaire pour publier.

### Signature stable (nécessaire aux mises à jour)

Sans clé, l'APK est signé en debug et Android refusera la mise à jour par-dessus une version
précédente. Créer une clé, puis déclarer quatre secrets :

```bash
keytool -genkeypair -keystore release.jks -alias pianobasique \
  -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 release.jks   # → secret ANDROID_KEYSTORE_BASE64
```

Secrets : `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`,
`ANDROID_KEY_PASSWORD`.

## Publier et installer

À chaque push sur `main`, `.github/workflows/android.yml` compile, teste et met à jour la release
`android-latest`. Un tag `android-v1.0.0` crée une release versionnée. Le bouton du pied de page
Web pointe vers l'APK de la release la plus récente ; il reste masqué tant qu'aucun APK n'existe.

Installation : télécharger l'APK, autoriser l'installation depuis cette source, brancher le câble
USB du CLP-825, accorder le droit d'enregistrement audio, puis **Connecter mon piano**.

## Réglages Android utiles

- Autoriser la capture audio USB : sur certains téléphones, l'option développeur
  « Désactiver le routage audio USB » doit être activée pour que l'application voie l'entrée du
  piano. Sans cette entrée, l'application refuse la capture au lieu de basculer sur le micro.
- Audio Loopback du CLP sur OFF, comme sur le Web. Le test anti-boucle reste obligatoire.
- La sortie peut être la sortie système, un casque USB ou le clavier ; Android peut ignorer la
  préférence, l'application affiche alors la sortie réellement utilisée.

## Choix techniques

- Aucune dépendance ajoutée hors `androidx.webkit` (assets hors `file://`) et `androidx.core`
  (permission). Pas de bibliothèque audio tierce.
- Le rendu d'une prise rejoue le MIDI par le piano et capture le retour USB en WAV flottant
  32 bits, puis le décode pour l'export partagé : un seul code de mixage, deux transports.
- Le limiteur n'agit qu'au-dessus de -3 dBFS et plafonne à -0,7 dBFS : il protège sans colorer.
- La sonde anti-larsen est à 997 Hz, mesurée par Goertzel sur 50 ms ; trois fenêtres consécutives
  sont nécessaires, donc un pic musical isolé ne coupe pas le retour.

## État

Compilation et tests unitaires vérifiés en CI. Le comportement réel (latence, stéréo, anti-larsen,
niveau de la sonde) doit encore être mesuré sur un CLP-825 physique.
