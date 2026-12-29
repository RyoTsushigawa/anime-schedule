// Recheck saved self-role buttons: a role can gain moderator permissions after setup.
import { PermissionFlagsBits as Perm } from 'discord.js';

export const DANGEROUS = [
	Perm.Administrator,
	Perm.ManageGuild,
	Perm.ManageRoles,
	Perm.ManageChannels,
	Perm.BanMembers,
	Perm.KickMembers,
	Perm.ModerateMembers,
	Perm.ManageMessages,
	Perm.ManageWebhooks,
	Perm.MentionEveryone
];

export function roleChangeError(error) {
	if (error?.code === 10011) return 'That role no longer exists. Ask an admin to update this button.';
	if (error?.code === 50013 || error?.code === 50001) return 'The bot needs Manage Roles and its highest role must be above that role.';
	return "Couldn't change your roles right now. Please try again; if it keeps happening, ask an admin to check the bot.";
}

export function selfRoleProblem(guild, role, me = guild.members.me) {
	if (!role) return 'That role no longer exists. Ask an admin to update this button.';
	if (role.id === guild.id || role.managed) return 'That role cannot be assigned with a button.';
	if (DANGEROUS.some(permission => role.permissions.has(permission)))
		return 'That role has moderator permissions. Ask an admin to remove it from the self-role buttons.';
	if (!me?.permissions.has(Perm.ManageRoles) || me.roles.highest.comparePositionTo(role) <= 0)
		return 'The bot needs Manage Roles and its highest role must be above that role.';
	return null;
}
