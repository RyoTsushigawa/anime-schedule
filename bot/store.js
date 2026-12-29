// Reading and changing the bot's data files, shared by the web editor and the slash commands.
// commands.json: after writing it, bot.js reloads and re-registers the commands.
// autoreact.json: channel → emojis, kept in memory and saved on every change.
import { readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import * as discordEmoji from 'discord-emoji';

export const COMMANDS_FILE = new URL('./commands.json', import.meta.url);
const AUTOREACT_FILE = new URL('./autoreact.json', import.meta.url);
export const MANAGE_COMMAND = 'customcommand';
export const AUTOREACT_COMMAND = 'autoreact';
const RESERVED = [MANAGE_COMMAND, AUTOREACT_COMMAND];

// Built-in commands call this so custom commands can't take their names.
export const reserveNames = names => RESERVED.push(...names);
const NAME_RE = /^[-_\p{L}\p{N}]{1,32}$/u;

export const readCommands = () => JSON.parse(readFileSync(COMMANDS_FILE, 'utf8'));
// Written to a temp file first, so a crash mid-write can't leave a half-written command list.
function writeCommands(list) {
	const temp = new URL('./commands.json.tmp', import.meta.url);
	writeFileSync(temp, JSON.stringify(list, null, 2) + '\n');
	renameSync(temp, COMMANDS_FILE);
}

// A fresh install has no commands yet.
if (!existsSync(COMMANDS_FILE)) writeCommands([]);

export function validateName(name) {
	if (!NAME_RE.test(name)) return 'Name must be 1-32 characters: letters, numbers, - or _ (no spaces)';
	if (RESERVED.includes(name)) return `/${name} is reserved`;
	return null;
}

export function validateCommand(command) {
	if (!command || typeof command !== 'object' || Array.isArray(command)) return 'entry must be an object';
	if (typeof command.name !== 'string' || command.name !== command.name.toLowerCase()) return 'name must be a lowercase string';
	const nameError = validateName(command.name);
	if (nameError) return nameError;
	if (command.text !== undefined && typeof command.text !== 'string') return 'text must be a string';
	if (command.text?.length > 2000) return "Text exceeds Discord's 2000-character limit";
	if (!command.text?.trim() && !command.embed) return 'The command needs a message or an embed';
	if (command.description !== undefined && (typeof command.description !== 'string' || command.description.length > 100))
		return 'Description must be at most 100 characters';
	if (
		command.reactions !== undefined &&
		(!Array.isArray(command.reactions) || command.reactions.length > 20 || command.reactions.some(e => typeof e !== 'string' || !e.trim()))
	)
		return 'Reactions must be a list of at most 20 emojis';
	if (
		command.roleButtons !== undefined &&
		(!Array.isArray(command.roleButtons) ||
			command.roleButtons.length > 25 ||
			command.roleButtons.some(
				b => !b || !/^\d{17,20}$/.test(b.roleId) || typeof b.label !== 'string' || !b.label.trim() || b.label.length > 80
			))
	)
		return 'Role buttons need a role ID and a label of 1-80 characters (at most 25 buttons)';
	if (!command.embed) return null;
	const e = command.embed;
	if (typeof e !== 'object' || Array.isArray(e)) return 'Embed must be an object';
	let total = 0;
	for (const [label, value, max] of [
		['title', e.title, 256],
		['description', e.description, 4096],
		['footer', e.footer?.text, 2048],
		['author', e.author?.name, 256]
	]) {
		if (value === undefined) continue;
		if (typeof value !== 'string' || value.length > max) return `Embed ${label} must be at most ${max} characters`;
		total += value.length;
	}
	if (total > 6000) return "Embed text exceeds Discord's 6000-character total limit";
	if (e.color && (typeof e.color !== 'string' || !/^[0-9a-f]{6}$/i.test(e.color))) return 'Embed colour must be a six-digit hex code';
	for (const link of [e.image, e.thumbnail, e.author?.icon, e.footer?.icon]) {
		if (link && (typeof link !== 'string' || !/^https?:\/\/\S+$/.test(link))) return 'Embed images must be http or https links';
	}
	if (!e.title?.trim() && !e.description?.trim() && !e.image && !e.thumbnail && !e.author?.name?.trim() && !e.footer?.text?.trim())
		return 'The embed needs text or an image';
	return null;
}

// Discord's emoji names (white_check_mark → ✅), merged from its category tables.
const { activity, flags, food, nature, objects, people, symbols, travel } = discordEmoji;
const EMOJI_NAMES = { ...activity, ...flags, ...food, ...nature, ...objects, ...people, ...symbols, ...travel };

// Splits "✅ :x:, <:pepe:123> :pepe:" into a list of emojis. Unknown pieces go into `invalid`.
// `findServerEmoji(name)` turns a server emoji's name into its <:name:id> form (or null).
// Server emojis win over Discord's own names, like in the Discord client.
export function parseEmojis(input, findServerEmoji = () => null) {
	const emojis = [],
		invalid = [];
	const expanded = String(input || '').replace(
		/<a?:\w+:\d+>|:([\w+-]+):/g,
		(match, name) => ` ${name ? (findServerEmoji(name) ?? EMOJI_NAMES[name] ?? match) : match} `
	);
	for (const part of expanded.split(/[\s,]+/).filter(Boolean)) {
		if (/^<a?:\w{1,32}:\d{17,20}>$/.test(part) || /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u.test(part))
			emojis.includes(part) || emojis.push(part);
		else invalid.push(part);
	}
	return { emojis, invalid };
}

// Creates a command, or updates/renames the one called `original`.
// `fields` can hold name, text, reactions and embed; anything left out stays as it was.
// An empty text, reactions list or embed (null) removes it.
// Returns an error message, or null on success.
export function saveCommand(original, fields) {
	const list = readCommands();
	const index = original ? list.findIndex(c => c.name === original) : -1;
	if (original && index < 0) return `/${original} no longer exists`;

	const updated = { ...(list[index] || {}) };
	if ('name' in fields)
		updated.name = String(fields.name || '')
			.trim()
			.toLowerCase();
	if ('text' in fields) updated.text = String(fields.text || '') || undefined;
	if ('reactions' in fields) updated.reactions = fields.reactions?.length ? fields.reactions : undefined;
	if ('embed' in fields) updated.embed = fields.embed || undefined;
	if ('description' in fields) updated.description = String(fields.description || '').slice(0, 100) || undefined;

	const problem = validateCommand(updated);
	if (problem) return problem;
	if (index < 0 && list.length + new Set(RESERVED).size >= 100)
		return 'Discord allows at most 100 slash commands, including built-in commands';
	if (list.some((c, i) => c.name === updated.name && i !== index)) return `/${updated.name} already exists`;

	if (index < 0) list.push(updated);
	else list[index] = updated;
	writeCommands(list);
	return null;
}

// Returns the removed command, or null if it didn't exist.
export function deleteCommand(name) {
	const list = readCommands();
	const index = list.findIndex(c => c.name === name);
	if (index < 0) return null;
	const [removed] = list.splice(index, 1);
	writeCommands(list);
	return removed;
}

// Auto-react rules per channel:
// { "<channelId>": [{ "emojis": ["✅"], "from": "humans", "words": ["passt"] }] }
// from: "everyone" | "humans" | "bots" | a user id. words: empty = any message.
const autoReact = existsSync(AUTOREACT_FILE) ? JSON.parse(readFileSync(AUTOREACT_FILE, 'utf8')) : {};
const writeAutoReact = () => {
	const temp = new URL('./autoreact.json.tmp', import.meta.url);
	writeFileSync(temp, JSON.stringify(autoReact, null, 2) + '\n');
	renameSync(temp, AUTOREACT_FILE);
};

// Older versions stored one rule per channel as { emojis, includeBots }.
for (const [channelId, value] of Object.entries(autoReact))
	if (!Array.isArray(value)) autoReact[channelId] = [{ emojis: value.emojis, from: value.includeBots ? 'everyone' : 'humans', words: [] }];

export const getAutoReactRules = channelId => autoReact[channelId] ?? [];
export const listAutoReact = () => Object.entries(autoReact);

// Returns the new rule's number in that channel (1-based).
export function addAutoReactRule(channelId, rule) {
	(autoReact[channelId] ??= []).push(rule);
	writeAutoReact();
	return autoReact[channelId].length;
}

// Removes one rule (1-based number), or all rules in the channel when number is null.
// Returns how many rules were removed.
export function removeAutoReactRules(channelId, number = null) {
	const rules = autoReact[channelId];
	if (!rules) return 0;
	let removed;
	if (number === null) removed = rules.splice(0).length;
	else removed = number >= 1 && number <= rules.length ? rules.splice(number - 1, 1).length : 0;
	if (!rules.length) delete autoReact[channelId];
	if (removed) writeAutoReact();
	return removed;
}

// "passt, heute abend" → ["passt", "heute abend"]
export const parseWords = input => [
	...new Set(
		String(input || '')
			.split(',')
			.map(w => w.trim().toLowerCase())
			.filter(Boolean)
	)
];

// Whole-word, case-insensitive match, so "passt" matches "Passt?" but not "verpasst".
const escapeRegex = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const containsWord = (text, word) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(word)}(?![\\p{L}\\p{N}])`, 'iu').test(text);

// Which emojis a message should get, combining every matching rule in its channel.
// `message`: { authorId, isBot, text } where text includes embed titles/descriptions.
export function reactionsFor(channelId, message) {
	const emojis = new Set();
	for (const rule of getAutoReactRules(channelId)) {
		const fromOk =
			rule.from === 'everyone' ||
			(rule.from === 'bots' ? message.isBot : rule.from === 'humans' ? !message.isBot : rule.from === message.authorId);
		const wordsOk = !rule.words?.length || rule.words.some(w => containsWord(message.text, w));
		if (fromOk && wordsOk) rule.emojis.forEach(e => emojis.add(e));
	}
	return [...emojis].slice(0, 20);
}
