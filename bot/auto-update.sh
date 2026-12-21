#!/usr/bin/env bash
# Automatic updates: run every 15 minutes by cron or a systemd timer (see README "Automatic updates").
#
#   bash auto-update.sh          check once; install a newer version if there is one
#   bash auto-update.sh --dry    only say what it would do
#
# Where updates come from: the release "bot-latest" of RyoTsushigawa/anime-schedule on GitHub, made by
# that repository's workflow bot-release.yml when the version in bot/package.json goes up. Its
# bot-update.json names the version and the zip's SHA-256; the zip is only installed if it matches.
#
# How: the normal update.sh (keeps the running version in previous-version/, never touches .env or
# the data), then a health check. If the bot isn't running steadily a minute later or hasn't logged in to Discord (.alive), rollback.sh puts
# the previous version back and that version is never tried again (.auto-update-skip).
#
# Pause automatic updates: touch .no-auto-update   (delete the file to resume)
# Log: auto-update.log in this folder (the last 500 lines are kept)
main() {
	set -euo pipefail
	cd "$(dirname "$0")"
	local base='https://github.com/RyoTsushigawa/anime-schedule/releases/download/bot-latest'
	local dry="${1:-}" log='auto-update.log' name='custom-commands'
	say() { printf '%s %s\n' "$(date '+%F %T')" "$*" | tee -a "$log"; }
	trim_log() { [ -f "$log" ] && tail -n 500 "$log" > "$log.tmp" && mv "$log.tmp" "$log" || true; }
	trap trim_log EXIT

	[ -f .no-auto-update ] && exit 0
	# one run at a time (a slow update must not meet the next timer run)
	exec 9> .auto-update.lock
	command -v flock > /dev/null && { flock -n 9 || exit 0; }
	for tool in curl node sha256sum unzip pm2; do
		command -v "$tool" > /dev/null || { say "Missing $tool: no automatic update."; exit 1; }
	done
	# D2: the bot needs Node 22; on an older one nothing is unpacked
	node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 22 ? 1 : 0)' \
		|| { say "Node $(node --version) is older than 22: no automatic update until Node 22 is installed."; exit 1; }

	local tmp; tmp="$(mktemp -d)"
	trap 'rm -rf "$tmp"; trim_log' EXIT
	# GitHub's release downloads redirect to its file servers; nothing else is followed
	if ! curl -fsSL --proto '=https' --max-time 30 --max-filesize 100000 -o "$tmp/manifest.json" "$base/bot-update.json"; then
		say 'Could not read bot-update.json from GitHub (network or no release yet). Trying again next time.'
		exit 0
	fi
	local check wanted sha file installed newer
	check="$(node -e '
		const fs = require("fs");
		const m = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
		if (!/^\d+\.\d+\.\d+$/.test(m.version) || !/^[0-9a-f]{64}$/.test(m.sha256) || !/^bot-update-[\w.-]+\.zip$/.test(m.file)) process.exit(1);
		const cur = JSON.parse(fs.readFileSync("./package.json", "utf8")).version;
		const a = m.version.split(".").map(Number), b = cur.split(".").map(Number);
		let newer = "no";
		for (let i = 0; i < 3; i++) if (a[i] !== b[i]) { newer = a[i] > b[i] ? "yes" : "no"; break; }
		console.log([m.version, m.sha256, m.file, cur, newer].join(" "));
	' "$tmp/manifest.json")" \
		|| { say 'bot-update.json is not in the expected form. Nothing was changed.'; exit 1; }
	read -r wanted sha file installed newer <<< "$check"
	[ "$newer" = yes ] || exit 0
	if [ -f .auto-update-skip ] && grep -qx "$wanted" .auto-update-skip; then exit 0; fi
	if [ "$dry" = --dry ]; then say "Would update $installed → $wanted ($file)."; exit 0; fi

	say "Update $installed → $wanted: downloading $file"
	curl -fsSL --proto '=https' --max-time 120 --max-filesize 20000000 -o "$tmp/$file" "$base/$file" \
		|| { say 'Download failed. Nothing was changed; trying again next time.'; exit 0; }
	echo "$sha  $tmp/$file" | sha256sum -c --status \
		|| { say 'The download does not match its SHA-256. Nothing was changed.'; exit 1; }

	if ! bash update.sh "$tmp/$file" >> "$log" 2>&1; then
		say "update.sh failed (see above). Going back to $installed."
		bash rollback.sh >> "$log" 2>&1 || say 'rollback.sh failed too: please look at the bot by hand.'
		echo "$wanted" >> .auto-update-skip
		exit 1
	fi

	# Health check: running a minute later, without restarting over and over
	restarts() { pm2 jlist 2> /dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const p=JSON.parse(s||"[]").find(p=>p.name===process.argv[1]);console.log(p?[p.pm2_env.status,p.pm2_env.restart_time].join(" "):"missing 0")})' "$name"; }
	sleep 10
	local first; first="$(restarts)"
	sleep 60
	local now; now="$(restarts)"
	read -r status1 count1 <<< "$first"
	read -r status2 count2 <<< "$now"
	if [ "$status2" != online ] || [ "$count2" -gt "$count1" ]; then
		say "Version $wanted is not running steadily ($status2, restarts $count1 → $count2). Going back to $installed."
		bash rollback.sh >> "$log" 2>&1 || say 'rollback.sh failed too: please look at the bot by hand.'
		echo "$wanted" >> .auto-update-skip
		exit 1
	fi
	# G14: and it really answers: the new version wrote .alive (logged in to Discord, its clock running) in the last
	# two minutes; a slow Discord login gets one more minute
	alive() { node -e '
		try { const a = JSON.parse(require("fs").readFileSync(".alive", "utf8"));
			process.exit(a.version === process.argv[1] && a.ready && Date.now() - Date.parse(a.at) < 120000 ? 0 : 1);
		} catch { process.exit(1); }' "$wanted"; }
	alive || { sleep 60; alive; } || {
		say "Version $wanted runs, but is not logged in to Discord (no fresh .alive). Going back to $installed."
		bash rollback.sh >> "$log" 2>&1 || say 'rollback.sh failed too: please look at the bot by hand.'
		echo "$wanted" >> .auto-update-skip
		exit 1
	}
	say "Updated to $wanted. The bot is running and logged in to Discord."
	exit 0
}
main "$@"
