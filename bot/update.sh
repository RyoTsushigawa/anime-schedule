#!/usr/bin/env bash
# Install or update the bot and (re)start it with pm2.
#
#   bash update.sh                  first-time setup: install packages and start
#   bash update.sh path/to/update.zip
#                                   update: keeps the current version in previous-version/,
#                                   unpacks the update, installs packages, restarts
#
# If an update breaks something: bash rollback.sh
#
# Everything runs inside main() so bash has read the whole script before the update
# replaces this file.
main() {
	set -e
	local archive=''
	if [ -n "${1:-}" ]; then
		[ -f "$1" ] || { echo "Can't find $1"; exit 1; }
		archive="$(cd -- "$(dirname -- "$1")" && pwd)/$(basename -- "$1")"
	fi
	cd "$(dirname "$0")"

	if [ -n "$archive" ]; then
		command -v unzip > /dev/null || { echo "Please install unzip first (e.g. sudo apt install unzip)"; exit 1; }
		unzip -tq "$archive" > /dev/null || { echo 'The update zip is damaged. Nothing was changed.'; exit 1; }
		command -v python3 > /dev/null || { echo 'Python 3 is required to safely check update archives.'; exit 1; }
		# Reject unexpected filesystem targets and paths before touching the running bot.
		# In particular, never let an archive overwrite .env, data, or files outside this directory.
		if ! python3 - "$archive" <<'PYZIP'
import sys, zipfile, pathlib
with zipfile.ZipFile(sys.argv[1]) as archive:
    members = archive.infolist()
    forbidden = {'.env', 'previous-version', 'backups', 'node_modules', 'commands.json',
                 'autoreact.json', 'rolebuttons.json', 'tickets.json', 'wheels.json',
                 'birthdays.json', 'status.json', 'bill.json', 'schedule.json', 'settings.json', 'shifts.json'}
    allowed = {'bot.js', 'store.js', 'web.js', 'env.js', 'data.js', 'reply.js', 'roles.js',
               'package.json', 'package-lock.json', 'start.bat', 'update.sh',
               'rollback.sh', 'auto-update.sh', 'README.md', '.env.example'}
    for item in members:
        name = item.filename.rstrip('/')
        path = pathlib.PurePosixPath(name)
        if item.is_dir() and name in ('features', 'tests'):
            continue
        if (not name or name.startswith('/') or chr(92) in name or '..' in path.parts
                or path.parts[0] in forbidden or name.startswith('.') and name != '.env.example'
                or (path.parts[0] not in ('features', 'tests') and name not in allowed)
                or (path.parts[0] in ('features', 'tests') and (len(path.parts) != 2 or not name.endswith(('.js', '.mjs'))))
                or ((item.external_attr >> 16) & 0o170000) == 0o120000):
            sys.exit(f'Unsafe update ZIP entry: {item.filename}')
PYZIP
		then
			echo 'Update refused. Nothing was changed.'
			exit 1
		fi
		case "$archive" in "$PWD/previous-version/"*) echo 'Move the update zip out of previous-version first.'; exit 1;; esac

		# Keep exactly one copy: the version that is running now.
		rm -rf previous-version
		mkdir previous-version
		find . -mindepth 1 -maxdepth 1 ! -name previous-version ! -name backups ! -name node_modules ! -name '*.zip' \
			-exec cp -r {} previous-version/ \;
		echo "Current version saved in previous-version/"

		# An update must never replace the host's settings, saved data or credentials.
		# (unzip warns about every protected name the zip doesn't contain; those lines are hidden.)
		local output
		if ! output="$(unzip -o -q "$archive" -d . -x '.env' '*/.env' \
			'commands.json' 'autoreact.json' 'rolebuttons.json' 'tickets.json' 'wheels.json' \
			'birthdays.json' 'status.json' 'bill.json' 'schedule.json' 'settings.json' 'shifts.json' \
			'node_modules/*' 'previous-version/*' 'backups/*' 2>&1)"; then
			printf '%s\n' "$output"
			echo "Unpacking failed. The previous version is in previous-version/; go back with: bash rollback.sh"
			exit 1
		fi
		printf '%s\n' "$output" | grep -v 'excluded filename not matched' || true
		# Birthdays were taken out of the bot (handled elsewhere now): their code goes, and so do the
		# saved birthdays, also from the rollback copy. That copy's import list is emptied rather than
		# deleted, so a rollback still starts, just without anyone's birthday.
		rm -f features/birthday.js features/birthday-import.js
		if [ -f previous-version/features/birthday-import.js ]; then
			echo 'export const IMPORTED = {};' > previous-version/features/birthday-import.js
		fi
		echo "Update unpacked"
	fi

	# The bot token and the delay key: readable only by the user the bot runs as
	[ -f .env ] && chmod 600 .env
	[ -f previous-version/.env ] && chmod 600 previous-version/.env

	# Skip npm install on code-only updates when dependencies haven't changed and node_modules is already intact.
	local need_install=1
	if [ -n "$archive" ] && [ -d node_modules/discord.js ] && [ -f previous-version/package.json ]; then
		if node -e '
			const fs = require("fs");
			const a = JSON.parse(fs.readFileSync("./package.json", "utf8")).dependencies || {};
			const b = JSON.parse(fs.readFileSync("./previous-version/package.json", "utf8")).dependencies || {};
			process.exit(JSON.stringify(a) === JSON.stringify(b) ? 0 : 1);
		' 2>/dev/null; then
			need_install=0
			echo "Dependencies unchanged, skipping npm install"
		fi
	fi
	if [ "$need_install" -eq 1 ]; then
		# "npm install" keeps the packages that are already there, so a failed install
		# (no network, old npm) can't leave the bot without any packages.
		if ! npm install --omit=dev --no-audit --no-fund; then
			echo "Installing the packages failed (see above). The bot was NOT restarted."
			echo "Fix the problem and run this script again, or go back with: bash rollback.sh"
			exit 1
		fi
	fi

	if pm2 describe custom-commands > /dev/null 2>&1; then
		pm2 restart custom-commands
	else
		pm2 start bot.js --name custom-commands --max-memory-restart 300M
	fi
	pm2 save
	echo "Done. Check the log with: pm2 logs custom-commands --lines 20"
	exit 0
}
main "$@"
