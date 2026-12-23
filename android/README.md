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
| Acoustique | `audio/Dsp.kt` — réverbération FDN, filtres, limiteur, anti-larsen |
| Macros | `audio/Macros.kt` — mêmes champs que `acousticParams()` |
| Mécaniques | `audio/Mechanics.kt` — les Ogg de la PWA, décodés une fois |
| MIDI | `midi/MidiHub.kt` — API MIDI Android |

La WebView ne traite aucun échantillon audio. Elle affiche, et elle décide de la voix Yamaha :
le moteur ne touche jamais la sélection de voix.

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
