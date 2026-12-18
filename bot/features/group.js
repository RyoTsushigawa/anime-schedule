// Bundles several small commands into one command with subcommands, e.g. /info user|role|server.
// Each part keeps its own handlers; a part can require an extra permission.
import { ApplicationCommandOptionType as Opt, MessageFlags } from 'discord.js';

export function group({ name, description, permission }, parts) {
	const find = interaction => parts.find(p => p.data.name === interaction.options.getSubcommand());
	const withModal = parts.find(p => p.modalPrefix);

	return {
		data: {
			name,
			description,
			...(permission ? { default_member_permissions: String(permission) } : {}),
			options: parts.map(p => ({ type: Opt.Subcommand, name: p.data.name, description: p.data.description, options: p.data.options }))
		},
		async execute(interaction, context) {
			const part = find(interaction);
			if (part.permission && !interaction.memberPermissions.has(part.permission))
				return interaction.reply({ content: "You don't have permission to use this.", flags: MessageFlags.Ephemeral });
			return part.execute(interaction, context);
		},
		...(withModal ? { modalPrefix: withModal.modalPrefix, modal: withModal.modal.bind(withModal) } : {})
	};
}
