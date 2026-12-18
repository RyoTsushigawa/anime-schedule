// Apps › Als Befehl übernehmen: copies a message (a webhook's rules post, say) into a custom command and posts
// that in the same channel. The bot's copy follows later edits of the command (features/posted.js); the old post can go.
import { ApplicationCommandType, MessageFlags, PermissionFlagsBits as Perm } from 'discord.js';
import { saveCommand } from '../store.js';

const PREFIX = 'copypost:';
const quiet = { flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } };
const pending = new Map(); // interaction id → the copied command, until the name is picked

// A Discord embed in the shape commands.json keeps; fields (not kept there) go into the description
export function commandFromMessage(message) {
	const e = message.embeds?.[0];
	const fields = (e?.fields || []).map(f => `**${f.name}**\n${f.value}`);
	const description = [e?.description, ...fields].filter(Boolean).join('\n\n');
	const embed = e && {
		title: e.title || undefined,
		description: description || undefined,
		color: e.color != null ? e.color.toString(16).padStart(6, '0') : undefined,
		author: e.author?.name ? { name: e.author.name, icon: e.author.iconURL || undefined } : undefined,
		footer: e.footer?.text ? { text: e.footer.text, icon: e.footer.iconURL || undefined } : undefined,
		thumbnail: e.thumbnail?.url || undefined,
		image: e.image?.url || undefined
	};
	return { text: message.content || undefined, embed: embed && JSON.parse(JSON.stringify(embed)) };
}

export default [
	{
		data: {
			name: 'Als Befehl übernehmen',
			type: ApplicationCommandType.Message,
			default_member_permissions: String(Perm.ManageGuild),
			dm_permission: false
		},
		modalPrefix: PREFIX,
		async execute(interaction) {
			if (!interaction.memberPermissions?.has(Perm.ManageGuild))
				return interaction.reply({ ...quiet, content: 'Nur wer den Server verwalten darf.' });
			const copied = commandFromMessage(interaction.targetMessage);
			if (!copied.text && !copied.embed)
				return interaction.reply({
					...quiet,
					content: 'Die Nachricht hat weder Text noch Embed (ohne **Message Content Intent** sieht der Bot fremden Text nicht).'
				});
			pending.set(interaction.id, copied);
			setTimeout(() => pending.delete(interaction.id), 15 * 60_000);
			return interaction.showModal({
				custom_id: PREFIX + interaction.id,
				title: 'Als Befehl übernehmen',
				components: [
					{
						type: 1,
						components: [
							{
								type: 4,
								custom_id: 'name',
								label: 'Name des Befehls, z. B. regeln',
								style: 1,
								min_length: 1,
								max_length: 32,
								required: true
							}
						]
					}
				]
			});
		},
		async modal(interaction, { reloadCommands, postCustomCommand, rememberPost }) {
			const copied = pending.get(interaction.customId.slice(PREFIX.length));
			if (!copied) return interaction.reply({ ...quiet, content: 'Zu lange gewartet: bitte noch einmal per Rechtsklick übernehmen.' });
			const name = interaction.fields.getTextInputValue('name').trim().toLowerCase();
			const error = saveCommand(null, { name, ...copied });
			if (error) return interaction.reply({ ...quiet, content: `Nicht gespeichert: ${error}` });
			pending.delete(interaction.customId.slice(PREFIX.length));
			reloadCommands();
			await interaction.deferReply(quiet);
			rememberPost(name, await postCustomCommand(interaction.channel, name));
			// a file uploaded with the old post has a link that runs out: worth replacing with a lasting one
			const fragile = [copied.embed?.image, copied.embed?.thumbnail].some(u =>
				/cdn\.discordapp\.com\/attachments|media\.discordapp\.net\/attachments/.test(u || '')
			);
			return interaction.editReply(
				`Gespeichert als /${name} und neu gepostet. Ändern mit \`/customcommand edit ${name}\`, die Nachricht ändert sich mit. Den alten Post kannst du jetzt löschen.` +
					(fragile
						? '\n⚠️ Ein Bild ist eine hochgeladene Discord-Datei, deren Link nach einiger Zeit abläuft. Besser einen dauerhaften Link eintragen.'
						: '')
			);
		}
	}
];
