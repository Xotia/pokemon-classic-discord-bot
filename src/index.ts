import "dotenv/config";

import { Client, GatewayIntentBits, Events, Interaction, MessageFlags } from "discord.js";

import { pingCommand } from "./commands/pingCommand";
import { cheatCommand } from "./commands/cheatCommand";
import { forceEndRaidCommand } from "./commands/forceEndRaidCommand";
import { forceStartRaidCommand } from "./commands/forceStartRaidCommand";
import { zoneCompletionCommand } from "./commands/zoneCompletionCommand";
import { pokedexCommand } from "./commands/pokedexCommand";
import logger from "./utils/logger";
import { execute } from "./commands/getStatsCommand";
import { captureCommand } from "./commands/captureCommand";
import { captureCibleCommand } from "./commands/captureCibleCommand";
import { captureCibleAdminCommand } from "./commands/captureCibleAdminCommand";
import { helpCommand } from "./commands/helpCommand";
import { concoursCommand } from "./commands/concoursCommand";
import { inventaireCommand } from "./commands/inventaireCommand";
import { getPity } from "./commands/getPityCommand";
import { getRarityCommand } from "./commands/getRarityCommand";
import { getPokemonInfoCommand } from "./commands/getPokemonInfoCommand";
import { autocompleteGuessPokemon, guessCommand } from "./commands/guessCommand";
import { alignZarbiCommand } from "./commands/alignZarbiCommand";
import { journalCommand } from "./commands/journalCommand";
import { noelForceClotureCommand } from "./commands/noelForceClotureCommand";

import { loadPokemonIcons } from "./features/emoji/pokemonIconRegistry";
import { startRaidScheduler } from './features/raid/raidScheduler';
import { startMeteoriteEventScheduler } from './features/meteoriteEvent/meteoriteEventScheduler';
import { startHalloweenEventScheduler } from './features/halloweenEvent/halloweenEventScheduler';
import { startHalloweenWorldBossScheduler } from "./features/halloweenEvent/halloweenWorldBossScheduler";
import { startWorldBossScheduler } from './features/worldBoss/worldBossScheduler';
import { startNoelLoreScheduler } from "./features/christmasEvent/noelLoreScheduler";
import { startNoelPatchnoteScheduler } from "./features/christmasEvent/noelPatchnoteScheduler";
import { startNoelClosureScheduler } from "./features/christmasEvent/noelClosureScheduler";
import { listActiveEventZones } from './features/events/eventZones';

import { raidCommand } from "./commands/raidCommand";
import { worldBossCommand } from "./commands/worldBossCommand";
import { getWorldBossInfo } from "./commands/getWorldBossInfo";
import { autocompleteWorldBossId, forceStartWorldBossCommand } from "./commands/forceStartWorldBossCommand";
import { getWorldBossCatalog } from "./features/worldBoss/worldBossCatalog";
import { forceEndWorldBossCommand } from "./commands/forceEndWorldBossCommand";
import { loadUnlockedZones } from "./utils/loadUnlockedZones";
import { readPlayers } from "./features/raid/prepareRaidDefenderFromPlayerPokemon";
import { getPokemonCatalog } from "./utils/pokemonCatalog";
import { TYPE_LABELS } from "./config/typeLabels";
import { getRaidInfo } from "./commands/getRaidInfo";
import { playersDb } from "./config/paths";
import { loadGuildRegistry, getGuildConfig, ensureGuildDataFiles } from "./config/guilds";
import {
  getSealedUnownZoneSuggestion,
  migrateUnownLettersForGuild,
} from "./features/christmasEvent/unownCapture";
import { getLoggerForGuild } from "./utils/logger";
import { getShinyRate } from "./config/guildSettings";

type Zone = { id: string; label: string };

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

startRaidScheduler(client);
startMeteoriteEventScheduler(client);
startHalloweenEventScheduler(client);
startHalloweenWorldBossScheduler(client);
startWorldBossScheduler(client);
startNoelLoreScheduler(client);
startNoelPatchnoteScheduler(client);
startNoelClosureScheduler(client);

client.on(Events.Error, (error) => {
  logger.error({ err: error }, "❌ Erreur client Discord non gérée");
});

process.on("unhandledRejection", (reason) => {
  logger.error({ err: reason }, "❌ unhandledRejection : promesse rejetée non gérée");
});

process.on("uncaughtException", (error) => {
  logger.error({ err: error }, "❌ uncaughtException : erreur non capturée");
});

// Event ready
client.once(Events.ClientReady, (c: typeof client) => {
  logger.info(`Bot connecté ! Connecté en tant que ${c.user?.tag}`);

  // Icônes de Pokémon (emojis d'application) : un échec n'empêche pas le démarrage.
  void loadPokemonIcons(c);

  for (const guild of loadGuildRegistry()) {
    ensureGuildDataFiles(guild.guildId);
    migrateUnownLettersForGuild(guild.guildId).catch((err) =>
      getLoggerForGuild(guild.guildId).error({ err }, "❌ Migration des lettres de Zarbi"),
    );
    getLoggerForGuild(guild.guildId).info(`[GUILDS] Données prêtes pour ${guild.name} (${guild.guildId}).`);
  }
});

client.login(process.env.DISCORD_TOKEN);

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    await handleInteraction(interaction);
  } catch (error) {
    console.error("❌ Erreur non gérée dans interactionCreate:", error);

    if (interaction.guildId) {
      getLoggerForGuild(interaction.guildId).error(
        { err: error },
        "❌ Erreur non gérée dans interactionCreate",
      );
    }

    if (interaction.isRepliable()) {
      try {
        if (interaction.deferred && !interaction.replied) {
          await interaction.editReply("❌ Une erreur est survenue lors du traitement de la commande.");
        } else if (!interaction.deferred && !interaction.replied) {
          await interaction.reply({
            content: "❌ Une erreur est survenue lors du traitement de la commande.",
            ephemeral: true,
          });
        }
      } catch {
        // L'interaction a probablement déjà expiré (ex: DiscordAPIError 10062) : rien à faire de plus.
      }
    }
  }
});

async function handleInteraction(interaction: Interaction) {
  if (!interaction.guildId || !getGuildConfig(interaction.guildId)) return;

  const logger = getLoggerForGuild(interaction.guildId);

  if (interaction.isAutocomplete()) {
    if (interaction.commandName === "world-boss-force-start") {
      const focusedOption = interaction.options.getFocused(true);

      if (focusedOption.name === "boss") {
        try {
          await interaction.respond(
            await autocompleteWorldBossId(focusedOption.value.trim().toLowerCase()),
          );
        } catch {
          await interaction.respond([]);
        }
        return;
      }
    }

    // /raid et /world-boss portent les mêmes options (pokemon_name, type) :
    // même autocomplétion, sur le Pokédex du serveur d'où vient l'interaction.
    if (interaction.commandName === "raid" || interaction.commandName === "world-boss") {
      const focusedOption = interaction.options.getFocused(true);

      if (focusedOption.name === "type") {
        try {
          const search = focusedOption.value.toLowerCase();
          const pokemonName = interaction.options.getString("pokemon_name");

          let availableTypes: string[];

          if (pokemonName) {
            const pokemonList = getPokemonCatalog(interaction.guildId);
            const pokemon = pokemonList.find((p) => p.name.toLowerCase() === pokemonName.toLowerCase());
            availableTypes = pokemon ? pokemon.types : Object.keys(TYPE_LABELS);
          } else {
            availableTypes = Object.keys(TYPE_LABELS);
          }

          const suggestions = availableTypes
            .filter((t) => {
              const label = TYPE_LABELS[t] ?? t;
              return label.toLowerCase().includes(search) || t.toLowerCase().includes(search);
            })
            .slice(0, 25)
            .map((t) => ({ name: TYPE_LABELS[t] ?? t, value: t }));

          await interaction.respond(suggestions);
        } catch {
          await interaction.respond([]);
        }
        return;
      }

      if (focusedOption.name === "pokemon_name") {
        try {
          if (!interaction.guildId) {
            await interaction.respond([]);
            return;
          }
          const search = focusedOption.value.trim().toLowerCase();
          const typeOption = interaction.options.data.find(o => o.name === "type");
          const rawType = (typeOption?.value as string | undefined) ?? null;
          const selectedType = rawType
            ? Object.entries(TYPE_LABELS).find(([key, label]) => key === rawType || label === rawType)?.[0] ?? rawType
            : null;
          const players = await readPlayers(playersDb(interaction.guildId));
          const player = players[interaction.user.id];

          if (!player?.captureList) {
            await interaction.respond([]);
            return;
          }

          const seasonPokemonIds = Object.entries(player.captureList)
            .filter(([, stats]) => stats.capturedInCurrentSeason)
            .map(([id]) => Number(id));

          const pokemonList = getPokemonCatalog(interaction.guildId);

          const suggestions = pokemonList
            .filter((p) => seasonPokemonIds.includes(p.id))
            .filter((p) => p.name.toLowerCase().includes(search))
            .filter((p) => !selectedType || p.types.includes(selectedType))
            .slice(0, 25)
            .map((p) => ({ name: p.name, value: p.name }));

          await interaction.respond(suggestions);
        } catch {
          await interaction.respond([]);
        }
      }
      return;
    }

    if (interaction.commandName === "guess") {
      try {
        const focusedOption = interaction.options.getFocused(true);
        await interaction.respond(
          focusedOption.name === "pokemon"
            ? autocompleteGuessPokemon(interaction.guildId, focusedOption.value)
            : [],
        );
      } catch {
        await interaction.respond([]);
      }
      return;
    }

    if (interaction.commandName === "get-pokemon-info") {
      const focusedOption = interaction.options.getFocused(true);

      if (focusedOption.name === "pokemon") {
        try {
          if (!interaction.guildId) {
            await interaction.respond([]);
            return;
          }
          const search = focusedOption.value.trim().toLowerCase();
          const pokemonList = getPokemonCatalog(interaction.guildId);

          // Les Gigamax ne sont pas dans le Pokédex des serveurs : ils vivent
          // dans la liste des world boss, mais restent consultables ici.
          let worldBossNames: string[] = [];
          try {
            worldBossNames = getWorldBossCatalog().map((boss) => boss.name);
          } catch {
            worldBossNames = [];
          }

          const suggestions = [...new Set([...pokemonList.map((p) => p.name), ...worldBossNames])]
            .filter((name) => name.toLowerCase().includes(search))
            .slice(0, 25)
            .map((name) => ({ name, value: name }));

          await interaction.respond(suggestions);
        } catch {
          await interaction.respond([]);
        }
      }
      return;
    }

    if (
      interaction.commandName === "capture" ||
      interaction.commandName === "capture-cible" ||
      interaction.commandName === "capture-cible-admin" ||
      interaction.commandName === "zone-progression"
    ) {
      const focusedOption = interaction.options.getFocused(true);

      if (focusedOption.name === "zone") {
        if (!interaction.guildId) {
          await interaction.respond([]);
          return;
        }
        const generation = interaction.options.getString("generation");
        const search = focusedOption.value.toLowerCase();
        const unlockedZones = loadUnlockedZones(interaction.guildId);

        const isGenerationFiltered = generation && generation in unlockedZones;
        const pool: Zone[] = isGenerationFiltered
          ? unlockedZones[generation as keyof typeof unlockedZones]
          : Object.values(unlockedZones).flat();

        if (!isGenerationFiltered) {
          for (const eventZone of listActiveEventZones()) {
            pool.push({ id: eventZone.zoneId, label: eventZone.label });
          }
        }

        // Ruines scellées (Noël, D25) : proposées pour la capture quotidienne de Zarbi.
        if (interaction.commandName === "capture" && (!generation || generation === "gen2")) {
          const sealedRuins = getSealedUnownZoneSuggestion(interaction.guildId);
          if (sealedRuins) pool.push(sealedRuins);
        }

        const suggestions = pool
          .filter(
            (z) =>
              z.label.toLowerCase().includes(search) ||
              z.id.toLowerCase().includes(search),
          )
          .slice(0, 25)
          .map((z) => ({ name: z.label, value: z.id }));

        await interaction.respond(suggestions);
      }
    }

    return;
  }

  if (!interaction.isChatInputCommand() || !interaction.user?.id) {
    console.warn("❌ Interaction invalide:", !!interaction.user?.id);
    return;
  }

  if (!interaction.user) {
    logger.info(`❌ Interaction sans user`);
    console.error("❌ Interaction sans user");
    return;
  }

  if (!interaction.user.globalName) {
    console.warn("⚠️ User sans globalName, utilise username:", {
      id: interaction.user.id,
      username: interaction.user.username,
      hasGlobalName: !!interaction.user.globalName,
    });
  }

  logger.info("======================================================================================================================================");
  logger.info({
    event: "interaction_received",
    message: "➡️ Interaction reçue",
    id: interaction.id,
    type: interaction.type,
    isCommand: interaction.isChatInputCommand(),
    commandName: interaction.commandName,
  });

  if (!interaction.isChatInputCommand()) return;

  if (interaction.commandName === "ping") {
    return pingCommand(interaction);
  }

  if (interaction.commandName === "pity") {
    return await getPity(interaction);
  }

  if (interaction.commandName === "get-rarity") {
    return await getRarityCommand(interaction);
  }

  if (interaction.commandName === "cheat") {
    return cheatCommand(interaction);
  }

  if (interaction.commandName === "zone-progression") {
    return await zoneCompletionCommand(interaction);
  }

  if (interaction.commandName === "pokedex") {
    return await pokedexCommand(interaction);
  }

  if (interaction.commandName === "leaderboard") {
    return await execute(interaction);
  }

  if (interaction.commandName === "get-shiny-rate") {
    return interaction.reply(
      "Le taux d'apparition des Pokémon shinys est de 1 chance sur " +
        getShinyRate(interaction.guildId),
    );
  }

  if (interaction.commandName === "capture") {
    return await captureCommand(interaction);
  }

  if (interaction.commandName === "capture-cible") {
    return await captureCibleCommand(interaction);
  }

  if (interaction.commandName === "capture-cible-admin") {
    return await captureCibleAdminCommand(interaction);
  }

  if (interaction.commandName === "world-boss") {
    return await worldBossCommand(interaction);
  }

  if (interaction.commandName === "raid") {
    return await raidCommand(interaction);
  }

  if (interaction.commandName === "concours") {
    return await concoursCommand(interaction);
  }

  if (interaction.commandName === "inventaire") {
    return await inventaireCommand(interaction);
  }

  if (interaction.commandName === "help") {
    return helpCommand(interaction);
  }

  if (interaction.commandName === "world-boss-force-start") {
    return await forceStartWorldBossCommand(interaction);
  }

  if (interaction.commandName === "world-boss-force-end") {
    return await forceEndWorldBossCommand(interaction);
  }

  if (interaction.commandName === "world-boss-squad") {
    return getWorldBossInfo(interaction);
  }

  if (interaction.commandName === "raid-squad") {
    return getRaidInfo(interaction);
  }

  if (interaction.commandName === "raid-force-end") {
    return forceEndRaidCommand(interaction);
  }

  if (interaction.commandName === "raid-force-start") {
    return forceStartRaidCommand(interaction);
  }

  if (interaction.commandName === "get-pokemon-info") {
    return await getPokemonInfoCommand(interaction);
  }

  if (interaction.commandName === "guess") {
    return await guessCommand(interaction);
  }

  if (interaction.commandName === "align-zarbi") {
    return await alignZarbiCommand(interaction);
  }

  if (interaction.commandName === "journal") {
    return await journalCommand(interaction);
  }

  // --- Noël 2026, étape 8 : clôture forcée ---
  if (interaction.commandName === "noel-force-cloture") {
    return await noelForceClotureCommand(interaction);
  }
  // --- fin clôture de Noël ---

  // Filet : une commande déclarée dans commandDefinitions.ts mais absente de la
  // chaîne ci-dessus tombait jusqu'ici et la fonction retournait sans jamais
  // accuser réception. Discord affiche alors « l'application ne répond pas »
  // au bout de 3 secondes, sans une ligne de log — le symptôme ne désigne pas
  // sa cause. On log, et on répond, pour que le trou de câblage se voie.
  logger.error(
    { event: "unhandled_command", commandName: interaction.commandName },
    `❌ Commande "${interaction.commandName}" déclarée mais non câblée dans handleInteraction`,
  );

  await interaction.reply({
    content: `❌ La commande \`/${interaction.commandName}\` est déclarée mais n'est pas branchée côté bot. Signale-le à l'administrateur.`,
    flags: MessageFlags.Ephemeral,
  });
}
