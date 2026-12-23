# PianoBasique O•° — piano feutré

PWA pour le CLP-825 : le moteur sonore Yamaha produit le piano physique. Aucun VSTi en jeu live. Démo autonome disponible pour essayer l'application sans câble.

## Deux éditions, une seule interface

| | Web (PWA) | Android (APK) |
|---|---|---|
| Interface | `index.html` et ses modules | les mêmes fichiers, embarqués dans l'APK |
| MIDI | Web MIDI du navigateur | API MIDI Android, même logique Yamaha |
| Audio | WebAudio dans la page | moteur Kotlin (`AudioRecord` + `AudioTrack`), pas de WebView pour le son |
| URL | https://pierkiroule.github.io/Pianobasique/ | releases GitHub (`android-latest`) |

La version Web reste déployée telle quelle par GitHub Pages. Rien ne change dans l'interface :
mêmes réglages, mêmes macros, même flux de test anti-boucle. Le bouton **Télécharger
l'application Android** apparaît dans le pied de page uniquement quand une release contient un
APK. Voir [android/README.md](android/README.md) pour la compilation et l'installation.

## Jouer

1. Connecter le piano USB MIDI, puis choisir Bösendorfer (défaut) ou CFX Grand.
2. Ajuster Feutre (CC74 et CC67), Toucher (courbe de vélocité liée au Feutre), Chaleur, Mécaniques, Résonance, Relief stéréo et Intensité.
3. Facultatif : ouvrir Capture audio USB. Cela ne renvoie aucun signal audio par défaut.
4. Pour superposer au moteur Yamaha des réflexions stéréo et des textures, désactiver **Audio Loopback** sur le CLP, réduire le volume, jouer quelques notes, puis Activer les FX. Rester silencieux pendant le test, confirmer que le son de test a été entendu sur la sortie appropriée. En cas d'échec, les FX restent coupés. La protection surveille ensuite le signal (pic excessif, niveau soutenu sans notes récentes, analyse interrompue). Elle ne garantit pas la détection de toutes les boucles. Ne pas utiliser une entrée micro.
5. Les mécaniques sont des échantillons de relâchement et de pédale forte, plafonnés, désactivés par défaut. Importer facultativement une pluie réelle ou autre texture (WAV/MP3/Ogg, 90 s, 30 Mo max) dans Texture d'ambiance ; boucle lissée, niveau adaptatif. Le son reste local et n'est pas conservé après rechargement. Les FX doivent être activés pour les entendre en live.

Le retour audio live est wet-only : seule la réverbération du piano et les textures ajoutées sont diffusées ; le signal direct ne repasse jamais par la sortie du navigateur. Les réglages de Chaleur et Relief agissent sur les réflexions en live et le rendu complet hors ligne, pas sur le signal direct physique. Un test raté n'empêche pas le piano MIDI de fonctionner. Pour retrouver le clavier autonome, utiliser Retour clavier natif. En cas de câble débranché pendant Local OFF, reconnecter ou réactiver Local Control manuellement (DEMO/SONG + PIANO/VOICE + B3 sur le CLP-825).

## Capture et export

Enregistrer avec Capture audio USB ouverte pour conserver la performance PCM et les notes MIDI. Après Arrêter, laisser les résonances s'éteindre sans rejouer pendant 1,4 s. Sans audio disponible, la prise MIDI est conservée et peut être rejouée sur le Yamaha pour obtenir l'audio, sans monitoring. Le rendu utilise le réglage de feutre natif de la prise, sans un deuxième filtre de feutre ; les textures et le traitement audio peuvent être ajustés ensuite. Le rendu hors ligne est une reconstruction, pas une capture du mix audiblement entendu sur les enceintes.

La source PCM est diagnostiquée avant tout effet : mono/équilibre gauche-droite, corrélation, crêtes proches de la saturation. Une source non stéréo ou potentiellement saturée nécessite confirmation explicite pour exporter. Aucun panoramique artificiel ni binaural, ni retard Haas. Une seule chaîne de mastering stéréo (passe-haut 25 Hz, compression douce 1,35:1, gain commun aux canaux, maximum -1,5 dBFS en crête échantillon). L'export est le même master que l'écoute, WAV 24 bits à la fréquence de capture ; ce n'est pas une garantie de résolution matérielle 24 bits ou de true peak. Aucun mastering forcé en Intensité zéro.

## MIDI Yamaha

Banque 108/6 Bösendorfer ou 108/0 CFX, programme 1 (octet 0). CC122 Local OFF, CC74 de 64 à 16, CC67 automatique à feutre effectif 60 %, pédales 64/66/67 retransmises, CC122 Local ON lors du retour au clavier. Pas de CC10, aucune adresse SysEx expérimentale. Le toucher est paramétrable ; à 35 % on retrouve la courbe éprouvée. Le mode Clavier direct / effets USB est conservé sans messages de sélection de voix.

## Crédits et tests

Cinq échantillons Ogg mono de mécaniques réelles Salamander Grand Piano, CC BY 3.0 : [crédits](mechanics/SOURCES.md). Aucun bruit procédural d'attaque superposé.

```
node tests/macros.test.mjs && node tests/midi.test.mjs && node tests/live.test.mjs && node tests/spatial.test.mjs && node tests/demo.test.mjs && node tests/matter.test.mjs && node tests/native.test.mjs && node tests/android.test.mjs
gradle -p android :app:testDebugUnitTest
```

Tests logiciels du graphe, du MIDI, des diagnostics et des formats. Le comportement USB, la latence, l'anti-larsen et la qualité sonore doivent être confirmés sur le vrai clavier. GitHub Pages depuis main, cache PWA v11 ; anciennes prises MIDI compatibles.

## V12 — jeu créatif et spectre préservé

- Arpégiateur MIDI montée / descente / aller-retour, tempo partagé. Le clavier déclenche des notes finies sur la même voix Yamaha ; aucun canal additionnel. Relâcher les touches arrête le motif. Écho MIDI sur le jeu direct : deux répétitions décroissantes après relâchement, annulées en cas de collision avec une note jouée. Arpège et délai audio sont combinables. La prise MIDI contient les notes effectivement transmises ; elles ne sont pas transformées une deuxième fois en relecture.
- Delay audio : trois taps filtrés, sans rétroaction, wet-only, niveau plafonné, arrêt d'urgence commun au retour USB. Réverbération convolutive avec profils studio / naturel / salle (réponses synthétiques, pas mesures de salles).
- Voile feutré audio en plus du moteur : atténuation modérée des aigus et de la présence, pas de coupure brutale, traitement du direct uniquement au rendu hors ligne. Courbe de chaleur et filtre du piano démo moins agressifs ; compression mastering V11 conservée.
- Patine vinyle optionnelle : micro-craquements synthétiques très espacés et filtrés, indépendants du clavier, désactivés par défaut. Ce ne sont pas des mécaniques. La pluie reste importable. Les mécaniques réelles sont désormais filtrées séparément : passe-haut 105–130 Hz, réduction de 2,5 dB à 240 Hz, passe-bas 3,8 kHz, fondus de 22 ms. FFT des échantillons locaux (fenêtre Hann) : 49,6 à 96,6 % de l'énergie sous 150 Hz ; d'où la réduction des basses percussives.
- Les effets audio hors ligne sont reconstruits à partir de la capture USB sèche : placement exact de la patine et niveau wet live non reproduits strictement. Toujours vérifier la stéréo et l'anti-larsen sur le clavier physique.

Cache PWA v12. Le bouton de retour au clavier et les déconnexions annulent les événements MIDI différés.

## V13 — retour FX audible et diagnostic

Le retour réverbération/délai a un niveau indépendant (75 % par défaut), aussi utilisé au rendu. L'IR est calibrée en énergie explicitement (normalisation implicite du Convolver désactivée), les faders interviennent avant une protection commune moins écrasante, et l'écho a trois taps finis, sans signal direct ni feedback. Les mécaniques et textures partagent la protection et gardent leurs propres niveaux. La sortie finale est verrouillée à zéro jusqu'au test anti-boucle et coupée instantanément en cas de défaut, y compris pendant une prise.

La confirmation du son de test suspend parfois les messages Web Audio. Avant l'activation, le moteur attend de nouvelles mesures USB au lieu de déclarer les FX actifs alors que le watchdog vient de les couper. Les vumètres Entrée USB et Retour FX indiquent les niveaux calculés dans le navigateur, pas une mesure physique de l'enceinte. La sortie Yamaha est proposée automatiquement si Web Audio sait la sélectionner ; sur Android sans cette API, le routage dépend du système. Un changement de sortie impose un nouveau test.

Cache PWA v13. Test conseillé : préparation audio USB, jouer quelques notes, arrêt du jeu, activer les FX avec Audio Loopback OFF, puis délai 100 %, retour 75 % ; vérifier que les deux vumètres réagissent et écouter les trois répétitions. La puissance perçue et l'anti-larsen restent à confirmer sur le matériel.

## V14 — isolation de la sortie et textures autonomes

Le bouton **Tester la sortie audio** envoie deux sons courts sans demander de microphone ni réinjecter le signal du piano. Il interrompt une éventuelle capture avant le test. Entendre les sons sur le Clavinova, sur le téléphone ou nulle part permet d'isoler le routage indépendamment du DSP. Le contexte audio est aussi déverrouillé au clic, avant les permissions USB, avec une erreur explicite plutôt qu'une attente infinie si le navigateur bloque la reprise.

**Jouer les textures seules** ouvre une sortie autonome pour le fichier d'ambiance importé, le vinyle et les mécaniques MIDI. Ce mode n'a aucune entrée audio : il ne dépend pas du test de boucle et ne peut pas créer de boucle de retour USB dans l'application. Il est exclusif de la capture/FX USB ; la préparation des FX ferme la sortie autonome et passe à la chaîne qui combine les textures et le piano après le test anti-boucle. Le retour des vraies réverbération et répétitions audio demeure conditionné à une entrée USB réelle et une sortie vérifiée. Le délai MIDI fonctionne indépendamment. Les textures d'ambiance importées ont un gain maximal relevé de .16 à .38, avec ducking conservé. Pas de pluie embarquée ; importer un fichier.

Cache v14. Tests automatiques de l'ouverture et fermeture de la sortie sans microphone, du bip et des protections. Le routage Android/piano reste à vérifier avec les deux sons, sans extrapoler des tests logiciels.

## V15 — une ambiance, un dosage

Le panneau Ambiance est indépendant des FX MIDI/audio : choisir Sans ambiance, Pluie douce, Vinyle feutré ou Mon son. Écouter/Couper ne modifie pas le timbre Yamaha. Présence règle uniquement le lit sonore (50 % initialement). Les deux préréglages sont synthétisés, pas des enregistrements de terrain. Pour une texture réelle, importer un fichier audio (30 Mo maximum, 0,25 à 90 s) ; boucle fondue, niveau normalisé, sauvegarde locale IndexedDB, retrait explicite de l'import.

Le même bus filtré et la même loi de ducking alimentent la sortie autonome, le retour audio vérifié et le rendu. Le piano reste prioritaire ; le mode autonome n'ouvre aucun microphone. Pendant une prise avec ambiance autonome, le MIDI est conservé et le rendu recapture le Yamaha sans ambiance, puis ajoute celle-ci une seule fois. La capture/écoute USB et le confort d'écoute restent à valider sur le CLP-825 réel. Cache PWA v15.

## V16 — diffusion live indépendante

L'ambiance utilise le contexte de capture s'il existe, mais un bus de sortie autonome qui ne reçoit jamais le signal USB entrant. La coupure de sécurité du retour wet/délai reste obligatoire et ne coupe plus l'ambiance. Le test anti-boucle suspend temporairement l'ambiance. Sans capture, le moteur de sortie seul est conservé. Ducking borné à -6 dB même pendant un jeu dense ; niveau indépendant et indication dBFS du signal généré. La présence d'un signal dans le navigateur ne prouve pas sa diffusion par le Yamaha : vérifier les deux sons du test et la sortie audio système Android. En cas d'ambiance active, prise MIDI puis recapture à l'export, pour éviter de superposer deux fois la texture. Cache v16.

## V17 — parcours connexion, nuances, studio

Arpège par-dessus le jeu : chaque note originale conserve son attaque et sa durée ; l'arpège ajoute des octaves à 60 % de la vélocité, en évitant les notes physiques déjà tenues. Toucher agit même sans feutre, avec l'intensité comme bypass. L'import ne déclenche plus l'arrêt MIDI/audio lors du sélecteur Android ; les sons jusqu'à 50 Mo sont décodés, le silence initial écarté et une boucle de 90 s maximum est préparée. Une sortie suspendue demande un geste Écouter/Rétablir, sans fermer inutilement le contexte.

Connexion USB : réutilisation des périphériques connus, une seule demande d'entrée quand les labels sont déjà disponibles, événements devicechange temporisés sans fermeture sur une disparition momentanée de la liste de sorties. Coupure FX anti-boucle maintenue. Les prises audio vérifiées avec ambiance peuvent conserver le PCM direct ; si la capture échoue le MIDI reste disponible. Studio : Enregistrer → Préparer le master (relecture physique si MIDI seul) → Écouter / A-B → Exporter WAV 24 bits. Mise à niveau stéréo commune avant mixage, headroom, filtre infrasonique doux et mastering sans compresseur global ni stéréo artificielle. Pas de garantie de stéréo si la source USB est mono. Cache v17.

## V18 — Particules sensibles

L'arpégiateur est remplacé par un moteur MIDI génératif original : Halo (notes suspendues), Rosée (éclats courts et aigus), Rémanence (notes plus longues). Présence, densité, rémanence et liberté rythmique ajustables. Les notes générées utilisent uniquement des octaves des notes jouées, des vélocités modérées, des intervalles irréguliers et une densité qui baisse lors des phrases chargées. Le sustain nourrit le nuage ; une mémoire courte prolonge le geste après relâchement. Pas de note générée sur les touches physiquement tenues ni sur les notes mises en attente sous la pédale, polyphonie générée limitée. L'original reste intact ; les événements réellement envoyés au Yamaha sont conservés dans la prise MIDI et rejoués pour l'export. Moteur autonome sans USB audio ni échantillons propriétaires. Les réglages de l'ancien arpégiateur ne sont pas automatiquement convertis en activation des particules ; nouveau moteur désactivé au départ. Cache v18. Tests de simulation, non validation acoustique sur le CLP-825.

## V19 — Détection Web MIDI Android

Chaque tentative redemande un accès Web MIDI, sans SysEx, et attend jusqu'à trois secondes que les ports USB apparaissent. La sélection reconnaît le nom et le fabricant Yamaha. Les erreurs distinguent absence de périphérique, sortie manquante, choix de port ambigu et échec d'autorisation. Aucun changement des macros, des particules, du moteur audio ni du rendu de démo. Cache PWA v19. Tests simulés ; validation matérielle CLP-825/Android nécessaire.

## V20 — Compatibilité des API Android

Rétablit les wrappers des temporisateurs du moteur de particules pour éviter les appels natifs avec un récepteur invalide. Parcourt les maplike Web MIDI par forEach, ouvre explicitement les ports avant l'écoute et indique précisément l'étape en erreur lors de la connexion. Préserve les paramètres sonores et le mode démo. Cache v20. Validation matérielle Android/CLP-825 encore nécessaire.

## V21 — Mise à jour PWA fiable

Le worker précharge la nouvelle version sans réutiliser le cache HTTP, vérifie la version HTML, active immédiatement le cache complet et ne sert que son propre cache. L'application propose une actualisation explicite sans interrompre une prise ou un piano piloté. Les enregistrements IndexedDB sont conservés. Le mode hors connexion est conservé. Une ancienne page déjà ouverte doit être rechargée une fois après activation du worker.

## V23 — édition Android native

- Même interface, même code Web : l'APK embarque `index.html` et ses modules au moment de la compilation,
  avec `native-bridge.js` qui remplace seulement les transports. Aucun écran n'est redessiné.
- Le moteur audio est natif : `AudioRecord` (48 kHz, flottant, stéréo) sur l'entrée USB du piano,
  `AudioTrack` en mode basse latence vers la sortie choisie, filtre/réverbération/limiteur en Kotlin.
  La WebView n'intervient jamais dans le chemin du son.
- Rien n'est renvoyé en direct : seul le bus wet (réverbération, mécaniques réelles, textures) sort.
  Comme sur le Web, la sortie reste muette jusqu'au test anti-boucle.
- **La voix du piano n'est jamais modifiée par le moteur.** Le choix Bösendorfer / CFX reste celui de
  la vue, transmis tel quel par MIDI, comme dans la PWA.
- Sélection d'entrée : uniquement une entrée USB identifiée. Le microphone interne est refusé, et
  plusieurs entrées USB candidates ne sont jamais départagées en silence : l'application demande
  de choisir dans Connexion avancée.
- Anti-larsen : sonde 997 Hz de 260 ms puis mesure par Goertzel. Trois fenêtres consécutives
  seulement déclenchent une coupure ; un simple pic musical ne coupe plus le retour.
  La sortie est un limiteur transparent qui n'agit qu'au-dessus de -3 dBFS, plafond -0,7 dBFS.
- Débranchement USB : la capture s'arrête, la vue l'affiche, et la capture repart seule au rebranchement.
- Le rendu hors ligne d'une prise réutilise la même règle que sur le Web : rejeu MIDI par le piano,
  capture du retour USB en WAV flottant 32 bits, puis décodage pour l'export partagé.

Limites assumées : cette édition n'a pas encore été validée sur un CLP-825 physique ; l'import de
texture personnalisée reste réservé à la version Web ; le routage de sortie dépend d'Android et du
CLP. Miracast, Bluetooth et les interfaces Android Auto ne sont jamais utilisés comme entrée.

## V24 — Native Lutherie Engine

Le Yamaha produit le son, l'application sculpte le jeu. Cette étape livre le moteur MIDI ; la
suppression du retour audio wet est planifiée, module par module, dans [LUTHERIE.md](LUTHERIE.md).

- Nouveau module `lutherie.js`, partagé par le live, le rejeu d'une prise et le rendu hors ligne,
  donc sans divergence entre ce qu'on entend et ce qu'on exporte.
- Courbe de vélocité identique à la référence éprouvée à Toucher 35 %, puis équilibre des registres,
  micro-variations déterministes (±1,5 unité) et plancher à 1 : le pianissimo reste audible, le
  fortissimo reste à 127 sans feutre. Tous les macros à zéro rendent le jeu exactement tel quel.
- Le flux expressif du CLP-825 est préservé, dans l'ordre : accélération de touche (CC19), vélocité
  haute résolution (préfixe CC88 recomposé en 14 bits avec sa note), aftertouch polyphonique, pitch
  bend.
- Feutrage MIDI continu en CC74 avec hystérésis de la pédale douce, demi-pédale conservée, `note-on 0`
  normalisé en note-off, Active Sensing et notes hors clavier filtrés, notes bloquées impossibles.
- Une seule morphose Original → O•°, interpolée sur les 88 touches ; aucun preset supplémentaire.
- Le contrat MIDI ne change pas : aucune commande propriétaire, aucun SysEx.
- `yamaha-clp825-profile.json` centralise la cartographie du CLP-825 avec quatre statuts
  (`verified`, `read_only`, `untested`, `no_response`). Le moteur n'utilise automatiquement que
  `verified` : brillance (CC74) et pédale douce (CC67), mesurées sans effet en local, ne sont plus
  envoyées ; la réverbération (CC91) et le chorus (CC93) attendent un scan mesuré (`midi-scan.js`).
- Sans profil disponible, le moteur retombe sur les pédales seules : aucune dégradation du jeu.
- Cache PWA v24. `tests/lutherie.test.mjs` couvre les 88 touches et les 127 vélocités. La latence et
  le rendu du toucher restent à valider sur le CLP-825 physique.
