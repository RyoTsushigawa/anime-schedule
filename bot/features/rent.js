// "Bocchi mieten" from the Taler-Shop on the site: someone's saying in the bot's status for one day. The votes helper has the
// rented days (no sign-in, they are public anyway); read once an hour, days can only be rented from tomorrow on.
import { SITE } from '../data.js';

const URL_DAYS = 'https://anime-season-preview-votes.shigeruhagano.workers.dev/shop/bocchi';
const HOUR = 60 * 60 * 1000;
let days = [];
let next = 0;

export const rentLine = key => days.find(d => d.day === key)?.text ?? '';

export async function loadRent(refresh = () => {}) {
	if (Date.now() < next) return;
	next = Date.now() + HOUR;
	try {
		// the helper answers only the site's Origin
		const res = await fetch(URL_DAYS, { headers: { Origin: new URL(SITE).origin }, signal: AbortSignal.timeout(10000) });
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		const list = (await res.json()).days;
		if (!Array.isArray(list)) throw new Error('no list');
		days = list.filter(d => typeof d?.day === 'string' && typeof d.text === 'string');
		refresh();
	} catch (e) {
		next = Date.now() + HOUR / 6; // the days read before stay
		console.error('Reading the rented status days failed:', e.message);
	}
}
