// Short "only you can see this" confirmations that remove themselves after a few seconds.
// Used for successful setup actions; errors and warnings stay.
import { MessageFlags } from 'discord.js';

export const BRIEF_SECONDS = 3;

// Keep every character, preferring line breaks and never splitting an emoji pair.
export function splitReply(content, limit = 2000) {
	const chunks = [];
	while (content.length > limit) {
		let end = content.lastIndexOf('\n', limit - 1) + 1 || limit;
		if (end === limit && /[\uD800-\uDBFF]/.test(content[end - 1])) end--;
		chunks.push(content.slice(0, end));
		content = content.slice(end);
	}
	if (content) chunks.push(content);
	return chunks;
}

export async function replyLong(interaction, content, seconds) {
	const chunks = splitReply(content);
	for (let i = 0; i < chunks.length; i++) {
		const payload = { content: chunks[i], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } };
		const message =
			i === 0
				? interaction.deferred
					? await interaction.editReply({ content: chunks[i], allowedMentions: { parse: [] } })
					: await interaction.reply(payload)
				: await interaction.followUp(payload);
		if (seconds !== undefined) removeLater(interaction, i === 0 ? '@original' : message.id, seconds);
	}
}

// message: '@original' for the first reply, or a follow-up message.
export const removeLater = (interaction, message = '@original', seconds = BRIEF_SECONDS) =>
	setTimeout(() => interaction.deleteReply(message).catch(() => {}), seconds * 1000);

export async function replyBriefly(interaction, content, seconds = BRIEF_SECONDS) {
	await replyLong(interaction, content, seconds);
}

// For interactions that were deferred with deferReply().
export async function editReplyBriefly(interaction, content, seconds = BRIEF_SECONDS) {
	await interaction.editReply({ content, allowedMentions: { parse: [] } });
	removeLater(interaction, '@original', seconds);
}
