#!/usr/bin/env bash
# Go back to the version saved by the last update (previous-version/).
#
#   bash rollback.sh              restores the code; keeps today's data (commands, settings)
#   bash rollback.sh --with-data  also restores the data from before the update
#
# Everything runs inside main() so bash has read the whole script before files are replaced.
main() {
	set -e
	cd "$(dirname "$0")"
	[ -d previous-version ] || { echo "No previous-version/ found, nothing to roll back to."; exit 1; }

	data='backups commands.json autoreact.json rolebuttons.json tickets.json wheels.json birthdays.json status.json bill.json schedule.json settings.json shifts.json cases.json people-ids.json absent-undo.json strichliste.json .env auto-update.log .auto-update-skip .auto-update.lock .no-auto-update'
	for item in previous-version/* previous-version/.[!.]*; do
		[ -e "$item" ] || continue
		name=$(basename "$item")
		if [ "$1" != "--with-data" ] && [[ " $data " == *" $name "* ]]; then continue; fi
		rm -rf "./$name"
		cp -r "$item" "./$name"
	done
	echo "Previous version restored$([ "$1" = "--with-data" ] && echo ' (including data)')"

	npm install --omit=dev --no-audit --no-fund || echo "Installing the packages failed (see above); restarting with the packages that are there."
	pm2 restart custom-commands
	echo "Done. Check the log with: pm2 logs custom-commands --lines 20"
	exit 0
}
main "$@"
