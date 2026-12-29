// B17: at 09:10 (Berlin) the bot looks once whether today's Daily Post went out (daily-post.json carries today's
// date) and whether the votes helper's /health is fine. Only when something is wrong does it write to the restart
// notice channel (/settings restart-notice). It only reads; the Daily Post itself is never touched.
// D4: the same channel hears once when the weekday commands haven't synced for over an hour.
// H1: and once when today's plan has read differently on the site, in the Daily Post, the status or the weekday
// command for 30 minutes (plan-check.js); the same check as /abgleich.
import { SITE, jsonStore } from '../data.js';
import { dailyPost, loadDailyPost } from './site-daily.js';
import { now } from './status.js';
import { syncTrouble } from './week-commands.js';
import { checkToday, differenceNotice } from './plan-check.js';

const HEALTH = 'https://anime-season-preview-votes.shigeruhagano.workers.dev/health';
const CHECK_AT = 9 * 60 + 10;
const store = jsonStore('watchdog', { checked: null, syncWarned: null, plan: {} });
// H1: today's plan compared every 10 minutes from 09:15 (the Daily Post is out by then)
const PLAN_EVERY = 10 * 60000;
let planChecked = 0;
const HOUR = 3600000;

export function morningProblems(today, post, health) {
	const problems = [];
	if (post?.date !== today) problems.push(`Der Daily Post fehlt: daily-post.json ist ${post?.date ? `vom ${post.date}` : 'nicht lesbar'}.`);
	if (!health?.ok) problems.push(`Der Votes-Helfer meldet sich nicht gesund (/health: ${health?.error || health?.status || 'ok fehlt'}).`);
	return problems;
}

async function readHealth() {
	try {
		// the helper answers only the site's Origin, as for the daily Wartung check
		const res = await fetch(HEALTH, { headers: { Origin: new URL(SITE).origin }, signal: AbortSignal.timeout(10000) });
		return res.ok ? await res.json() : { ok: false, status: `HTTP ${res.status}` };
	} catch (e) {
		return { ok: false, error: e.message };
	}
}

// The notice for a sync failing since `trouble.since`, once per streak (warned = the streak already told).
export function syncNotice(trouble, warned, at = Date.now()) {
	if (!trouble || trouble.since === warned || at - Date.parse(trouble.since) < HOUR) return null;
	return `⚠️ **Tagesbefehle**\nDer Abgleich mit der Seite klappt seit über einer Stunde nicht: ${trouble.error}`;
}

export async function tell(client, channelIds, content, what) {
	for (const id of channelIds) {
		const channel = await client.channels.fetch(id).catch(() => null);
		await channel?.send({ content, allowedMentions: { parse: [] } }).catch(e => console.error(`${what} message failed:`, e.message));
	}
}

// Runs every minute from settings.js (which knows the notice channels); does something once a day.
export async function morningCheck(client, channelIds) {
	const trouble = syncTrouble();
	const notice = syncNotice(trouble, store.data.syncWarned);
	if (notice) {
		store.data.syncWarned = trouble.since;
		store.save();
		await tell(client, channelIds, notice, 'Sync notice');
	}
	const n = now();
	if (n.minutes >= CHECK_AT + 5 && Date.now() - planChecked >= PLAN_EVERY) {
		planChecked = Date.now();
		const check = await checkToday();
		if (!check.error) {
			store.data.plan ??= {};
			const before = JSON.stringify(store.data.plan);
			const notice = differenceNotice(store.data.plan, check);
			if (JSON.stringify(store.data.plan) !== before) store.save();
			if (notice) await tell(client, channelIds, notice, 'Plan check');
		}
	}
	if (n.minutes < CHECK_AT || store.data.checked === n.key) return;
	store.data.checked = n.key;
	store.save();
	await loadDailyPost(true);
	const problems = morningProblems(n.key, dailyPost(), await readHealth());
	if (!problems.length) return;
	await tell(client, channelIds, `⚠️ **Morgen-Check**\n${problems.map(p => `- ${p}`).join('\n')}`, 'Morning check');
}
