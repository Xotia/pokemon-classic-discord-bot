# Mise à jour 3.11.0 — Les nuits de décembre

---

## Tout décembre, tout compte double

Du **1er au 25 décembre**, partout et pour tout le monde :

```
XP gagnée               ×2
Données de recherche    ×2
Chances de chromatique  ×2
```

Le bonus vaut dans toutes les zones, pour les captures comme pour les raids et le World Boss.

---

## /guess : le Pokémon mystère du jour

Chaque jour, un Pokémon mystère des **générations 1 à 3** se cache, le même pour tout le serveur. À vous de le trouver avec **`/guess pokemon:<nom>`**.

Chaque essai vous dit si vous brûlez : types, génération, habitat, couleur, stade d'évolution, et si le mystère est plus grand ou plus lourd que votre proposition. Les essais sont **publics** : ceux des autres vous aident aussi.

- Un essai toutes les **20 minutes** par joueur.
- Le **premier** qui trouve gagne **1 point** et met fin à la partie du jour. Un nouveau Pokémon arrive chaque matin à **7h**.
- **`/guess`** sans Pokémon affiche les essais du jour et le classement de l'évènement.

En cas d'égalité au classement, le premier arrivé à ce score passe devant.

---

## Le podium du 26 décembre

Le **26 décembre au matin**, le classement de `/guess` est figé et récompensé :

```
1er    capture ciblée légendaire chromatique + le titre « Maître du Guess 2026 »
2e     capture ciblée chromatique, jusqu'à mythique, au choix
3e     capture ciblée, jusqu'à mythique, au choix
Tous   5 000 données de recherche, pour au moins un /guess en décembre
```

Les captures ciblées du podium sont des **bons**, visibles dans **`/inventaire`**. Pour en utiliser un : **`/capture-cible bon:True`**, en choisissant la zone et la rareté. C'est gratuit, et le bon n'est consommé que si la capture a bien lieu.

Après Noël, `/guess` continue, pour le plaisir : il ne rapporte plus de points.

---

## Les Zarbi sont de retour

Depuis toujours, vous possédez le Zarbi **A**. Mais il n'est pas seul.

Du 1er au 25 décembre, une nouvelle forme de Zarbi se réveille chaque jour dans les **Ruines archéologiques**. Une fois par jour, une capture dans les Ruines vous en fait croiser un, et sa lettre rejoint votre collection.

Si les Ruines ne sont pas encore ouvertes sur votre serveur, elles restent scellées, mais un Zarbi parvient tout de même à se faufiler entre les pierres, une fois par jour.

Retrouvez vos lettres dans **`/inventaire`**. Après Noël, les Zarbi continueront de se montrer dans les Ruines.

---

## Un vieux journal

Un chercheur est passé par ici avant vous. Il a laissé derrière lui un journal, et ses pages se sont éparpillées.

Ouvrez **`/journal`** pour lire celles que votre serveur a déjà retrouvées. Les autres attendent quelque part. Ceux qui les ramènent en seront récompensés.

---

## Des raids à la mesure de votre serveur

La difficulté des raids ne se tire plus au hasard : elle s'adapte désormais à **chaque serveur**.

- Elle tient compte du nombre de dresseurs qui participent d'habitude, et de la force de vos équipes lors des derniers raids.
- Vous gagnez souvent ? Les boss deviennent plus coriaces. Vous perdez ? Ils se calment un peu.
- Les raids dans une **nouvelle zone** restent un peu plus abordables.
- La difficulté s'affiche maintenant sous la forme **×2** à **×8**.

Les raids d'évènement gardent leur difficulté fixe.

---

## Corrections et coulisses

- `/pokedex` affiche désormais les titres gagnés pendant les évènements.

---

---

# Mise à jour 3.10.0 — La nuit du Manoir

---

## Le Manoir hanté ouvre ses portes, une seule nuit

Le **31 octobre**, de minuit à 23h59, une nouvelle zone apparaît : le **Manoir hanté**. Le lendemain, elle aura disparu.

Pour y entrer : **`/capture zone:Manoir hanté`**.

Dans le Manoir, et seulement là :

```
Cooldown de capture     divisé par deux
XP gagnée               ×2
Chances de chromatique  ×3
```

Des Pokémon spectres et ténèbres y rôdent, mais pas seulement : des Pokémon venus d'autres régions s'y sont glissés, et vous ne les croiserez nulle part ailleurs ce jour-là. Un légendaire hanterait même les couloirs.

Certains Pokémon ont aussi revêtu leur costume d'Halloween pour la journée. Ouvrez l'œil.

---

## Des citrouilles à ramasser

Chaque capture dans le Manoir a une chance de vous faire trouver une **citrouille** 🎃. Retrouvez-les avec **`/inventaire`**.

---

## Le concours de capture

Toute la journée, chaque capture dans le Manoir rapporte des points, d'autant plus que le Pokémon est rare. Chaque citrouille rapporte **3 points** de plus.

Suivez votre score et le classement de votre serveur avec **`/concours`**. À la fin de la nuit, le meilleur dresseur de chaque serveur gagne une **capture ciblée mythique** dans la zone de son choix. En cas d'égalité, tous les premiers gagnent.

Les captures ciblées ne comptent pas pour le concours.

---

## Un World Boss et un raid d'un soir

Le 31 octobre, de **18h à 23h**, un World Boss sortira du Manoir. Inscrivez-vous avec **`/world-boss`**.

Le raid du jour, lui aussi, sera différent de d'habitude : quelque chose de bien plus sombre vous attend au créneau habituel. Inscrivez-vous avec **`/raid`**.

---

## Capture ciblée : choisissez votre cible, et payez moins

**`/capture-cible`** a une nouvelle option, **`deja_capture`**, et devient moins chère :

```
deja_capture: true    un Pokémon déjà capturé     coût ÷2
(sans l'option)       n'importe lequel            coût ÷1,5
deja_capture: false   un Pokémon jamais capturé   plein tarif
```

Par exemple, une capture ciblée mythique coûte désormais 50 000 données pour un Pokémon que vous avez déjà, 66 667 sans préciser, et 100 000 pour être sûr d'en obtenir un nouveau.

S'il n'y a aucun Pokémon qui correspond à votre choix dans cette rareté et cette zone, la capture est annulée et vos données de recherche ne sont pas dépensées.

---

## Corrections

- Les sprites de Florizarre, Tortank, Gorythmic et Pyrobut Gigamax s'affichent de nouveau dans les annonces de World Boss.
- Registeel a déménagé.

---

---

# Mise à jour 3.9.2 — En coulisses

---

## Un meilleur outil pour équilibrer les zones

L'outil qui simule des milliers de captures pour régler les zones affiche maintenant le classement complet des Pokémon rencontrés, et plus seulement les plus fréquents. Les Pokémon les plus rares d'une zone sont désormais visibles dans les simulations, ce qui aide à régler leurs chances d'apparition.

Rien ne change en jeu pour cette version.

---

---

# Mise à jour 3.9.1 — Petite maintenance

---

## Des données toujours à jour

Le fichier qui regroupe toutes les fiches des Pokémon est maintenant reconstruit à chaque mise à jour du bot. Quand un Pokémon change de zone, de rareté ou de stats, l'information suit sans intervention manuelle.

Rien ne change de votre côté : vos captures, votre XP et vos données de recherche ne bougent pas.

---

---

# Mise à jour 3.9.0 — La rareté paie

---

## Plus un Pokémon est rare, plus il rapporte

Jusqu'ici, l'XP d'une capture dépendait seulement des PV du Pokémon : un légendaire durement trouvé pouvait rapporter moins qu'un Pokémon courant bien costaud.

C'est fini. L'XP gagnée est maintenant **multipliée selon la rareté** :

```
Commun                ×1
Peu commun            ×1,15
Rare                  ×1,4
Très rare             ×1,75
Épique                ×2,5
Ultra-Rare            ×3,25
Mythique              ×4,75
Légendaire            ×7,5
Légendaire itinérant  ×9
Inconnu               ×6
```

Le bonus shiny (×10) et le bonus de l'évènement météorite s'ajoutent par-dessus, comme avant.

---

## Vos données de recherche aussi

Chaque point d'XP gagné reste aussi un point de données de recherche. Les captures rares remplissent donc plus vite votre réserve pour les **`/capture-cible`**.

Le bonus s'applique aussi aux captures ciblées elles-mêmes : viser un Pokémon rare vous rembourse une partie de l'effort.

Les récompenses de raid et de world boss ne changent pas.

---

## Les légendaires itinérants se font un peu plus discrets

Raikou, Entei, Suicune, Latias, Latios et Mew apparaissent un tout petit peu moins souvent. En échange, chacun rapporte désormais gros.

---

## Des Pokémon ont déménagé

Quelques Pokémon de Hoenn ont changé d'habitat, dont Regirock, Registeel, Latias et Latios. À vous de retrouver où ils se cachent désormais !

---

---

# Mise à jour 3.8.0 — Le boost quotidien

---

## Votre première capture du jour est boostée

Chaque jour, votre **première `/capture`** profite des mêmes chances de rareté qu'une pity : les Pokémon rares, épiques et au-delà sortent bien plus souvent.

Pas besoin d'y penser : le boost s'applique tout seul, et le message de capture vous le signale avec une ligne 🌅 **Boost quotidien**.

Le boost revient chaque nuit à **minuit, heure de Paris**.

---

## Et votre pity dans tout ça ?

Elle ne perd rien. La capture boostée du matin ne fait pas avancer votre compteur de pity, et si votre pity était prête, elle vous attend pour la capture suivante : deux captures boostées d'affilée.

Si le boost vous fait tomber un Pokémon très rare ou mieux, le compteur repart à zéro, comme toujours.

---

## Où voir votre boost

**`/pity`** vous dit maintenant si votre boost du jour est encore disponible ou déjà utilisé.

Si la zone choisie ne donne aucun Pokémon, le boost n'est pas consommé : il reste là pour votre prochaine tentative.

---

---

# Mise à jour 3.7.2 — Toutes vos zones d'un coup d'oeil

---

## `/zone-progression` sans rien taper

Jusqu'ici la commande demandait une zone, et il fallait la relancer six fois pour savoir où vous en étiez partout.

Lancez maintenant **`/zone-progression` sans argument** : vous obtenez la liste complète de vos zones, région par région, avec pour chacune sa barre et son pourcentage.

```
Kanto
██░░░░░░░░  18.2 %  Route bucolique (4/22)
█████░░░░░  50 %    Chemin escarpé (7/14)

Johto
██████████  100 %   Colline florale (17/17) 🏆
```

En bas du message : le nombre de zones terminées et la moyenne de vos zones.

L'ancien affichage n'a pas bougé. **`/zone-progression zone:<votre zone>`** donne toujours la fiche détaillée, avec vos shinys et ce qu'il vous reste à trouver. La vue d'ensemble sert à repérer où aller, la fiche à préparer la chasse.

---

## Pourquoi pas un pourcentage global ?

Parce qu'il serait faux. Beaucoup de Pokémon vivent dans plusieurs zones : un total qui additionne toutes les zones les compte plusieurs fois. Le message affiche donc ce qui a du sens — vos zones terminées, et la moyenne de vos avancements — et rien qui prétende résumer votre Pokédex en un seul chiffre.

---

## Rien d'autre ne change

Seules les zones débloquées sur votre serveur apparaissent, comme avant, et la zone d'événement s'ajoute à la liste tant que l'événement est en cours. Les captures comptées restent celles de la saison en cours.

---

---

# Mise à jour 3.7.1 — La progression de zone compte enfin la bonne saison

---

## `/zone-progression` affichait un pourcentage trop généreux

La commande comptait **toutes** vos captures, y compris celles des saisons précédentes. Une zone pouvait afficher 60 % alors que vous n'y aviez rien attrapé depuis le début de la saison en cours.

C'est incohérent avec le reste du jeu : les raids et le world boss n'acceptent que les Pokémon capturés dans la saison en cours, le Pokédex les marque d'un 🎯. Seule la progression de zone regardait plus loin en arrière.

C'est corrigé. **Seules les captures de la saison en cours comptent**, et le libellé le dit : « Capturés cette saison ». Votre pourcentage va donc baisser sur les zones que vous aviez terminées lors d'une saison passée — il ne s'agit pas d'une perte, mais du chiffre réel de la saison.

---

## Rien d'autre ne change

Le calcul reste local à la zone : un Pokémon présent dans plusieurs zones compte dans chacune, les pourcentages ne s'additionnent toujours pas. Aucune capture n'est effacée, aucune commande ne change de syntaxe.

---

---

# Mise à jour 3.7.0 — Les portails s'ouvrent

---

## Une créature, tous les centres, une seule équipe

Un raid, vous le défendez chez vous. Un **world boss**, non.

Chaque dimanche, un portail s'ouvre au-dessus de tous les centres de recherche en même temps. On ne le défend pas : on le **franchit**. De l'autre côté, les portails débouchent tous au même endroit — une dimension parallèle où les centres du monde entier se rejoignent, et où attend une créature de masse démesurée : une forme **Gigamax**.

Pourquoi aller la chercher plutôt que l'attendre ? Parce qu'un portail se traverse dans les deux sens. Si elle le franchit avant d'avoir été vaincue, elle ne débarque pas au-dessus d'un centre : elle débarque au-dessus de **tous**, et aucun n'a de quoi encaisser une masse pareille. Le combat se fait de l'autre côté pour qu'il n'ait jamais lieu de celui-ci.

Un dresseur qui franchit le portail depuis son centre apparaît sur les écrans de tous les autres : il est arrivé au même endroit qu'eux. Pas de classement entre centres — une seule équipe, un seul combat, un seul résultat, le même pour tout le monde.

---

## Le rythme

**Dimanche 12h00** — le portail s'ouvre, la créature est identifiée, l'engagement est ouvert partout.
**Jusqu'à 20h00** — vous pouvez engager un Pokémon, ou changer d'avis.
**Dimanche 20h00** — le portail se ferme et le combat se joue de l'autre côté. Le résultat tombe partout en même temps.

---

## S'engager

```
 /world-boss <pokemon> [type]      franchir le portail avec un Pokémon
 /world-boss-squad                 voir la créature et l'équipe déjà engagée
```

Un dresseur, un Pokémon, capturé dans la saison en cours comme pour les raids. Vous pouvez changer votre engagement jusqu'à 20h00, le dernier compte.

Attention à un point : **l'unicité porte sur votre compte, pas sur le centre**. Si vous vous engagez depuis un second centre, votre nouvel engagement remplace le premier, il ne s'y ajoute pas.

`/world-boss-squad` affiche la ligne **entière**, dresseurs des autres centres compris. Regardez-la avant de choisir : c'est le seul moyen de savoir ce qui manque encore.

---

## En cas de victoire

Un world boss ne se capture pas. Ce n'est pas une prise, c'est une menace qui cesse d'exister.

En revanche, une créature de cette masse laisse derrière elle une quantité de relevés **sans commune mesure avec un raid**. Chaque dresseur engagé reçoit de l'**expérience** et des **données de recherche** à la hauteur de ce qui a été vaincu, sur son centre d'origine. Une victoire de dimanche pèse plusieurs semaines de captures.

Les dresseurs restés de ce côté-ci ne reçoivent rien.

---

## Vous n'avez plus à deviner

Jusqu'ici, un raid se jouait à l'aveugle. Vous engagiez un Pokémon, vous
attendiez la clôture, et vous appreniez à ce moment-là que la défense de
l'équipe manquait de trente points. Trente points qu'un seul renfort aurait
comblés — si quelqu'un avait pu les voir à temps.

Le centre de recherche a reconstitué le calcul exact qui décide de l'issue d'un
raid, et il vous l'ouvre. **Le simulateur de raid du centre de recherche est en
ligne.**

**Accès : https://xotia.github.io/pokemon-classic-discord-bot/**

---

## Ce qu'il fait

Vous saisissez la créature du raid, son niveau de menace, et les Pokémon déjà
engagés. Le simulateur rejoue le combat et vous rend le verdict — le vrai, celui
qui tombera à la clôture.

Surtout, il vous dit **pourquoi**. Un raid ne se joue pas en points de vie, il
se joue sur **cinq axes** : vos attaques contre ses défenses, vos défenses
contre ses attaques, et la vitesse face à la vitesse. Les stats de toute
l'équipe sont additionnées, puis comparées axe par axe.

**Il faut dépasser la créature sur les cinq à la fois.** Un seul axe à égalité
suffit à faire échouer le raid, quelle que soit votre avance sur les autres.
C'est la règle qui a coûté le plus de raids, et c'est celle que le simulateur
vous montre en clair : il affiche l'écart sur chaque axe et nomme ceux qui
manquent.

Un bouton « Voir le calcul » détaille tout, ligne par ligne : les stats de la
créature multipliées par sa menace, et l'apport de chaque défenseur, efficacités
de type comprises.

---

## À quoi ça sert concrètement

Avant la clôture des inscriptions, vous pouvez enfin répondre à des questions
qui restaient sans réponse :

- **Est-ce que l'équipe actuelle passe ?** Saisissez les inscrits, vous avez le
  verdict.
- **Qu'est-ce qui manque ?** Le simulateur nomme les axes en déficit.
- **Un dresseur de plus suffirait-il ?** Ajoutez-le et regardez l'écart bouger.
- **Faut-il changer de type d'attaque ?** Le type se choisit pour chaque
  Pokémon, l'effet est immédiat.

De quoi organiser une composition à plusieurs plutôt que de croiser les doigts.

---

## Ce qu'il ne fait pas

Le simulateur **ne connaît pas le raid en cours**. Il ne sait pas quelle
créature est apparue chez vous ni qui s'est déjà inscrit : c'est vous qui
saisissez la composition. Une équipe saisie de travers donne une projection de
travers.

En revanche, le calcul, lui, est le vrai : c'est le moteur de combat du bot,
à l'identique. Une composition qui gagne dans le simulateur gagne dans le raid.

---

## Aussi dans cette mise à jour

- **`/zone-progression <zone>`** — pour la zone de votre choix, votre nombre de
  Pokémon différents capturés sur le total présent, le pourcentage, ce qu'il
  vous reste à trouver et vos shinys. Un Pokémon présent dans plusieurs zones
  compte dans chacune : les pourcentages de deux zones ne s'additionnent pas.
- **`/get-pokemon-info` connaît les Gigamax.** Tapez le nom d'un world boss et
  vous obtenez sa fiche : lore, portail, types, faiblesses et résistances. Pas
  de statistiques — celles d'un Gigamax dépendent du portail tiré le dimanche.
- Le simulateur est utilisable au téléphone, ce qui est probablement là que vous
  le consulterez en pleine négociation d'équipe sur Discord.
- Les types s'affichent sous leur nom français partout dans l'outil.

---

## Rien ne change pour le reste

Les raids quotidiens, les captures, le Pokédex et les classements continuent exactement comme avant. Le world boss s'ajoute, il ne remplace rien.

---

---

# Mise à jour 3.6.0 — Les raids d'exploration repartent de l'avant

---

## Johto ne bloque plus la découverte de nouvelles zones

Toutes les zones de **Johto** sont débloquées depuis un moment. Le problème : quand le raid du jour tirait Johto, il n'avait plus rien à ouvrir — et l'occasion d'explorer une nouvelle zone était perdue pour la journée, sans que personne ne le voie.

Le tirage a été revu. Le raid décide maintenant **d'abord** s'il part à la découverte d'une nouvelle zone, **ensuite** dans quelle région. Une région déjà entièrement explorée ne peut donc plus consommer une expédition à sa place.

Concrètement : les raids de déblocage retrouvent leur fréquence normale, et Kanto comme Hoenn avancent au rythme prévu. Le jour où ces deux régions seront terminées à leur tour, le mécanisme tiendra tout seul.

---

## Rien ne change pour vous

Aucune action de votre côté, aucun changement dans la façon de s'inscrire ou de combattre. Les raids sur les zones déjà connues continuent exactement comme avant.

---

---

# Mise à jour 3.5.3 — Les raids se jouent enfin comme un combat

---

## Vos attaques visent maintenant ses défenses

Jusqu'ici, un raid comparait chaque statistique à son équivalent chez le Pokémon enragé : votre Attaque contre son Attaque, votre Défense contre sa Défense. Autrement dit, face à un boss en béton armé, il fallait vous-mêmes vous fabriquer une armure en béton armé pour espérer le battre.

Ce n'est plus le cas. Désormais :

- Votre **Attaque** et votre **Attaque Spé.** affrontent sa **Défense** et sa **Défense Spé.** — vous devez percer sa garde.
- Votre **Défense** et votre **Défense Spé.** affrontent son **Attaque** et son **Attaque Spé.** — vous devez encaisser ses coups.
- La **Vitesse** reste face à la Vitesse, c'est la seule course directe.

---

## Ce que ça change pour vos équipes

La difficulté globale des raids ne bouge pas : il ne faut ni plus ni moins de participants qu'avant. En revanche, **le profil du Pokémon enragé compte enfin**.

Un boss qui frappe fort mais encaisse mal devient dur à supporter et facile à percer : montez la Défense de l'équipe et son Attaque suffira. À l'inverse, un mur défensif se prend au contraire par la puissance offensive. Choisir qui inscrire au raid en regardant les stats du boss devient une vraie décision.

Et comme avant, le type d'attaque que vous choisissez reste décisif : il pèse directement sur votre capacité à percer sa défense.

---

## Séléroc rôde dans le Cratère de météorite

**Séléroc** peut désormais être rencontré dans le **Cratère de météorite**, en plus de ses zones habituelles.

---

---

# Mise à jour 3.5.2 — Correctif capture

---

## Plus d'erreur sur `/capture` sans argument

Depuis l'ouverture de la Gen 3, un `/capture` lancé sans préciser de génération pouvait tomber sur **Hoenn** alors qu'aucune zone de cette région n'est encore débloquée — et renvoyait une erreur au lieu d'un Pokémon.

Le tirage aléatoire ne pioche désormais que parmi les générations dont au moins une zone est débloquée. Hoenn rejoindra automatiquement le tirage dès le déblocage de sa première zone.

Si vous choisissez explicitement une génération dont aucune zone n'est ouverte, un message clair vous l'indique.

---

---

# Mise à jour 3.5.1 — Correctifs & données de recherche

---

## Les légendaires ne s'attaquent plus aux raids

Les Pokémon **Légendaires** et **Légendaires itinérants** ne peuvent plus apparaître comme Pokémon enragé lors d'un raid. Ils restaient capturables et rencontrables dans les zones, mais leur présence comme boss de raid n'était pas intentionnelle.

---

## Données de recherche visibles partout

Les gains en **données de recherche** sont maintenant affichés explicitement :

- À chaque capture, le footer indique `+N données de recherche` en plus du gain XP.
- En cas de victoire en raid, les récompenses listent également le gain en données de recherche pour chaque participant.

---

## Zone Gen 3 — Jungle luxuriante

La zone **Jungle** de la Gen 3 a été renommée en **Jungle luxuriante**. Les Pokémon qui y habitaient ne sont pas affectés.

---

---

# Mise à jour 3.5.0 — Hoenn, Données de Recherche & surprises à venir

---

## Génération 3 — Hoenn disponible

135 nouveaux Pokémon de la région Hoenn (Poussifeu, Gobou, Arcko et leurs évolutions) sont désormais capturables via `/capture` et en raid. Un nouveau choix **Hoenn (Génération 3)** est disponible dans le menu déroulant de `/capture`. (Fonctionnera pas temps qu'on a pas débloqué de zone de la génération 3).

---

## Nouveau palier de rareté : Légendaire itinérant 🧭

Un nouveau palier apparaît au-dessus de Légendaire, encore plus difficile à croiser. Six Pokémon entrent dans cette catégorie : **Mew, Raikou, Entei, Suicune, Latias** et **Latios**.

---

## Recalibrage des raretés Gen 1 & Gen 2

119 raretés ont été corrigées sur les 251 Pokémon des deux premières générations, suite à un audit complet du moteur de calcul. Certains Pokémon sont devenus plus rares, d'autres plus accessibles — consultez le changelog détaillé si vous voulez le détail.

---

## Données de recherche 🔬

Chaque profil joueur dispose maintenant d'une nouvelle ressource : les **données de recherche**. Elle s'accumule au même rythme que l'XP — chaque capture ou victoire en raid rapporte les deux en même temps. Le solde est visible dans `/pokedex`.

---

## Nouvelle commande : `/capture-cible`

Dépensez vos données de recherche pour cibler une **zone** et une **rareté** précises au lieu de laisser le hasard décider. Le coût varie selon la rareté visée (de 3 300 pour Commun jusqu'à 300 000 pour Légendaire). Le solde est vérifié avant de consommer le cooldown.

---

## Nouvelle commande : `/get-pokemon-info`

Consultez la fiche complète d'un Pokémon — rareté, types, faiblesses et résistances en défense, statistiques — sans avoir besoin de l'avoir capturé.

---

## Quelque chose se prépare…

Les capteurs du Centre AURORA ont détecté une activité inhabituelle. Les techniciens restent discrets, mais les relevés ne mentent pas. Restez attentifs aux annonces à venir.

---

## Corrections

- Les faiblesses et résistances de type Feu et Eau étaient incorrectes — 106 Pokémon concernés ont été recalculés.
- Les libellés de zones mal orthographiés ou mal capitalisés ont été corrigés (ex. "Phare de Bonne-Espérance").

---

Bonne chasse, dresseurs.

---

---

# Mise à jour 3.4.2 — Correction de la fin d'inscription aux raids

---

## Fin des inscriptions alignée sur la fin du raid

Sur les serveurs où l'heure de fin de raid (`RAID_END_HOUR`) a été personnalisée, les inscriptions pouvaient se fermer **avant** la fin réelle du raid, provoquant une erreur au moment de faire `/raid`. La fin des inscriptions est maintenant calculée à partir de l'écart entre `RAID_START_HOUR` et `RAID_END_HOUR`, donc elle correspond toujours à l'heure de fin de raid configurée.

---

---

# Mise à jour 3.4.1 — Correction du cooldown sans capture

---

## Cooldown réduit en cas d'échec

Quand `/capture` ne trouve aucun Pokémon, le cooldown appliqué est maintenant de **10 minutes** au lieu du cooldown complet.

## Messages RP variés

Le message "Aucun Pokémon trouvé" est désormais tiré aléatoirement parmi une dizaine de phrases respectant le lore du Centre AURORA, plutôt qu'un texte toujours identique.

---

---

# Mise à jour 3.4.0 — ID et types affichés à la capture

---

## Plus d'infos sur tes captures

L'embed affiché lors d'une capture indique maintenant le **numéro de Pokédex** et le ou les **types** du Pokémon, juste en dessous du message de capture.

### Exemple

```
Xotia a capturé Bulbizarre !
🆔 N°1 • Plante / Poison
📍 Zone : Forêt
```

---

---

# Mise à jour 3.3.0 — Filtrage par type dans l'inscription raid

---

## Autocomplete `/raid` amélioré

Quand tu choisis un **type d'attaque** avant de sélectionner ton Pokémon, la liste de suggestions ne propose plus que les **Pokémon qui possèdent ce type** parmi ceux capturés cette saison.

### Exemple

1. `/raid` → sélectionne le type **Eau**
2. Tape une lettre dans `pokemon_name`
3. Seuls tes Pokémon de type Eau capturés cette saison apparaissent (Carapuce, Tortank, Stari…)

Si aucun type n'est sélectionné, le comportement reste inchangé : tous tes Pokémon de la saison sont proposés.

---

---

# Mise à jour 3.2.0 — Génération dynamique de la liste Pokémon

---

## Liste Pokémon générée automatiquement

Le fichier `pokemon-list.json` est désormais **généré à chaque build** à partir des fichiers source (`pokemon-gen1.json`, `pokemon-gen2.json`).

### Personnalisation par serveur

Les administrateurs peuvent ajouter des Pokémon custom (événements, 1er avril, etc.) en déposant un fichier JSON supplémentaire dans `data/` et en ajoutant cette variable dans le `.env` :

```env
EXTRA_POKEMON_FILES=othermons.json
```

Plusieurs fichiers sont supportés, séparés par des virgules :

```env
EXTRA_POKEMON_FILES=othermons.json,event-noel.json
```

Au prochain `npm run build`, ces Pokémon seront automatiquement ajoutés à la liste.

---

---

# Mise à jour 3.1.0 — Commande /leaderboard

---

## `/stats` devient `/leaderboard`

La commande `/stats` a été renommée `/leaderboard` et enrichie avec de nouveaux classements !

### Classements disponibles

- 🥇 **Top Joueurs** — par captures uniques et totales
- ✨ **Top Shiny** — par nombre de shinys capturés
- 📈 **Top Level** — par niveau et XP
- 📖 **Top Pokédex** — par complétion du Pokédex (avec pourcentage)
- 🌟 **Top Pokédex Saison** — par complétion du Pokédex sur la saison en cours
- ⚔️ **Top Raids** — par victoires en raid
- 🔥 **Top 3 Pokémons** — les Pokémon les plus capturés

---

## Scripts de maintenance RP

Nouveaux scripts pour envoyer des messages de maintenance immersifs dans le salon principal, dans l'univers du Centre AURORA.

| Script | Usage |
|---|---|
| `send-maintenance.ts` | Maintenance longue (embed orange) |
| `send-back-online.ts` | Reprise après maintenance longue (embed vert) |
| `send-quick-maintenance.ts` | Micro-maintenance (embed jaune) |
| `send-quick-back-online.ts` | Reprise après micro-maintenance (embed vert) |

```bash
npx ts-node src/scripts/<script>.ts
```

Nécessite la variable `MAIN_CHANNEL_ID` dans le `.env`.

---

## Horaires de raid configurables

Les heures d'ouverture et de fermeture du raid sont désormais configurables via le `.env` :

```env
RAID_START_HOUR=00 12 * * *
RAID_END_HOUR=00 20 * * *
```

Les valeurs sont des expressions cron. Par défaut : raid ouvert à 12h, fermé à 20h.

---

Bonne chasse, dresseurs.
