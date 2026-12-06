import { EmbedBuilder } from "discord.js";
import { hasChristmasEventStarted } from "../features/christmasEvent/christmasEventConfig";

export async function helpCommand(interaction: any) {
    await interaction.deferReply();
    return interaction.editReply({ embeds: [buildHelpEmbed()] });
}

/**
 * Avant le 1er décembre, rien de l'évènement de Noël n'est révélé : /guess est
 * masqué et /inventaire ne cite ni lettres de Zarbi ni pièces en chocolat.
 */
export function buildHelpEmbed(now: Date = new Date()): EmbedBuilder {
    const noelStarted = hasChristmasEventStarted(now);
    const guessField = noelStarted
        ? [{ name: '/guess', value: 'Évènement de Noël : devine le Pokémon mystère du jour (gen 1 à 3), commun au serveur. Par manches : chaque proposition est secrète jusqu\'à la révélation, et chaque nouveau participant divise par deux le temps restant. Tous ceux qui trouvent dans la manche gagnent 1 pièce en chocolat (voir `/inventaire`). Sans Pokémon : manche en cours et classement.' }]
        : [];
    const inventoryText = noelStarted
        ? 'Affiche les objets que tu possèdes (citrouilles, lettres de Zarbi, pièces en chocolat...).'
        : 'Affiche les objets que tu possèdes (citrouilles...).';
    return new EmbedBuilder()
        .setColor(0x0099FF)
        .setTitle('Aide - Commandes Disponibles')
        .setDescription('Voici les commandes que vous pouvez utiliser avec le bot Creatures Hoarder (Bot Pokémon) :')
        .addFields(
            { name: '/ping', value: 'Vérifie si le bot est en ligne.' },
            { name: '/capture', value: 'Attrape un Pokémon, la zone de recherche et la génération sont des paramètres facultatifs.' },
            { name: '/capture-cible', value: 'Cible une zone et une rareté précises en échange de données de recherche. Option deja_capture : true = déjà capturés (coût ÷2), false = jamais capturés (coût plein), vide = tous (coût ÷1,5).' },
            { name: '/get-pokemon-info', value: 'Affiche les infos complètes d\'un Pokémon : rareté, types, faiblesses en défense et statistiques.' },
            { name: '/pokedex', value: 'Affiche la liste des pokemons capturés avec /capture.' },
            { name: '/zone-progression', value: 'Affiche ta progression sur toutes les zones, ou sur une zone donnée.' },
            { name: '/leaderboard', value: 'Affiche le classement des joueurs' },
            { name: '/concours', value: 'Affiche ton score, ton rang et le top 10 du concours de capture d\'Halloween (Manoir hanté).' },
            ...guessField,
            { name: '/inventaire', value: inventoryText },
            { name: '/journal', value: 'Feuillette le vieux journal retrouvé par les dresseurs du serveur.' },
            { name: '/cheat', value: 'Commande de triche à utiliser à vos risques et périls.' },
            { name: '/get-shiny-rate', value: 'Affiche le taux d\'apparition des pokemon shinys.' },
            { name: '/pity', value: 'Affiche l\'état du compteur de pity et du boost quotidien.' },
            { name: '/get-rarity', value: 'Affiche les taux de rareté des Pokémon.' },
            { name: '/raid', value: 'Inscris un de tes Pokémon pour défendre le centre de recherche lors du raid quotidien.' },
            { name: '/raid-squad', value: 'Affiche les infos du raid et la composition actuel de l\'équipe de défense.' },
            { name: '/world-boss', value: 'Franchis le portail avec un de tes Pokémon pour le combat mondial, le dimanche de 12h00 à 20h00.' },
            { name: '/world-boss-squad', value: 'Affiche le world boss en cours et la ligne complète, tous serveurs confondus.' },
            { name: '/capture-cible-admin', value: 'Offre une capture ciblée à un joueur, sans toucher à ses données de recherche (admin).' },
            { name: '/world-boss-force-start', value: 'Ouvre un portail manuellement (admin).' },
            { name: '/world-boss-force-end', value: 'Referme le portail en cours et résout le combat (admin).' },
        )
        .setFooter({ text: 'Amusez-vous bien avec Creatures Hoarder (Bot Pokémon) !' });
}