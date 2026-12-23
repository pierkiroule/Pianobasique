import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const has = path => existsSync(new URL('../' + path, import.meta.url));

// --- project shape -----------------------------------------------------------
for (const file of [
  'android/settings.gradle.kts',
  'android/build.gradle.kts',
  'android/app/build.gradle.kts',
  'android/app/src/main/AndroidManifest.xml',
  'android/app/src/main/java/dev/pianobasique/app/MainActivity.kt',
  'android/app/src/main/java/dev/pianobasique/app/PianoBridge.kt',
  'android/app/src/main/java/dev/pianobasique/app/audio/Engine.kt',
  'android/app/src/main/java/dev/pianobasique/app/audio/AudioDevices.kt',
  'android/app/src/main/java/dev/pianobasique/app/midi/MidiHub.kt',
  'android/app/src/main/java/dev/pianobasique/app/audio/Matter.kt',
  'android/app/src/main/java/dev/pianobasique/app/audio/ImpulseResponse.kt',
  'android/app/src/main/java/dev/pianobasique/app/audio/PartitionedConvolver.kt',
  'android/app/src/main/java/dev/pianobasique/app/audio/LiveChain.kt',
  'android/app/src/main/java/dev/pianobasique/app/audio/Fft.kt',
  'android/app/src/main/java/dev/pianobasique/app/audio/Wav.kt',
  '.github/workflows/android.yml'
]) {
  assert.ok(has(file), 'Fichier attendu : ' + file);
}

const app = read('android/app/build.gradle.kts');
assert.match(app, /namespace = "dev\.pianobasique\.app"/);
assert.match(app, /minSdk = 26/, 'AAudio et AudioTrack basse latence demandent API 26');
assert.match(app, /include\("index\.html", "\*\.js"/, 'Interface Web mutualisée dans l’APK');
assert.match(app, /signingConfigs/, 'Signature stable prévue');
assert.doesNotMatch(app, /com\.google\.oboe/, 'Aucune dépendance native inutile');

const manifest = read('android/app/src/main/AndroidManifest.xml');
assert.match(manifest, /android\.permission\.RECORD_AUDIO/);
assert.match(manifest, /android\.permission\.MODIFY_AUDIO_SETTINGS/);
assert.doesNotMatch(manifest, /BLUETOOTH_CONNECT/, 'Aucune permission Bluetooth demandée');

// --- native engine -----------------------------------------------------------
const engine = read('android/app/src/main/java/dev/pianobasique/app/audio/Engine.kt');
assert.match(engine, /AudioRecord\.Builder/, 'Capture audio native');
assert.match(engine, /AudioTrack\.Builder/, 'Lecture native, pas de WebView pour le moteur');
assert.doesNotMatch(engine, /WebView/, 'Le moteur audio ignore la WebView');
assert.match(engine, /ENCODING_PCM_FLOAT/, 'Capture flottante');
assert.match(engine, /PERFORMANCE_MODE_LOW_LATENCY/, 'AAudio / basse latence demandés');
assert.match(engine, /setPreferredDevice/, 'Entrée et sortie préférées imposées');
assert.match(engine, /CHANNEL_IN_STEREO/, 'Capture stéréo');
assert.match(engine, /routedDevice/, 'Le routage effectif est vérifié');
assert.match(engine, /aucun basculement silencieux/i, 'Un routage différent est refusé');
assert.match(engine, /isPianoCapture/, 'Seule une entrée USB de piano est acceptée');
assert.match(engine, /onDevicesChanged/, 'Reconnexion après débranchement');
assert.match(engine, /restored/, 'La reconnexion est signalée à la vue');
assert.match(engine, /V22Limiter|LiveChain/, 'Étage de sortie V22 branché');
assert.match(read('android/app/src/main/java/dev/pianobasique/app/audio/LiveChain.kt'), /FeedbackGuard/, 'Anti-larsen natif');
assert.match(engine, /guard\.(finish|reset|sustained)|guard =/, 'Le test anti-larsen reste piloté par le moteur');
assert.match(read('android/app/src/main/java/dev/pianobasique/app/audio/LiveChain.kt'), /wetGain/, 'Bus wet seul : aucun retour dry');
assert.doesNotMatch(engine, /\bwetGain\b/, 'Le moteur ne mélange pas le signal sec');

const devices = read('android/app/src/main/java/dev/pianobasique/app/audio/AudioDevices.kt');
assert.match(devices, /TYPE_BUILTIN_MIC/, 'Micro identifié pour être exclu');
assert.match(devices, /TYPE_USB_DEVICE/);
assert.match(devices, /isPianoCapture/);
assert.match(devices, /yamaha\|clavinova/, 'CLP-825 reconnu par son nom');

const dsp = read('android/app/src/main/java/dev/pianobasique/app/audio/Dsp.kt');
assert.match(dsp, /PROBE_HZ = 997\.0/, 'Sonde anti-larsen à 997 Hz');
assert.match(dsp, /consecutive >= 3/, 'Seul un retour soutenu est traité comme larsen');
assert.match(dsp, /class V22Limiter/, 'Compresseur et plafond V22');
assert.match(dsp, /tanh\(\(magnitude - \.78f\) \/ \.14f\)/, 'Courbe de plafond identique à la PWA');
assert.doesNotMatch(dsp, /class Reverb/, 'Aucune réverbération synthétique : la V22 est convolutive');
assert.doesNotMatch(dsp, /class StereoWidth/, 'Aucun élargisseur à retard de phase');
assert.doesNotMatch(dsp, /createOscillator/, 'Aucun piano virtuel');

const impulse = read('android/app/src/main/java/dev/pianobasique/app/audio/ImpulseResponse.kt');
assert.match(impulse, /1234567 \+ ch \* 937/, 'Même graine que makeImpulse (V22)');
assert.match(impulse, /exp\(-6\.9 \* i \/ n\)/, 'Même décroissance que la V22');
assert.match(impulse, /35f, \.26f/, 'Premières réflexions 35/57/89/127 ms');
assert.match(impulse, /127f, \.09f/, 'Quatre premières réflexions par canal');

const convolver = read('android/app/src/main/java/dev/pianobasique/app/audio/PartitionedConvolver.kt');
assert.match(convolver, /class PartitionedConvolver/, 'Convolution FFT partitionnée');
assert.match(convolver, /offset >= block|offset < block/, 'Partitions non uniformes, sans latence ajoutée');
assert.match(convolver, /headTaps/, 'Tête FIR directe pour les premiers échantillons');

const chain = read('android/app/src/main/java/dev/pianobasique/app/audio/LiveChain.kt');
assert.match(chain, /micDirect|micCross/, 'Matrice virtualMics après la convolution');
assert.match(chain, /DELAY_TAP_LEVELS/, 'Délai fini à trois répétitions');
assert.match(chain, /ambience\.process\(\)/, 'Ambiance hors du portail anti-larsen');

const midi = read('android/app/src/main/java/dev/pianobasique/app/midi/MidiHub.kt');
assert.match(midi, /android\.media\.midi\.MidiManager/, 'API MIDI Android');
assert.match(midi, /openInputPort|openOutputPort/, 'Ports MIDI ouverts');
assert.match(midi, /panic\(\)/, 'Tout est relâché proprement');
assert.doesNotMatch(midi, /ProgramChange|provideProgram/, 'La voix est décidée par la vue, jamais ici');

const macros = read('android/app/src/main/java/dev/pianobasique/app/audio/Macros.kt');
assert.match(macros, /acousticParams/, 'Mêmes définitions que la PWA');
assert.match(macros, /wetGain/);

const matter = read('android/app/src/main/java/dev/pianobasique/app/audio/Matter.kt');
assert.match(matter, /bank\.get\(name\)/, 'Échantillons réels chargés depuis la banque');
assert.match(read('android/app/src/main/java/dev/pianobasique/app/audio/SampleBank.kt'), /mechanics\/\$name\.ogg/, 'Mêmes Ogg que la PWA');
assert.match(matter, /pressed\[event\[1\]\] = event\[2\]/, 'Mémoire de vélocité par touche');
assert.match(matter, /recent\.size >= 3/, 'Plafond de densité identique au rendu Web');
assert.match(matter, /panGains|panLeft/, 'Panoramique stéréo des mécaniques');

// --- shared interface --------------------------------------------------------
const index = read('index.html');
assert.match(index, /<script src="native-bridge\.js"><\/script>/, 'Passerelle chargée avant la vue');
assert.match(index, /NATIVE\?new window\.NativeLive/, 'Moteur natif choisi sur Android');
assert.match(index, /new MasterLive/, 'Moteur WebAudio conservé sur le Web');
assert.match(index, /PianoAudio\.pickInput/, 'Sélection d’entrée déléguée à la règle partagée');
assert.match(index, /PianoCapture\(events,out/, 'Capture de rendu native branchée');
assert.match(index, /!NATIVE&&'serviceWorker' in navigator/, 'Pas de service worker dans l’APK');
assert.match(index, /id="android"[^>]*hidden/, 'Bouton Android masqué par défaut');
assert.match(index, /api\.github\.com\/repos\/pierkiroule\/Pianobasique\/releases/, 'APK cherché dans les releases');
assert.match(index, /if\(!NATIVE\)void findAndroidApk/, 'Bouton réservé à la version Web');
assert.match(index, /localStorage\.setItem\('apk'/, 'Une requête par jour, cache local');

const gradle = read('android/app/build.gradle.kts');
assert.match(gradle, /"\*\.json"/, 'Profil Yamaha embarqué dans l’APK');
const sw = read('sw.js');
assert.match(sw, /yamaha-clp825-profile\.json/, 'Profil Yamaha précaché');
assert.match(sw, /pianobasique-o-v24/, 'Cache PWA incrémenté');
assert.match(sw, /\.\/native-bridge\.js/, 'Passerelle mise en cache');
assert.match(index, /V24 · Tout reste local/, "Index et cache synchronisés");

const workflow = read('.github/workflows/android.yml');
assert.match(workflow, /assembleRelease/, 'APK de release compilé');
assert.match(workflow, /softprops\/action-gh-release@v2/, 'APK publié dans les releases');
assert.match(workflow, /ANDROID_KEYSTORE_BASE64/, 'Signature stable par secrets');
assert.match(workflow, /:app:test/, 'Tests unitaires exécutés');
assert.match(workflow, /permissions:/, 'Permissions explicites');

const pages = read('.github/workflows/pages.yml');
assert.match(pages, /native-bridge\.js/, 'La PWA déploie la passerelle');
assert.match(pages, /tests\/native\.test\.mjs/, 'Tests natifs dans la CI');

for (const file of ['README.md', 'android/README.md']) {
  const text = read(file);
  assert.match(text, /CLP-825/, file + ' documente le piano cible');
}
