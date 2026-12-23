# Pianobasique — Native Lutherie Engine

Le Yamaha produit le son. Pianobasique sculpte le jeu. Ce document fixe ce qui est acquis, ce qui
vient d'être livré, ce qui doit disparaître et ce qui reste à confirmer sur un CLP-825 physique.

## 1. Audit : ce qui existait déjà

Rien n'a été réinventé. L'historique V11→V23 du `README.md` et le code donnaient déjà les réponses
suivantes, qui servent de base à la refonte.

| Acquis | Où c'est prouvé | Conséquence |
|---|---|---|
| Commandes Yamaha validées sur le piano | `README.md` § « MIDI Yamaha », `yamahaVoice()` et `YamahaLive` dans `macros.js` | Banque 108/0 (CFX) ou 108/6 (Bösendorfer), PC 0, CC122 Local OFF/ON, CC74 64→16, CC67, pédales 64/66/67. Ce sont les seuls messages autorisés. |
| Aucun SysEx | `index.html` `requestMIDIAccess({sysex:false})`, `native-bridge.js` `sysexEnabled:false` | Les précédentes campagnes SysEx n'ont laissé aucune adresse propriétaire validée. Le dépôt n'en contient aucune et n'en inventera pas. |
| VRM et Grand Expression Modeling préservés | aucune commande ne touche la voix ni les paramètres de résonance | Ils restent intacts parce qu'on n'y touche pas. On ne prétend pas piloter leurs paramètres internes. |
| Voix jamais modifiée par le moteur | `yamahaVoice()` n'est appelée qu'au démarrage, avec la voix choisie dans la vue | Le choix Bösendorfer/CFX reste une décision de l'utilisateur. |
| Pas de double déclenchement | Local OFF (CC122=0) + anti-écho de 4 ms dans `YamahaLive.accepts()` | Le clavier n'émet plus localement, et l'écho de nos propres trames est filtré. |
| Pas de note bloquée | `YamahaLive.notes` + `stop()` qui envoie les note-off, CC123/120 puis Local ON | Vérifié par `tests/macros.test.mjs`. |
| Active Sensing filtré | `d[0] >= 240` rejeté avant tout traitement | 0xFE, horloge et SysEx n'atteignent jamais le piano. |
| Studio et démo autonomes | `master-live.js`, `demo-piano.js`, `demo-samples/`, mastering WAV 24 bits | À préserver intégralement : ce sont les ressources acoustiques du hors-temps-réel. |
| Mécaniques réelles | `mechanics/*.ogg` Salamander Grand Piano, CC BY 3.0 | Banque conservée, jamais remplacée par du procédural. |

Les expérimentations « Acoustic Lab » ne sont pas conservées ailleurs que dans cet historique : le
dépôt ne contient ni dossier de mesures, ni script SysEx, ni relevé de paramètres propriétaires. La
seule conclusion exploitable est celle du README, déjà citée : le piano répond au MIDI standard
listé ci-dessus, pas aux adresses expérimentales.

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
- **Feutrage MIDI** : CC74 continu de 64 à 16, CC67 avec hystérésis (engagement à 62 %, relâchement
  à 50 %) pour qu'un balayage de macro ne fasse pas clignoter la pédale douce. Jamais de baisse de
  volume déguisée en feutre.
- **Pédales** : les valeurs intermédiaires de CC64 sont transmises telles quelles, donc la
  demi-pédale du piano reste intacte ; CC66 passe ; CC67 ne descend jamais sous le feutre demandé.
- **Hygiène des trames** : `accept()` ne laisse passer que des trames de trois octets sur le canal
  joué, dans la plage 21…108, et normalise `note-on 0` en note-off.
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
