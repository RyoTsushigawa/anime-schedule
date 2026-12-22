// Today's resolved schedule from daily-post.json (written at 09:00 and on every plan edit by
// tools/discord-daily.mjs). Includes moved-in shows, skips, recaps and absence-caused pauses, so
// the bot's live status and /heute match the site without manually updating /montag … /sonntag.
// Before 09:00 (or if daily-post.json is unavailable), callers fall back to the weekday commands.
import { planMinutes } from '../data.js';

const FILE = 'https://api.github.com/repos/RyoTsushigawa/anime-schedule/contents/daily-post.json?ref=main';
let EVERY_MS = 10 * 60 * 1000;
export const checkDailyEvery = ms => {
	EVERY_MS = ms;
};

let current = null;
let checked = 0;
let inFlight = null;
let lastSuccess = 0;
let lastError = null;
let etag = null;
const listeners = new Set();

export const dailyPost = () => current;
export const onDailyPostChange = listener => listeners.add(listener);
export const dailySyncHealth = () => ({ lastSuccess, lastError });

export function setDailyPost(post) {
	const next = post && typeof post.date === 'string' && typeof post.text === 'string' ? post : null;
	const changed = JSON.stringify(next) !== JSON.stringify(current);
	current = next;
	if (changed) for (const listener of listeners) listener();
}

export async function loadDailyPost(force = false) {
	if (inFlight) return inFlight;
	if (!force && Date.now() - checked < EVERY_MS) return current;
	checked = Date.now();
	inFlight = (async () => {
		try {
			const headers = { Accept: 'application/vnd.github.raw+json', 'User-Agent': 'custom-commands-bot' };
			if (etag) headers['If-None-Match'] = etag;
			const res = await fetch(FILE, {
				headers,
				signal: AbortSignal.timeout(10000)
			});
			if (res.status === 304) {
				lastSuccess = Date.now();
				lastError = null;
			} else if (res.ok) {
				const body = await res.json();
				if (!body || typeof body.date !== 'string' || typeof body.text !== 'string') throw Error('Invalid daily post response');
				const nextEtag = res.headers?.get?.('etag');
				if (nextEtag) etag = nextEtag;
				setDailyPost(body);
				lastSuccess = Date.now();
				lastError = null;
			} else if (res.status === 404) {
				lastError = 'daily-post.json not found';
			} else throw Error(`Daily post HTTP ${res.status}`);
		} catch (e) {
			lastError = e.message;
			console.error('Reading daily-post.json failed:', e.message);
		}
		return current;
	})().finally(() => {
		inFlight = null;
	});
	return inFlight;
}

const clockMinutes = text => {
	const m = /^(\d{1,2})[:.](\d{2})$/.exec(String(text ?? '').trim());
	return m && +m[1] < 24 && +m[2] < 60 ? planMinutes(+m[1], +m[2]) : null;
};
const formatClock = minutes => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

// Same cleanup as status.js: strips Discord mentions, custom emotes and bracketed notes like (Finale).
const cleanTitle = text => showLabel(String(text ?? '').replace(/\([^)]*\)|\[[^\]]*\]/g, ''));

// The same with the notes kept, as the Daily Post shows them: "Dark Machine (Finale) / Iceblade Sorcerer (x2)"
export const showLabel = text =>
	String(text ?? '')
		.replace(/<(@[!&]?|#)\d+>|<a?:\w+:\d+>/g, '')
		.replace(/\s*\/\s*/g, ' / ')
		.replace(/\s+/g, ' ')
		.replace(/^[\s/]+|[\s/,.:;-]+$/g, '')
		.trim();

// How many 30-minute slots a line takes: "(x2)" is two, no note is one.
export const slotsIn = text => Math.max(1, ...[...String(text ?? '').matchAll(/\(x(\d{1,2})\)/g)].map(m => +m[1]));

// Extracts structured sections from daily-post.json's text.
export function parseDailyPost(post) {
	if (!post || typeof post.text !== 'string') return null;
	const lines = post.text.split('\n');
	const shows = [];
	const skipped = [];
	let absent = '';
	let section = 'plan';

	for (const raw of lines) {
		const line = raw.trim();
		if (!line) continue;
		if (/^passt\??$/i.test(line)) {
			section = 'after';
			continue;
		}
		if (/^abwesend:\s*/i.test(line)) {
			absent = line.replace(/^abwesend:\s*/i, '').trim();
			section = 'after';
			continue;
		}
		if (/^fällt aus:?$/i.test(line)) {
			section = 'skipped';
			continue;
		}
		if (section === 'skipped') {
			// Stop if an optional extra block (e.g. Season Preview link) follows after a blank line.
			if (/^https?:\/\//i.test(line) || /season preview/i.test(line)) {
				section = 'other';
				continue;
			}
			skipped.push(line);
			continue;
		}
		if (section === 'plan') {
			const m = line.match(/^(\d{1,2})[:.](\d{2})\s+(.+)$/);
			if (!m || +m[1] > 23 || +m[2] > 59) continue;
			const name = cleanTitle(m[3]);
			if (!name) continue;
			const time = `${m[1].padStart(2, '0')}:${m[2]}`;
			const minutes = planMinutes(+m[1], +m[2]);
			shows.push({ minutes, plannedMinutes: minutes, time, planned: time, name, label: showLabel(m[3]), slots: slotsIn(m[3]) });
		}
	}

	return { date: post.date, shows, absent, skipped, empty: shows.length === 0 };
}

// Today's live shows from daily-post.json, or null when daily-post.json isn't for `dayKey`.
// When `post.shows` is present (pre-delay base slots written by tools/discord-daily.mjs), today's
// delays from moves.json are applied directly against each show's planned anchor so /delay changes
// take effect immediately and are never double-counted after daily-post.json refreshes.
// For legacy daily-post.json files without `post.shows`, the times in `post.text` already include
// delays from when the post was written, so they are returned as-is.
export function dailyShowsWithDelays(post, dayKey, delays = []) {
	if (!post || post.date !== dayKey) return null;
	if (Array.isArray(post.shows)) {
		const labels = new Map(parseDailyPost(post).shows.map(s => [s.name, s.label])); // the notes are only in the text
		const out = [];
		for (const s of post.shows) {
			const baseMin = clockMinutes(s?.time);
			const plannedMin = clockMinutes(s?.planned ?? s?.time);
			const name = cleanTitle(s?.name);
			if (baseMin === null || plannedMin === null || !name) continue;
			const extra = delays.filter(d => plannedMin >= d.start).reduce((sum, d) => sum + d.minutes, 0);
			const minutes = baseMin + extra;
			out.push({
				minutes,
				baseMinutes: baseMin,
				plannedMinutes: plannedMin,
				time: formatClock(minutes),
				planned: formatClock(plannedMin),
				name,
				label: labels.get(name) ?? name,
				slots: Number.isInteger(s.slots) && s.slots > 0 ? s.slots : 1
			});
		}
		return out.sort((a, b) => a.minutes - b.minutes);
	}
	const parsed = parseDailyPost(post);
	return parsed ? parsed.shows.sort((a, b) => a.minutes - b.minutes) : null;
}

// Pre-delay anchor list for /delay add autocomplete, or null if daily-post.json isn't for `dayKey`.
export function dailyAnchorShows(post, dayKey) {
	if (!post || post.date !== dayKey) return null;
	if (Array.isArray(post.shows)) {
		return post.shows
			.map(s => {
				const baseMin = clockMinutes(s?.time);
				const plannedMin = clockMinutes(s?.planned ?? s?.time);
				const name = cleanTitle(s?.name);
				if (baseMin === null || plannedMin === null || !name) return null;
				return { minutes: plannedMin, time: formatClock(plannedMin), displayTime: formatClock(baseMin), name };
			})
			.filter(Boolean)
			.sort((a, b) => a.minutes - b.minutes);
	}
	const parsed = parseDailyPost(post);
	return parsed ? parsed.shows.map(s => ({ minutes: s.minutes, time: s.time, displayTime: s.time, name: s.name })) : null;
}
