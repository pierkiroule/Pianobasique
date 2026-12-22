# PianoBasique •°
Jouer. Enregistrer. Écouter. Masteriser.

Application statique monopage, sans dépendance, sans compte. Chrome HTTPS recommandé. Le moteur sonore réel est le piano numérique connecté. La démo autonome utilise une petite banque distincte.

## Flux
1. Relier le piano USB MIDI, conserver Local Control actif. Enregistrer la prise (5 minutes maximum). Aucun audio USB pendant le jeu. Retour MIDI uniquement si FX live activé. Dernière prise et réglages sauvegardés dans IndexedDB.
2. Régler les effets non destructifs : delay par notes MIDI, arpégiateur, harmonisation, vélocité, humanisation, réverbération CC91 (selon compatibilité du piano).
3. Configurer explicitement l'entrée USB audio du piano et sa sortie MIDI. Choisir Original ou Preview FX : la prise est rejouée sur le moteur matériel, le son est capturé en PCM via AudioWorklet, sans monitoring ni codec compressé. Garder l'onglet visible et ne pas jouer durant le rendu en temps réel. Le piano peut être audible physiquement durant cette opération.
4. La capture audio est arrêtée avant toute lecture de la preview. Écouter le WAV sur la sortie audio choisie. Aucun piano virtuel ni SoundFont.
5. Masteriser le WAV capturé hors ligne (EQ, compression douce, normalisation de crête et RMS). Export WAV 24 bits. Pas de mesure LUFS certifiée. Export MIDI original ou avec effets également disponible.

## FX live
Activer FX live avant de jouer (ou pendant la prise). Local Control ON : la voix native reste audible, seules les couches delay, harmonisation et arpège reviennent au piano sur le canal 2. Source clavier canal 1, réception ALL ou 1+2. Sélectionner la même voix CFX ou Bösendorfer sur le piano et dans le rack. La dynamique et la réverbération CC91 modulent les couches FX, pas le clavier natif. Le mode Dual n’est pas pris en charge en live ; le canal 2 reçu est ignoré lorsque le rack live est actif. Le bouton Couper les FX libère le canal 2 et annule les échos. Le rendu coupe automatiquement le live. Les réglages du rack sont verrouillés pendant la prise ; la preview FX recalcule les couches à partir du MIDI original, avec un timing potentiellement légèrement différent. Le MIDI original reste intact pour le jeu monocanal.

## Routage et limites
La capture est muette côté navigateur (gain zéro, aucune réinjection audio). Le loopback n'a pas à être modifié pour la phase MIDI. Le routage de lecture est géré par HTMLAudioElement avec sélection de sortie lorsque setSinkId est disponible. Android peut imposer sa route USB : sélectionner « Ce téléphone » dans les réglages média système si possible. Impossible de garantir cette route depuis une application Web seule. Aucun monitoring pendant la capture ; respecter les recommandations matérielles du constructeur. Les contrôleurs et timbres dépendent du piano. Le rendu USB est une capture stéréo, pas un rendu instantané. Le mode démo autonome charge une séquence MIDI et une banque échantillonnée dédiée, sans piano connecté.

## Tests et déploiement
node tests/midi.test.mjs ; GitHub Pages via Actions. Test physique Yamaha et Android à effectuer.

## Pédale + oscillateur
Activer FX live puis Morphing à la pédale centrale (CC66). Appui maintenu : variation progressive du niveau des couches FX sur le canal 2 (CC11), rebond automatique aux extrémités. Relâchement : niveau figé. Nouvel appui : inversion du sens. Durée d'un trajet 2–20 s, courbe linéaire ou progressive. Le piano natif reste audible ; il peut conserver sa fonction sostenuto physique selon ses réglages. La prise conserve les CC66 et l'état initial de l'oscillateur ; la preview FX recalcule l'automation avec les réglages choisis. Le mode FX fixes conserve le fonctionnement précédent. Compatibilité CC11/CC66 à vérifier sur l'instrument.

## Transport et arrêt
Stop preview arrête et rembobine la lecture, ou annule le rendu matériel en cours. Les messages MIDI ne sont programmés que 100 ms à l'avance ; l'arrêt vide la file et envoie les commandes de relâchement des pédales et d'arrêt des notes. La prise MIDI et la dernière preview terminée restent disponibles si un nouveau rendu est annulé. Stop master arrête la lecture ou ignore le résultat du mastering en cours (le calcul OfflineAudioContext peut finir en interne). Les deux lecteurs ne jouent pas simultanément, et la lecture est bloquée pendant une prise ou les FX live. Les tests simulent les commandes de transport ; le comportement réel du périphérique USB doit être testé sur le piano.

## Morphoses
Choisir une bulle : Piano nu, Feutré, Cinématique, Drone, Pluie, Océan, Vinyle nocturne ou Halo. Les chips combinent douceur, espace, échos, arpège, drone, pluie, océan, vinyle et halo. Activer FX live puis maintenir la pédale centrale pour faire évoluer le volume du canal FX ; la taille de la bulle suit la position de l’oscillateur. Les choix sont verrouillés pendant la prise pour un rendu reproductible. Les patines sont des événements MIDI déterministes dérivés des notes jouées, bornés en vélocité et en registre, avec une densité réglable. Pas de samples, bruitages ni synthèse audio ajoutée : le feutre, la pluie ou le vinyle sont des évocations musicales, non des reproductions acoustiques. Les textures et le rack restent sur le canal 2, le jeu natif sur le canal 1. Une preview sans geste de pédale ni état initial non nul utilise la morphose pleine. Les réglages experts restent accessibles sous le catalogue ; choisir une morphose ou modifier une caractéristique recalcule les réglages associés. Un changement de morphose efface le précédent rendu audio mais conserve la prise MIDI.


## Branche expérimentale MasterLive (PWA)
- Installer depuis Chrome si l'option est disponible. L'application mise en cache fonctionne hors connexion après une première visite. Les permissions MIDI/audio restent gérées par le navigateur.
- Connecter le MIDI, conserver Local Control ON. Configurer **Audio Loopback OFF** sur le Yamaha et réduire le volume avant le test. Aucune commande automatique non documentée n'est envoyée au piano.
- AutoScan audio propose une entrée dont le nom évoque USB/Yamaha, sinon demander la sélection explicite. Confirmer l'entrée USB (jamais le micro). Le signal audio natif doit être détecté en jouant quelques notes.
- Cocher Loopback OFF, lancer le test sans jouer, confirmer que le signal faible est entendu uniquement dans le piano. Ce test détecte une réinjection suffisamment forte à 997 Hz ; il ne certifie pas l'absence de toute boucle. La réverbération est initialement coupée, limitée en gain et utilise exclusivement une réponse impulsionnelle stéréo générée localement. Pas de VSTi, samples instrumentaux ni retour dry.
- L'analyse MIDI et le niveau audio modulent le gain et la couleur des résonances. Stéréo détectée par différence de canaux quand le piano sonne ; un résultat négatif n'établit pas à lui seul une transmission mono. La latence aller-retour n'est pas encore mesurée.
- Avec l'audio ouvert, Enregistrer stocke MIDI et PCM Float32 dans la mémoire vive (jusqu'à 5 min, limite de l'ancien moteur MIDI). Le WAV est exporté en 24 bits à la fréquence du contexte, sans prétendre certifier la résolution de la source. Une fois la prise terminée, couper l'audio avant d'écouter la preview ; le mastering existant reste utilisable. La piste PCM exclut le retour Wet Only si Loopback OFF est réel. La capture PCM live n'est pas encore persistée dans IndexedDB : exporter avant de quitter. Une interruption conserve le MIDI, mais peut perdre la capture PCM.
- Les changements de périphérique et la mise en arrière-plan coupent l'audio. En cas d'échec du test, utiliser le MIDI seul ou une capture sans retour.
- La réverbération live n'est pas reproduite à l'identique dans le master hors ligne. Le Studio dispose désormais d'un rendu binaural indépendant 180°/360°. Validation sur CLP-825/Chrome Android nécessaire.

Tests : `node tests/midi.test.mjs && node tests/live.test.mjs && node tests/spatial.test.mjs`.


## Orizons binauraux
- Avant AutoScan, sélectionner Enceintes (stéréo), Horizon 180° ou Sphère 360° (casque branché sur le piano). L'audio direct du Yamaha reste intact ; seules les réflexions synthétisées à partir de sa capture physique traversent les HRTF. Il faut couper l'audio avant de changer de mode et refaire le test anti-boucle.
- Enregistrer MIDI + PCM (ou générer la preview physique), puis choisir l'Orizon dans Mastering et appuyer sur **Révéler •°**. Le retour audio live est coupé avant le calcul hors ligne. Écouter au casque, éventuellement après déconnexion USB. Export WAV 24 bits stéréo.
- Le Studio préserve une ancre du signal natif et répartit six bandes fréquentielles sur un arc ou un cercle. Les enveloppes MIDI pondèrent les registres ; la réverbération binaurale ajoute de la profondeur et une queue de 2,3 secondes. Les positions HRTF sont génériques : la perception avant/arrière varie selon l'auditeur.
- Ce procédé ne sépare pas exactement les 88 notes et ne reconstruit pas la stéréo native perdue. Il ne faut pas le confondre avec des captures matérielles indépendantes par registre, qui permettraient une localisation plus précise.
- Tests logiciels du routage et des enveloppes disponibles ; écoute, compatibilité HRTF effective, coût CPU et latence USB à mesurer sur le téléphone. Aucun VSTi, aucune banque sonore instrumentale.


## Démo autonome
Le bouton Écouter la démo autonome génère la courte suite d'accords originale et lance une preview locale. Original / Preview FX appliquent les mêmes transformations MIDI qu'au piano réel. La preview FX (démo et capture physique) ajoute hors ligne une acoustique différenciée par morphose : chaleur, brillance, durée de salle et réverbération adaptative. Le Studio binaural reçoit le rendu avant cette acoustique pour éviter le doublage ; le master stéréo conserve la preview. Révéler produit un WAV binaural 180°/360°.

Huit échantillons Ogg originaux, issus d'une synthèse additive hors ligne (pas des enregistrements Yamaha), sont joués par buffers audio avec transposition, enveloppe, vélocité, pédale de sustain et CC11. Le moteur démo ne demande aucune permission MIDI/audio. Les échantillons sont décodés à la demande et mis en cache par la PWA pour l'écoute hors connexion après installation. Aucun service externe ni VSTi. Enregistrer sur le piano physique sélectionne à nouveau le moteur réel ; la démo est mémorisée comme telle pour éviter de rejouer accidentellement sur l'instrument.

### Morphoses expressives
Cinématique sur une première visite (les préférences existantes sont conservées). Chaque sélection démarre à 100 % ; la pédale centrale descend puis remonte et le relâchement fige le niveau. La démo lance directement les FX de la morphose sélectionnée. Immersion à 100 % par défaut, retour USB exclusivement réverbéré et borné à 0,26 de gain avant atténuation adaptative ; test anti-boucle toujours requis. Le rendu hors ligne peut être plus marqué que le live et réduit les attaques frontales en binaural à intensité élevée. Qualité subjective et gain de retour réel à vérifier sur le piano.
