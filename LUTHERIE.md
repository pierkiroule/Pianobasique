# Pianobasique — Native Lutherie Engine

Le Yamaha produit le son. Pianobasique sculpte le jeu. Ce document fixe ce qui est acquis, ce qui
vient d'être livré, ce qui doit disparaître et ce qui reste à confirmer sur un CLP-825 physique.

## 1. Cartographie MIDI du CLP-825 : le référentiel

La cartographie expérimentale (Acoustic Lab V1–V6, firmware 1.02) est désormais un fichier de
référence : `yamaha-clp825-profile.json`. Chaque commande y porte un statut, et le moteur n'utilise
automatiquement que `verified`.

| Statut | Signification | Utilisable par le moteur seul |
|---|---|---|
| `verified` | effet démontré sur l'instrument | oui |
| `read_only` | lecture confirmée, écriture non démontrée | non |
| `untested` | jamais testé | non |
| `no_response` | testé sans réponse ou sans effet observable | non |

### Ce qui est réellement pilotable aujourd'hui

| Commande | Statut | Conséquence sur le produit |
|---|---|---|
| CC0/CC32 banques, Program Change | `verified` | voix documentées (CFX 108/0/0, Bösendorfer 108/6/0, Pop Grand 108/1/1…) choisies par l'utilisateur |
| CC10 panoramique (64 → 40 → 64) | `verified` | contrôleur de timbre démontré, sert aussi de contrôle du scan |
| CC64 / CC66 pédales | `verified` | transmises avec leurs valeurs intermédiaires |
| CC74 brillance | `no_response` | **suspendu** : plus envoyé automatiquement |
| CC67 pédale douce | `no_response` | **suspendu** : plus envoyé automatiquement |
| CC7 volume, CC19 | `read_only` | lus, jamais écrits |
| CC91 réverbération, CC93 chorus | `untested` | jamais envoyés tant que le scan ne les a pas mesurés |
| CC71/72/73, CC1, CC11, RPN | `untested` | idem |
| CC120/121/123 | `untested`, non sondables | réservés au secours |
| SysEx VRM `02 02 00 01` | `read_only` | lecture positive, écriture non démontrée |
| SysEx brillance `0C 00 0B 01`, résonances, environnement | `no_response` | aucune injection |
| VRM, Grand Expression | non adressés | préservés parce qu'on n'y touche pas |

Deux conséquences assumées :

1. **Le feutrage ne passe plus par CC74/CC67.** Les tests V5 ne leur ont trouvé aucun effet sur le
   jeu local, et rien ne prouve encore qu'ils agissent sur les notes reçues. Le feutre audible est
   donc obtenu par la courbe de vélocité — notre propre sortie MIDI, toujours effective — et par la
   voix choisie par l'utilisateur. Le jour où un scan les valide, le moteur les reprend, sans
   changement de code.
2. **Le profil est la seule source de vérité.** `midi-profile.js` refuse un profil incohérent
   (statut inconnu, doublon, clavier autre que 21…108) et ne rend utilisables que les commandes
   `verified`.

### Le flux expressif : préservé, jamais transformé

La documentation du CLP-825 décrit trois informations expressives que le clavier produit et que le
moteur doit **transmettre intactes, dans l'ordre d'arrivée** :

| Information | Code | Traitement |
|---|---|---|
| Accélération de touche | CC19 | relayé tel quel |
| Vélocité haute résolution | CC88 + vélocité de la note | préfixe retenu puis réémis **une seule fois**, juste avant sa note |
| Aftertouch polyphonique | `An nn xx` | relayé tel quel, jamais fusionné en canal |
| Pitch bend | `En ll mm` | relayé tel quel |

Point délicat, désormais couvert : transformer la vélocité d'une note qui porte un préfixe CC88 en
ignorant ce préfixe détruit la résolution de l'instrument. La paire est donc lue en 14 bits
(`(préfixe << 7) | vélocité`), la courbe s'applique à cette valeur, puis la paire est recomposée et
émise dans le bon ordre. `tests/macros.test.mjs` vérifie l'ordre, l'unicité du préfixe et l'aftertouch.

Autre conséquence de l'audit : le filtrage des messages entrants était trop agressif. Il ne conserve
que les trames réellement destructrices (SysEx, Active Sensing, horloge, notes hors 21…108) et laisse
passer tout le flux du piano.

### Ce qu'un scan doit trancher

`midi-scan.js` sonde les commandes `untested` et `no_response` marquées `probeSafe`. Le protocole :

1. Local OFF, capture USB active, pièce silencieuse, casque sur le piano.
2. Le contrôle CC10 passe **en premier** : s'il ne produit aucune variation mesurable, la chaîne de
   mesure est fautive et le scan s'arrête sans condamner les autres commandes.
3. Pour chaque contrôleur : valeur par défaut, note de référence, puis valeur de test, note, puis
   restauration de la valeur par défaut.
4. Verdict sur trois mesures — centroïde spectral (±3 %), niveau (±1 dB), balance (±0,06). Un seul
   dépassement suffit à déclarer l'effet.
5. Le résultat met à jour le statut et l'évidence ; le fichier n'est modifié dans le dépôt qu'après
   une exécution sur le piano.

Aucun message de mode (CC120/121/123) n'est sondé, et aucun fragment SysEx n'est envoyé : ils ne
sont pas des messages complets certifiés.

### Où lancer le scan

Dans l'application, le bouton **Sonder les contrôleurs du piano** apparaît en mode Yamaha connecté,
sous les boutons de connexion. Il exige que les FX audio soient coupés : la mesure doit porter sur le
piano seul, pas sur un retour traité. Le scan joue une note par contrôleur, affiche une ligne de
résumé, puis un rapport JSON copiable à coller dans la conversation pour figer les statuts.

La capture est ouverte pour la durée du scan puis refermée : aucune écoute ne reste active.

### SysEx : ce qu'on prend de ConPianist, et ce qu'on ne prend pas

ConPianist (hugbug) a rétro-conçu le protocole Yamaha des CSP : `GET`, `SET`, `RESET`, `EVENTS`, avec
un contrôle fonctionnel du VRM, de la brillance, du couvercle virtuel, de l'accordage, des résonances
sympathiques et du key-off sampling. C'est une **référence de méthode**, pas une preuve de
compatibilité : la gamme CSP n'est pas la CLP-825.

Ce qui est repris : la démarche (lire avant d'écrire, restaurer après essai, journaliser les
réponses) et l'idée d'observer les messages émis quand on change un réglage au clavier — c'est
exactement ce que nos fragments `02 02 00 01` (VRM, lecture positive) laissent entrevoir.

Ce qui n'est pas repris : aucune adresse CSP n'est transposée au CLP-825. Les adresses candidates
restent `no_response` jusqu'à une mesure, et **aucun SysEx n'est envoyé par le moteur** : les
fragments connus ne sont pas des messages complets, il manque les octets de modèle et la somme de
contrôle. `profile.rules.sysEx` verrouille cette règle.

## 2. Ce qui est livré : `lutherie.js`

Un module pur, partagé par le live, le rejeu d'une prise et le rendu hors ligne, donc sans risque de
divergence entre ce qu'on entend et ce qu'on exporte.

- **Courbe de vélocité** : à Toucher 35 % et sans feutre, elle reproduit exactement la courbe
  éprouvée sur le CLP-825 (`velocity(20, {touch:.35}, 64) === 15`). Le feutre abaisse surtout les
  fortes et laisse le pianissimo audible ; le fortissimo reste à 127 quand aucun feutre n'est
  demandé. Vérifié sur les 88 touches et les 127 vélocités : monotonie stricte, bornes 1…127.
- **Équilibre des registres** : les graves gardent du corps, les aigus s'allègent, dans une marge de
  8 unités de vélocité — un équilibre de jeu, pas un traitement audible.
- **Micro-variations** : ±1,5 unité, déterministes (`jitter(note, index, graine)`), appliquées aux
  seules vélocités au-dessus de 8. Deux notes identiques ne sont plus des clones, et une même prise
  rejouée reste reproductible.
- **Feutrage** : la courbe de vélocité, seule voie toujours effective puisque CC74 et CC67 sont
  mesurés sans effet. Quand un scan les valide, `feltControls()` fournit les valeurs et le moteur les
  envoie (CC74 continu, CC67 avec hystérésis 62 % / 50 % pour qu'un balayage de macro ne fasse pas
  clignoter la pédale douce). Jamais de baisse de volume déguisée en feutre.
- **Pédales** : les valeurs intermédiaires de CC64 sont transmises telles quelles, donc la
  demi-pédale du piano reste intacte ; CC66 passe ; CC67 ne descend jamais sous le feutre demandé.
- **Passe-plat** : tous les macros à zéro rendent la vélocité exactement telle quelle. Le moteur ne
  touche au jeu que si on le lui demande.
- **Hygiène des trames** : `accept()` bloque ce qui est destructeur (SysEx, Active Sensing, horloge,
  notes hors 21…108, canaux étrangers) et laisse passer le reste : enveloppe d'expression, aftertouch
  polyphonique, pitch bend, contrôleurs de sculpture. `note-on 0` est normalisé en note-off.
- **Notes** : `Notes` garantit qu'un note-off ne part que pour une note réellement attaquée,
  qu'un retrigger ne duplique pas l'état, et que `panic()` vide notes et pédales.
- **Une seule morphose** : `MORPHOSE` décrit l'unique O•° de référence (feutre 72 %, toucher 52 %,
  corps, air et variation), et `morphose(position)` interpole linéairement de Original à O•° sur
  les 88 touches. Aucun preset supplémentaire.

### Branchement

`macros.js` importe le module : `nativeSettings()` lit le feutre par `feltControls()`,
`nativeVelocity()` et `nativePerformance()` appellent `velocity()`, et `YamahaLive` applique
`engineState()` aux macros de la vue. Le contrat MIDI est inchangé : mêmes trames, mêmes contrôleurs,
aucune nouvelle commande.

`tests/lutherie.test.mjs` couvre 88 touches, la monotonie, les bornes, le feutre, les variations,
la morphose, l'hystérésis, les pédales, le filtrage des trames et les notes bloquées.

## 3. Phase suivante : suppression du retour Wet live

Le chemin audio temps réel doit disparaître, pas être contourné. Plan ciblé, du plus sûr au plus
profond :

1. **Vue** : retirer les contrôles de retour audio (niveau de retour, test anti-boucle, vumètres FX)
   et les macros devenues sans objet en Live. Les réglages conservés pour le Studio restent dans
   l'onglet Studio.
2. **`native-bridge.js`** : ne plus exposer `PianoStart`/`PianoCapture` au chemin live ; garder la
   capture pour le Studio et le rendu.
3. **Kotlin** : supprimer `LiveChain`, `ImpulseResponse`, `PartitionedConvolver`, `Dsp` (hors
   fonctions réutilisées par le Studio) et le thread d'adaptation ; `Engine` se réduit à la capture
   et à la lecture d'échantillons de mécanique, sans retour du signal du piano.
4. **`master-live.js` / `spatial.js`** : conserver les fonctions pures utilisées par le rendu hors
   ligne et la démo ; supprimer les nœuds temps réel et le gating de boucle.
5. **Tests** : `live.test.mjs`, `spatial.test.mjs` et `v22.test.mjs` doivent continuer à couvrir le
   rendu hors ligne ; les tests du retour wet sont remplacés par un test explicite « aucun retour
   audio » et un test « pas de double déclenchement ».

Points de vigilance avant de toucher au code :

- le mode démo et le Studio ne doivent pas dépendre d'un nœud temps réel ;
- `native-bridge.js` est inerte sur le Web (`PianoNative` absent) : la PWA doit rester fonctionnelle ;
- une défaillance du moteur doit laisser le clavier autonome : Local ON garanti dans `stop()`.

## 4. Matrice de validation

| Critère | Automatisé | Physique (CLP-825) |
|---|---|---|
| 88 notes transmises | `lutherie.test.mjs` (plage, bornes) | à confirmer, note par note |
| CC non validés jamais envoyés | `macros.test.mjs`, `profile.test.mjs` | oui, à l'écoute |
| Aucune commande au-delà de `verified` | `profile.test.mjs` | oui |
| Scan : contrôle, verdicts, restauration | `profile.test.mjs` (piano simulé) | oui, exécution réelle |
| Note On/Off, polyphonie, notes bloquées | `lutherie.test.mjs`, `macros.test.mjs` | oui |
| Pédales 64/66/67 et demi-pédale | `lutherie.test.mjs` | oui, oreille |
| Active Sensing filtré | `lutherie.test.mjs` | non nécessaire |
| Absence de double déclenchement | `macros.test.mjs` (anti-écho) | oui, Local OFF |
| Absence de retour Wet | à écrire en phase 2 | oui |
| Latence MIDI | à instrumenter en phase 3 | oui, mesure |
| Paramètres Yamaha restaurés | `macros.test.mjs` (`stop()`, CC122) | oui, après débranchement |
| Transitions Original → Morphose | `lutherie.test.mjs` (monotonie) | oui, oreille |
| Équilibre des deux canaux | `live.test.mjs` | oui |
| Enregistrement et exports | `live.test.mjs`, `android.test.mjs` | oui |
| VRM / Grand Expression préservés | aucune commande envoyée | oui, écoute comparative |

## 5. Décisions attendues

1. **Sort du retour audio** : suppression complète (recommandé, conforme à la refonte) ou maintien
   d'un retour optionnel désactivé par défaut le temps de la validation ?
2. **Export MP3/MP4** : le dépôt ne produit aujourd'hui que du WAV 24 bits. Ajouter MP3/MP4 suppose
   un encodeur (MediaCodec natif sur Android, ou un encodeur JS côté Web). Faut-il passer par
   MediaCodec uniquement sur Android, et conserver le WAV sur le Web ?
3. **Mesure de latence** : instrumenter un aller-retour MIDI horodaté (note-on → note-off) est
   possible sans matériel supplémentaire ; la latence acoustique réelle, elle, demandera le piano.
