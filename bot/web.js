// Small local editor for commands.json, served at http://localhost:PORT.
// Only listens on 127.0.0.1, so it is reachable from this PC only.
import { createServer } from 'node:http';
import { readCommands, saveCommand, deleteCommand } from './store.js';

// onChange: called after every save or delete, so the change goes live right away.
export function startWebUI(port, onChange = () => {}) {
	const send = (res, status, body, type = 'application/json') => {
		res.writeHead(status, { 'Content-Type': type + '; charset=utf-8' });
		res.end(type === 'application/json' ? JSON.stringify(body) : body);
	};

	const readBody = req =>
		new Promise((resolve, reject) => {
			let data = '',
				bytes = 0;
			req.setEncoding('utf8');
			req.on('data', chunk => {
				bytes += Buffer.byteLength(chunk);
				if (bytes > 128 * 1024) {
					reject(Object.assign(new Error('Request is too large'), { status: 413 }));
					return;
				}
				data += chunk;
			});
			req.on('error', reject);
			req.on('aborted', () => reject(new Error('Request was interrupted')));
			req.on('end', () => {
				try {
					resolve(JSON.parse(data || '{}'));
				} catch (e) {
					reject(e);
				}
			});
		});

	return createServer(async (req, res) => {
		// Block other websites from talking to this server (DNS rebinding / CSRF).
		if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) return send(res, 403, { error: 'Forbidden' });

		try {
			const url = new URL(req.url, 'http://localhost');
			if (req.method === 'GET' && url.pathname === '/') return send(res, 200, PAGE, 'text/html');
			if (req.method === 'GET' && url.pathname === '/api/commands') return send(res, 200, readCommands());

			if (url.pathname === '/api/commands' && (req.method === 'POST' || req.method === 'DELETE')) {
				if (!(req.headers['content-type'] || '').startsWith('application/json')) return send(res, 415, { error: 'JSON only' });
				const body = await readBody(req);
				if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: 'Expected a JSON object' });

				if (req.method === 'DELETE') {
					if (!deleteCommand(body.original)) return send(res, 404, { error: 'Command not found' });
					onChange();
					return send(res, 200, { ok: true });
				}

				const error = saveCommand(body.original, { name: body.name, text: body.text });
				if (error) return send(res, 400, { error });
				onChange();
				return send(res, 200, { ok: true });
			}
			send(res, 404, { error: 'Not found' });
		} catch (e) {
			send(res, e.status ?? (e instanceof SyntaxError || e instanceof TypeError ? 400 : 500), { error: e.message });
		}
	}).listen(port, '127.0.0.1', () => console.log(`Command editor: http://localhost:${port}`));
}

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Custom Commands</title>
<style>
	:root { --bg:#f4f5f7; --card:#fff; --text:#1e1f22; --muted:#6b6f76; --line:#dcdfe4; --accent:#5865f2; --danger:#d83c3e; --ok:#248046; }
	@media (prefers-color-scheme: dark) { :root { --bg:#1e1f22; --card:#2b2d31; --text:#f2f3f5; --muted:#a3a6aa; --line:#3f4147; } }
	* { box-sizing: border-box; }
	body { margin:0; background:var(--bg); color:var(--text); font:15px/1.45 system-ui, sans-serif; }
	main { max-width:760px; margin:0 auto; padding:24px 16px 64px; }
	h1 { font-size:22px; margin:0 0 4px; }
	.sub { color:var(--muted); margin:0 0 20px; }
	.card { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:16px; margin-bottom:12px; }
	label { display:block; font-size:12px; font-weight:600; text-transform:uppercase; letter-spacing:.04em; color:var(--muted); margin:0 0 4px; }
	.name { display:flex; align-items:center; border:1px solid var(--line); border-radius:6px; background:var(--bg); margin-bottom:12px; }
	.name span { padding:0 0 0 10px; color:var(--muted); font-weight:600; }
	input, textarea { width:100%; font:inherit; color:inherit; background:var(--bg); border:1px solid var(--line); border-radius:6px; padding:8px 10px; }
	.name input { border:0; padding-left:2px; background:transparent; }
	textarea { min-height:110px; resize:vertical; }
	input:focus, textarea:focus { outline:2px solid var(--accent); outline-offset:-1px; }
	.row { display:flex; gap:8px; align-items:center; margin-top:10px; flex-wrap:wrap; }
	button { font:inherit; font-weight:600; border:0; border-radius:6px; padding:7px 14px; cursor:pointer; color:#fff; background:var(--accent); }
	button.del { background:transparent; color:var(--danger); border:1px solid var(--danger); }
	button:disabled { opacity:.5; cursor:default; }
	.msg { font-size:13px; color:var(--muted); }
	.msg.err { color:var(--danger); } .msg.ok { color:var(--ok); }
	.tag { font-size:12px; color:var(--muted); }
	.new { border-style:dashed; }
</style>
</head>
<body>
<main>
	<h1>Custom Commands</h1>
	<p class="sub">Changes go live in Discord a few seconds after you save.</p>
	<div id="list"></div>
</main>
<template id="tpl">
	<div class="card">
		<label>Command name</label>
		<div class="name"><span>/</span><input class="n" maxlength="32" placeholder="rules" autocomplete="off"></div>
		<label>Message</label>
		<textarea class="t" maxlength="2000" placeholder="What the bot should post"></textarea>
		<div class="row">
			<button class="save">Save</button>
			<button class="del">Delete</button>
			<span class="tag"></span>
			<span class="msg"></span>
		</div>
	</div>
</template>
<script>
const list = document.getElementById('list');
const tpl = document.getElementById('tpl');

async function api(method, body) {
	const res = await fetch('/api/commands', {
		method, headers: { 'Content-Type': 'application/json' },
		body: body && JSON.stringify(body)
	});
	const data = await res.json();
	if (!res.ok) throw new Error(data.error || 'Something went wrong');
	return data;
}

function card(cmd) {
	const el = tpl.content.firstElementChild.cloneNode(true);
	const n = el.querySelector('.n'), t = el.querySelector('.t'), msg = el.querySelector('.msg');
	const save = el.querySelector('.save'), del = el.querySelector('.del');
	const isNew = !cmd;
	n.value = cmd?.name || '';
	t.value = cmd?.text || '';
	if (isNew) { el.classList.add('new'); save.textContent = 'Add command'; del.hidden = true; }
	const extras = [cmd?.embed && 'has embed', cmd?.reactions?.length && 'reactions ' + cmd.reactions.join(' '), cmd?.roleButtons?.length && cmd.roleButtons.length + ' role button(s)'].filter(Boolean);
	if (extras.length) el.querySelector('.tag').textContent = '(' + extras.join(', ') + ', kept on save)';

	const status = (text, cls = '') => { msg.textContent = text; msg.className = 'msg ' + cls; };

	save.onclick = async () => {
		save.disabled = true; status('Saving...');
		try {
			await api('POST', { original: cmd?.name, name: n.value, text: t.value });
			await load();
		} catch (e) { status(e.message, 'err'); save.disabled = false; }
	};
	del.onclick = async () => {
		if (!confirm('Delete /' + cmd.name + '?')) return;
		try { await api('DELETE', { original: cmd.name }); await load(); }
		catch (e) { status(e.message, 'err'); }
	};
	return el;
}

async function load() {
	const cmds = await fetch('/api/commands').then(r => r.json());
	list.replaceChildren(card(null), ...cmds.map(card));
}
load();
</script>
</body>
</html>`;
