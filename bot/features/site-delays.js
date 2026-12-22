// Delays ("Verspätungen") from the group's schedule site (https://ryotsushigawa.github.io/anime-schedule/).
// The site keeps them in moves.json on GitHub. The bot reads that file at most every ten minutes
// (one small request, well inside GitHub's limit of 60 an hour without a login), so the status can
// shift today's times. /delay (delay.js) saves new ones through the site's helper.
//
// A delay: { id, day: "YYYY-MM-DD", show, at: "20:00", title, minutes, reason }. From `at` on,
// every show of that day comes `minutes` later; several delays add up. Older delays without `at`
// are skipped.
import { planMinutes } from '../data.js';

const FILE = 'https://api.github.com/repos/RyoTsushigawa/anime-schedule/contents/moves.json?ref=main';
// every ten minutes; hourly when the site nudges the bot on every change (site-signal.js, SIGNAL_CHANNEL)
let EVERY_MS = 10 * 60 * 1000;
export const checkEvery = ms => {
	EVERY_MS = ms;
};

let delays = [];
let moves = [];
let reasons = []; // the reasons the group kept with "Merken" on the site
let absent = []; // planned absences from the site's calendar (/abwesend)
let absentRules = []; // recurring absences from the site ("Wiederkehrend"): { person, weekdays (0 = Monday), start, end?, from?, until? }
let absentShows = []; // away for single episodes only ("Nur einzelne Folgen" on the site): { day, person, show, title }
let checked = 0;
let inFlight = null;
let lastSuccess = 0;
let lastError = null;
let etag = null;
const listeners = new Set();

let extraReasons = []; // custom delay reasons saved via /delay add merken:true
const LINKISH = /https?:|www\.|discord\.gg|\]\(|[a-z0-9-]+\.(com|net|org|de|gg|io|ly|me|xyz|ru|co)\b|@(everyone|here)/i;

export function cleanDelayReason(text) {
	const value = String(text ?? '')
		.replace(/[<>]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
	if (!value || value.length > 80 || LINKISH.test(value)) return null;
	return value;
}

export function setExtraReasons(list) {
	extraReasons = Array.isArray(list) ? [...new Set(list.map(cleanDelayReason).filter(Boolean))].slice(0, 100) : [];
}

export function allReasons() {
	return [...new Set([...reasons, ...extraReasons])];
}

// Takes the whole moves.json (from GitHub, or the helper's answer after /delay saved).
export function setFile(file) {
	if (Array.isArray(file?.reasons)) reasons = file.reasons.filter(r => typeof r === 'string' && r.trim());
	absent = Array.isArray(file?.absent) ? file.absent.filter(x => x && typeof x.day === 'string' && Array.isArray(x.people)) : [];
	absentRules = Array.isArray(file?.absentRules)
		? file.absentRules.filter(r => r && typeof r.person === 'string' && Array.isArray(r.weekdays) && typeof r.start === 'string')
		: [];
	absentShows = Array.isArray(file?.absentShows)
		? file.absentShows.filter(x => x && typeof x.day === 'string' && typeof x.person === 'string')
		: [];
	setDelays(file?.delays);
	setMoves(file?.moves);
}
export const randomReason = () => {
	const pool = allReasons();
	return pool.length ? pool[Math.floor(Math.random() * pool.length)] : 'Keine Angabe';
};

// Replaces what's known and tells the status.
export function setDelays(list) {
	const next = Array.isArray(list) ? list.filter(d => d && typeof d.day === 'string' && Number.isInteger(d.minutes)) : [];
	const changed = JSON.stringify(next) !== JSON.stringify(delays);
	delays = next;
	if (changed) for (const listener of listeners) listener();
}
export const onDelaysChange = listener => listeners.add(listener);
export const allMoves = () => moves;
export const scheduleSyncHealth = () => ({ lastSuccess, lastError });
export function setMoves(list) {
	const next = Array.isArray(list) ? list.filter(m => m && typeof m.show === 'string') : [];
	const changed = JSON.stringify(next) !== JSON.stringify(moves);
	moves = next;
	if (changed) for (const listener of listeners) listener();
}

// Asks GitHub again if the last answer is older than ten minutes (or `force`). Never throws:
// without an answer the last known delays stay.
export async function loadDelays(force = false) {
	// A slash command can request a forced refresh during the minute tick.
	// Share the in-flight request instead of issuing duplicate GitHub API calls.
	if (inFlight) return inFlight;
	if (!force && Date.now() - checked < EVERY_MS) return delays;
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
				// No delays saved means no "delays" list at all (the helper leaves it out), so only moves is required
				if (!body || !Array.isArray(body.moves) || (body.delays !== undefined && !Array.isArray(body.delays)))
					throw Error('Invalid schedule response');
				const nextEtag = res.headers?.get?.('etag');
				if (nextEtag) etag = nextEtag;
				setFile(body);
				lastSuccess = Date.now();
				lastError = null;
			} else if (res.status === 404) {
				lastError = 'moves.json not found';
			} else throw Error(`Website schedule HTTP ${res.status}`);
		} catch (e) {
			lastError = e.message;
			console.error('Reading the schedule delays failed:', e.message);
		}
		return delays;
	})().finally(() => {
		inFlight = null;
	});
	return inFlight;
}

const clock = text => {
	const m = /^(\d{1,2}):(\d{2})$/.exec(String(text ?? ''));
	return m && +m[1] < 24 && +m[2] < 60 ? planMinutes(+m[1], +m[2]) : null;
};

// The day's delays with `start` in minutes after the evening's midnight (planMinutes), for the status.
export function delaysOn(key) {
	return delays.filter(d => d.day === key && clock(d.at) !== null).map(d => ({ ...d, start: clock(d.at) }));
}
export const allDelaysOn = key => delays.filter(d => d.day === key);
export const allAbsent = () => absent;
export const allAbsentRules = () => absentRules;
export const allAbsentShows = () => absentShows;
