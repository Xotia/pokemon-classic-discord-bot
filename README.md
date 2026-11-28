# Pokemon Classic Discord Bot

Bot Discord de type gacha Pokemon en TypeScript. Les joueurs capturent des Pokemon dans différentes zones, construisent leur Pokedex, gagnent de l'XP, montent en niveau et participent à des raids coopératifs quotidiens.

## Commandes disponibles

| Commande | Description |
|---|---|
| `/capture [generation] [zone]` | Capture un Pokemon aleatoire dans une zone |
| `/capture-cible <zone> <rarete>` | Cible une zone et une rarete precises en echange de donnees de recherche |
| `/get-pokemon-info <pokemon>` | Affiche rarete, types, faiblesses en defense et stats d'un Pokemon |
| `/raid <pokemon> [type]` | Inscrit un Pokemon pour defendre le centre de recherche lors du raid |
| `/pokedex` | Affiche ton Pokedex pagine avec progression et saison |
| `/leaderboard` | Classement des joueurs, top shiny, top level, top raids et top Pokemon |
| `/raid-squad` | Affiche l'etat du raid en cours et l'equipe de defense actuelle |
| `/pity` | Affiche le compteur de pity et le boost quotidien |
| `/get-rarity` | Affiche les taux de rarete (normal et booste) |
| `/get-shiny-rate` | Affiche le taux d'apparition des shinys |
| `/cheat <player> <pokemon> <shiny>` | Commande admin pour attribuer un Pokemon |
| `/help` | Liste des commandes |
| `/ping` | Verifie que le bot est en ligne |

---

## Installation

```bash
npm install
npm run build
npm run deploy
npm run start
```

## Commandes NPM

### Core

| Commande | Usage |
|---|---|
| `npm run dev` | Lance le bot avec `ts-node` (developpement) |
| `npm run generate-pokemon-list` | Genere `pokemon-list.json` a partir des fichiers source |
| `npm test` | Lance la suite de tests (vitest) |
| `npm run build` | Genere la liste Pokemon + compile le TypeScript dans `dist/` |
| `npm run start` | Lance le bot compile (production) |
| `npm run deploy` | Enregistre les commandes slash globalement aupres de Discord (propagation ~1h) |
| `npm run deploy:dev` | Enregistre les commandes slash en guild-scoped sur les serveurs de `data/guilds.json` (propagation instantanee, pratique en dev/test) |
| `npm run deploy:dev:clear` | Supprime les commandes guild-scoped (a faire une fois que le deploiement global a propage, pour eviter les doublons dans le picker Discord) |
| `npm run upload:pokemon-icons` | Envoie les icones de Pokemon (gen 8 PokeSprite, repli gen 7 PokeAPI) comme emojis d'application du bot (`pk_<id>`), lit `DISCORD_TOKEN` et `APPLICATION_ID` du `.env`. A lancer une fois apres installation puis a chaque ajout de Pokemon ; idempotent. Chaque icone est rognee puis agrandie. `npm run upload:pokemon-icons:dry` liste et verifie sans envoyer ; `npm run upload:pokemon-icons:replace` remplace les emojis deja envoyes (puis redemarrer le bot). Sans ces emojis, les equipes de raid et de world boss s'affichent en texte seul |
| `npm run get-last-update` | Affiche la date de la derniere mise a jour deployee |
| `npm run send-patchnote` | Envoie la derniere entree de `PATCHNOTE.md` en embed sur les salons dev de chaque serveur |
| `npm run noel:secret` | Prepare `data/noel-secret.json` (non versionne) : saisie masquee, hash, validation. `-- --verifier` controle un fichier existant |
| `npm run dev:horloge` | Lance le bot en dev avec une date simulee (`NOEL_FAKE_NOW`, fuseau obligatoire), pour repeter un evenement |

### Simulation et QA

| Commande | Usage |
|---|---|
| `npm run simulate:capture` | Simule des captures dans les zones (distribution rarete/zone) |
| `npm run test:rarity` | Teste la distribution de rarete sur un grand echantillon |
| `npm run compare:rarity` | Compare la rarete calculee avec les valeurs manuelles de reference |
| `npm run force-end-raid` | Force la fin du raid en cours (utile en debug ou incident prod) |
| `npm run raid-sim:build` | Construit le simulateur de raid statique dans `dist-web/raid-simulator/` |
| `npm run raid-sim` | Construit le simulateur puis l'ouvre en apercu local sur http://127.0.0.1:4173 |

### Generation de donnees

| Commande | Usage |
|---|---|
| `npm run generate-gen3` | Genere `pokemon-gen3.json` depuis PokeAPI |
| `npm run inject-zones-gen3` | Injecte les zones Gen 3 dans les fichiers de donnees |
| `npm run simulate-gen3-zones` | Simule la distribution de captures dans les zones Gen 3 |
| `npm run regenerate-effectiveness` | Recalcule les multiplicateurs d'efficacite de types pour tous les Pokemon |
| `npm run init-research-data` | Initialise les donnees de recherche manquantes pour les joueurs existants |

### Audit et application de rarete

| Commande | Usage |
|---|---|
| `npm run audit-gen1-gen2` | Audit la rarete de tous les Pokemon Gen 1 et Gen 2 |
| `npm run compare-gen1-gen2` | Compare la rarete Gen 1/Gen 2 avec les valeurs en production |
| `npm run apply-gen1-gen2-rarity-changes` | Applique les changements de rarete issus de l'audit Gen 1/Gen 2 |
| `npm run apply-wandering-legendaries` | Applique la configuration des legendaires errants |

### Workflow developpement
```bash
npm run dev
npm run deploy:dev
```

### Workflow production / mise a jour
```bash
npm test
npm run build
npm run deploy
npm run start
```

---

## Variables d'environnement (.env)

```env
# Discord
DISCORD_TOKEN=
APPLICATION_ID=
PUBLIC_KEY=
ADMIN_ID=

# Gameplay - valeurs par defaut pour tous les serveurs (voir "Reglages par
# serveur" plus bas pour les surcharger individuellement)
SHINY_RATE=256
COOLDOWN=30
PITY_THRESHOLD=10
POKEMON_PER_PAGE=20
BUTTON_TIMEOUT=120000
GENERATION_NUMBER=3

# Raid - horaires/reglages par defaut (idem, surchargeables par serveur)
RAID_SCHEDULER_MODE=debug
RAID_NEXT_ZONE_CHANCE=60
RAID_START_HOUR=00 12 * * *
RAID_END_HOUR=00 20 * * *

# Pokemon list generation (optionnel)
# EXTRA_POKEMON_FILES=othermons.json
```

Le bot est multi-serveurs : chaque serveur Discord est declare dans
`data/guilds.json`, maintenu a la main. Ce fichier n'est **pas commit**
(il contient des `guildId` reels, voir `.gitignore`) : partir de
`data/guilds.json.example`, le copier en `data/guilds.json` et le remplir
avec vos propres serveurs. Les fichiers de donnees (`players.json`,
`stats.json`, zones, `raid.json`) sont crees automatiquement par serveur
dans `data/guilds/{guildId}/` au demarrage du bot, et les logs applicatifs
dans `logs/guilds/{guildId}/bot.log` (les evenements sans contexte serveur,
comme le demarrage du bot, restent dans `logs/bot.log`).

Champs requis par entree dans `guilds.json` :
- `guildId` — ID du serveur Discord
- `name` — nom lisible (logs)
- `raidAnnounceChannelId` — salon d'annonce de raid
- `mainChannelId` — salon principal (jeu, maintenance, fallback)

Champs optionnels :
- `devChannelId` — salon changelog/patchnotes (repli sur `mainChannelId`)
- `loreChannelId` — salon evenements/lore (repli sur `mainChannelId`)

### Reglages par serveur

Chacune des variables de gameplay/raid ci-dessus peut etre surchargee pour
un serveur precis en ajoutant le champ correspondant a son entree dans
`data/guilds.json` : `shinyRate`, `cooldownMinutes`, `pityThreshold`,
`pokemonPerPage`, `buttonTimeoutMs`, `generationNumber`,
`raidSchedulerMode`, `raidNextZoneChance`, `raidStartHour`, `raidEndHour`.
Un serveur sans surcharge utilise telles quelles les valeurs du `.env`
(resolution centralisee dans `src/config/guildSettings.ts`). Exemple :

```json
{
  "guilds": [
    {
      "guildId": "111111111111111111",
      "name": "Serveur A",
      "raidAnnounceChannelId": "222222222222222222",
      "mainChannelId": "555555555555555555",
      "devChannelId": "666666666666666666",
      "loreChannelId": "777777777777777777",
      "cooldownMinutes": 5,
      "shinyRate": 50
    },
    {
      "guildId": "333333333333333333",
      "name": "Serveur B",
      "raidAnnounceChannelId": "444444444444444444",
      "mainChannelId": "888888888888888888"
    }
  ]
}
```

### Ajouter le bot sur un nouveau serveur

1. Inviter le bot avec les scopes `bot` **et** `applications.commands` (sans
   ce dernier, les commandes slash echouent avec `Missing Access`).
2. Recuperer le `guildId`, `raidAnnounceChannelId` et `mainChannelId` du
   serveur. `devChannelId` et `loreChannelId` sont optionnels.
3. Ajouter une entree dans `data/guilds.json`.
4. Redemarrer le bot — `ensureGuildDataFiles` cree et seed automatiquement
   `data/guilds/{guildId}/` au demarrage (`ClientReady`).
5. Optionnel, pour tester sans attendre la propagation globale (~1h) :
   `npm run deploy:dev`.

### Scripts d'annonce ponctuelle

Les scripts d'annonce diffusent sur tous les serveurs du registre
(`data/guilds.json`) sans argument. Le salon cible depend du type de message :

| Script | Salon cible |
|---|---|
| `send-maintenance.ts` / `send-back-online.ts` / `send-quick-*` | `mainChannelId` |
| `send-lore-new-adventure.ts` | `loreChannelId` (repli sur `mainChannelId`) |
| `send-patchnote.ts` | `devChannelId` (repli sur `mainChannelId`) |

Passer `--channelId <id>` cible un seul salon a la place (utile pour tester) :

```bash
npx ts-node src/scripts/announcements/send-maintenance.ts --channelId <id-du-salon>
npx ts-node src/scripts/announcements/send-patchnote.ts
```

`send-patchnote.ts` lit automatiquement la derniere entree de `PATCHNOTE.md`
et l'envoie en embed dans le salon dev de chaque serveur.

---

## Simulateur de raid (site public)

Le simulateur de raid du centre de recherche est un **site statique** destine
aux joueurs : ils saisissent la creature du raid et l'equipe engagee, l'outil
rejoue le combat avec le moteur reel du bot et annonce le resultat avant la
cloture des inscriptions.

Sources dans `tools/raid-simulator/`, sortie du build dans
`dist-web/raid-simulator/` (generee, non versionnee). Le site est publie sur
**GitHub Pages** par `.github/workflows/deploy-raid-simulator.yml`, declenche
par les push sur `main` qui touchent au simulateur ou aux fichiers pokedex.

**URL publique : https://xotia.github.io/pokemon-classic-discord-bot/**

Rien n'est heberge sur le VPS : l'outil ne tourne pas sur la machine du bot et
n'ouvre aucun port. `npm run build` ne le reconstruit pas, volontairement — un
pokedex malforme doit bloquer la publication du site, pas un deploiement du
bot.

Deux garde-fous couverts par la suite de tests :

- `tests/raid/raidSimulatorParity.test.ts` compare le moteur du simulateur a
  `computeBruteBattleResult`. Un simulateur qui derive annonce aux joueurs des
  victoires qui n'auront pas lieu.
- `tests/scripts/buildRaidSimulator.test.ts` verrouille la liste blanche des
  champs publies : le pokedex mis en ligne ne contient ni rarete, ni zones, et
  aucun fichier de `data/` n'est servi directement.

Activation, cycle de publication et details : voir
`tools/raid-simulator/README.md`.

---

## Structure du projet

```
src/
  commands/        Commandes slash Discord
  config/          Configuration (paths, guilds, guildSettings, rarete, types)
  features/raid/   Systeme de raid (generation, inscription, resolution, recompenses)
  features/meteoriteEvent/  Infrastructure d'evenement ponctuel (scheduler, config, embeds lore)
  methods/
    console-logs/  Logs de capture en console
    cooldown/      Gestion du cooldown entre captures
    embed/         Construction des embeds Discord
    gatcha/        Systeme gacha (tirage rarete + Pokemon)
    message/       Messages Discord (cooldown)
    pity/          Systeme de pity
    dailyBoost/    Boost quotidien (premiere capture du jour)
    player/        Gestion des profils joueurs (creation, sauvegarde, recherche)
    pokedex/       Pokedex (affichage, pagination, stats)
    pokemon/       Pokemon (recherche, capture, shiny, XP)
    rarity/        Rarete (roll, downgrade, couleur)
    stats/         Statistiques globales et par joueur
    research/      Donnees de recherche (capture ciblee, erreur solde insuffisant)
    xp/            Systeme XP et niveaux
    zones/         Zones de capture (resolution, generation, deblocage)
  types/           Types TypeScript (Player, Pokemon, Raid, Zones, GuildRegistryEntry)
  utils/           Utilitaires runtime (logger par serveur, chargement fichiers)
  scripts/         Scripts one-shot (migration, annonces), organisés par domaine - exclu du build
    fetch/           Helpers d'appel a PokeAPI
    rarity/          Calcul, audit et application de la rarete
    zones/           Injection de zones et simulation de capture/raid
    gen-json/        Generation du JSON Pokemon par generation
    player-maintenance/  Operations de maintenance sur les donnees joueurs
    raid-tools/      Outils de QA/operation sur les raids
    announcements/   Scripts d'annonce Discord ponctuelle
  deploy-commands.ts       Deploiement global des commandes slash
  deploy-commands-dev.ts   Deploiement guild-scoped (dev/test, instantane)
  commandDefinitions.ts    Definitions des commandes slash (source commune aux deux scripts de deploiement)
data/
  guilds.json             Registre des serveurs (guildId, name, raidAnnounceChannelId, overrides de gameplay)
  guilds/{guildId}/       Donnees par serveur, creees automatiquement au demarrage
    players.json          Profils joueurs
    stats.json             Statistiques globales et par joueur
    zones_unlocked.json    Zones accessibles
    zones_to_unlock.json   Zones a debloquer via les raids
    raid.json              Etat du raid en cours
  pokemon-list.json       Base de donnees complete (genere au build)
  pokemon-gen1.json       Pokemon generation 1
  pokemon-gen2.json       Pokemon generation 2
  pokemon-gen3.json       Pokemon generation 3 (Hoenn)
  othermons.json          Pokemon custom (optionnel, non versionne)
  zones_unlocked.default.json   Template de seed pour un nouveau serveur (versionne)
  zones_to_unlock.default.json  Template de seed pour un nouveau serveur (versionne)
  zones_all.json          Toutes les zones
logs/
  bot.log                 Evenements sans contexte serveur (demarrage, etc.)
  guilds/{guildId}/bot.log  Logs applicatifs de ce serveur (captures, raids, stats...)
```

---

## Stack technique

- **Runtime** : Node.js + TypeScript
- **Discord** : discord.js v14
- **Scheduling** : node-cron (raids quotidiens)
- **Logging** : pino + pino-pretty
- **Tests** : vitest
- **Persistence** : fichiers JSON
