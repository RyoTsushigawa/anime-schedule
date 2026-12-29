// Wartung: what the site depends on and when something counts as a problem. Shared by the Plan (the status in
// Wartung and the ⚠ on Mehr, app-health.js) and the daily check on GitHub (tools/health-check.mjs), so both judge
// the same way. A problem (warn, error) is only what needs a person; what the next run puts right by itself stays ok,
// with `wait` saying what is coming. Only reads: GitHub's run list, the site's own data files, the helpers' addresses.
const HealthCore = (() => {
  const H = 3600000;
  // the background jobs (.github/workflows), how often they should run (hours) and what they keep fresh;
  // every: 0 runs only on a change (the helpers' deploys): only a failure counts, never "overdue"
  const JOBS = [
    {
      file: 'morning.yml',
      name: 'Morgenlauf',
      what: 'Guckplan-Sicherung, Spielberichte, Börsenkurse und LiveChart-Status am Morgen',
      every: 24
    },
    {
      file: 'daily-status.yml',
      name: 'LiveChart-Status',
      what: 'Pausen, ihre Gründe und nächste Folgen am Nachmittag',
      every: 24
    },
    {
      file: 'discord-daily.yml',
      name: 'Daily Post',
      what: 'der Zeitplan-Post am Morgen und nach jeder Planänderung',
      every: 24,
      urgent: true // one failure already counts: today's post is missing
    },
    { file: 'boerse-prices.yml', name: 'Börsenkurse', what: 'die täglichen Kurse der Anime-Börse', every: 24 },
    { file: 'trailers.yml', name: 'Trailer-Listen', what: 'die YouTube-Playlists der Season', every: 96 },
    { file: 'scout-data.yml', name: 'Gegner-Scout', what: 'die Spielberichte am Wochenende abends', every: 168 },
    { file: 'season-livechart-refresh.yml', name: 'Season-Katalog', what: 'die Anime der nächsten Season', every: 168 },
    {
      file: 'schedule-delays-deploy.yml',
      name: 'Speicher-Helfer veröffentlichen',
      what: 'Speicher- und MyAnimeList-Helfer auf Cloudflare nach einer Änderung',
      every: 0
    },
    // H4: GitHub's own Pages run (it has no file, so its id); it can only be run again, not started anew
    {
      file: '393313079',
      name: 'Website veröffentlichen',
      what: 'die Seite auf GitHub Pages nach jeder Änderung auf main',
      every: 0,
      rerunOnly: true
    },
    { file: 'bot-release.yml', name: 'Bot veröffentlichen', what: 'die neue Bot-Version zum Selbst-Update', every: 0 },
    {
      file: 'season-votes-deploy.yml',
      name: 'Abstimmungs-Helfer veröffentlichen',
      what: 'der Abstimmungs-Helfer auf Cloudflare nach einer Änderung',
      every: 0
    }
  ];
  // GitHub often starts scheduled jobs hours late or skips a turn: overdue only after twice the interval plus half a day
  const overdueAfter = job => (job.every * 2 + 12) * H;
  const ago = (t, now = Date.now()) => {
    const ms = now - t;
    if (!Number.isFinite(ms)) return 'unbekannt';
    if (ms < 90 * 60000) return 'vor ' + Math.max(1, Math.round(ms / 60000)) + ' Min.';
    if (ms < 36 * H) return 'vor ' + Math.round(ms / H) + ' Std.';
    return 'vor ' + Math.round(ms / (24 * H)) + ' Tagen';
  };
  const FAILED = ['failure', 'timed_out', 'startup_failure'];
  // runs: the job's latest runs from GitHub, newest first
  function jobState(job, runs, now = Date.now()) {
    runs = (runs || []).filter(r => r && r.created_at);
    const done = runs.filter(r => r.status === 'completed');
    const lastOk = done.find(r => r.conclusion === 'success');
    const okAt = lastOk ? Date.parse(lastOk.updated_at || lastOk.created_at) : NaN;
    const failedSince = done.filter(
      r => FAILED.includes(r.conclusion) && (!lastOk || Date.parse(r.created_at) > Date.parse(lastOk.created_at))
    );
    const busy = runs.some(r => r.status !== 'completed');
    const last = done[0];
    const overdue = !lastOk || now - okAt > overdueAfter(job);
    // one failure of a scheduled job: its next turn tries again, so nobody has to do anything yet
    const retries = job.every && !job.urgent && failedSince.length === 1 && !overdue;
    let level = 'ok',
      text = lastOk
        ? 'zuletzt gelaufen ' + ago(okAt, now)
        : job.every
          ? 'noch kein Lauf bekannt'
          : 'läuft bei der nächsten Änderung';
    if (failedSince.length) {
      level = retries ? 'ok' : 'error';
      text =
        'fehlgeschlagen ' +
        ago(Date.parse(failedSince[0].created_at), now) +
        (failedSince.length > 1 ? ' (' + failedSince.length + '× hintereinander)' : '') +
        (lastOk ? ' · zuletzt erfolgreich ' + ago(okAt, now) : '');
    } else if (job.every && overdue) {
      level = 'warn';
      text = lastOk ? 'überfällig · zuletzt erfolgreich ' + ago(okAt, now) : 'noch nie erfolgreich gelaufen';
    }
    if (busy) text += ' · läuft gerade';
    // one restart: the failed run once more (not already retried), or a fresh start when it is overdue
    const restart =
      (level === 'ok' && !retries) || busy
        ? null
        : failedSince.length && (last.run_attempt || 1) < 2 && FAILED.includes(last.conclusion)
          ? { kind: 'rerun', run: last.id }
          : job.rerunOnly
            ? null
            : { kind: 'dispatch', file: job.file };
    const fix =
      level === 'ok'
        ? ''
        : restart
          ? '„Nochmal starten“ in Mehr › Wartung; hilft das nicht, steht der Grund im Protokoll.'
          : 'Die nächste Änderung auf main (spätestens der nächtliche Cache-Lauf) startet es neu; der Grund steht im Protokoll.';
    return {
      id: 'job:' + job.file,
      group: 'jobs',
      name: job.name,
      what: job.what,
      level,
      text,
      url: (failedSince[0] || last)?.html_url || '',
      restart,
      fix,
      ...(retries && {
        pending: true,
        wait: job.name + ' hat einmal nicht geklappt, der nächste Lauf versucht es wieder.'
      })
    };
  }
  // the PC's German run does the work once the site's stream data is this old (tools/weekly-run.mjs), and is missed
  // from PC_LATE_DAYS on
  const PC_DUE_DAYS = 6,
    PC_LATE_DAYS = 10;
  const pcNext = (generated, now) => {
    const due = Date.parse(generated || '') + PC_DUE_DAYS * 24 * H;
    return !Number.isFinite(due) || due <= now
      ? ''
      : new Date(due).toLocaleDateString('de-DE', {
          weekday: 'short',
          day: 'numeric',
          month: 'numeric',
          timeZone: 'Europe/Berlin'
        });
  };
  // the site's own data files: how old their stand is
  // fix: what to do about it, in Wartung and the warning message (only shown when something is wrong)
  const PC_FIX = 'Am PC im Repo-Ordner: node tools\\weekly-run.mjs --force, danach tools\\last-run.log lesen.';
  const DATA = [
    // the Sunday PC run refreshes the status too but only stamps "generated": that counts as well (like the Plan reads it)
    {
      id: 'data:livechart',
      name: 'Pausen & Stream-Status (LiveChart)',
      file: 'streams-de.json',
      field: 'statusUpdated',
      fallback: 'generated',
      warn: 36,
      error: 96,
      wait: 'Pausen und Stream-Status holt der nächste Morgenlauf nach.',
      why: 'Pausen und ihre Gründe können fehlen oder veraltet sein.',
      fix: 'Kommt mit dem nächsten Morgenlauf von selbst; sonst dort „Nochmal starten“.'
    },
    {
      id: 'data:streams',
      name: 'Stream-Links (wöchentlicher PC-Lauf)',
      file: 'streams-de.json',
      field: 'generated',
      details: 'pcRefresh',
      warn: PC_LATE_DAYS * 24,
      error: 15 * 24,
      title: days => 'PC-Lauf fehlt seit ' + days + ' Tagen',
      why: 'Neue deutsche Stream-Links kommen gerade nicht an.',
      fix: 'PC einschalten, der Rest läuft allein. War er an, steht der Grund in Wartung unter „Alles ansehen“ beim PC-Lauf.'
    },
    // also: the PC run's own count (streams-de.json pcRefresh), to tell lost data from not yet checked
    {
      id: 'data:season-wo',
      name: 'Deutsche Anbieter (nächste Season)',
      file: 'seasons.json',
      also: 'streams-de.json',
      coverage: 'next-season',
      why: 'Die Werte kommen vom LiveChart-Lauf auf dem PC in Deutschland. „Ohne genutzten Dienst“ ist ein geprüftes Ergebnis; „ungeprüft“ wartet noch auf den PC-Lauf.',
      fix: PC_FIX
    },
    {
      id: 'data:seasons',
      name: 'Season-Katalog',
      file: 'seasons.json',
      field: 'generated',
      warn: 9 * 24,
      error: 21 * 24,
      why: 'Season Preview, Season Club und „Startet bald“ zeigen vielleicht nicht die neuesten Anime.',
      fix: 'Beim Season-Katalog „Nochmal starten“.'
    }
  ];
  // what dataState needs from a data file: the whole file, or only its stamp field (both callers use this, so they agree)
  const dataInput = (entry, json, also) =>
    entry.also
      ? json && { ...json, pcRefresh: also?.pcRefresh, pcGenerated: also?.generated }
      : entry.coverage || entry.details || entry.fallback
        ? json
        : json?.[entry.field];
  function dataState(entry, stamp, now = Date.now()) {
    if (entry.coverage === 'next-season') {
      const seasonMonth = { winter: 0, spring: 3, summer: 6, fall: 9 };
      const next = Object.entries(stamp?.seasons || {})
        .map(([key, shows]) => {
          const m = /^(winter|spring|summer|fall)-(\d{4})$/.exec(key);
          return m ? { key, start: Date.UTC(Number(m[2]), seasonMonth[m[1]], 1), shows } : null;
        })
        .filter(x => x && x.start > now)
        .sort((a, b) => a.start - b.start)[0];
      // the next season is only read in the current season's last month (tools/season-window.mjs)
      if ((!next || !Array.isArray(next.shows)) && new Date(now).getUTCMonth() % 3 !== 2)
        return {
          id: entry.id,
          group: 'data',
          name: entry.name,
          level: 'ok',
          text: 'Kommt im letzten Monat der Season dran',
          why: ''
        };
      if (!next || !Array.isArray(next.shows))
        return {
          id: entry.id,
          group: 'data',
          name: entry.name,
          level: 'warn',
          text: 'Nächste Season nicht im Katalog',
          why: entry.why,
          fix: 'Beim Season-Katalog „Nochmal starten“.'
        };
      // from the 15th of the season's last month the PC run reads them every week (tools/build-streams.mjs)
      const weekly = new Date(now).getUTCMonth() % 3 === 2 && new Date(now).getUTCDate() >= 15;
      const limit = (weekly ? 8 : 35) * 24 * H,
        supported = new Set(['C', 'N', 'AM', 'D+', 'Y', 'H']);
      const isChecked = s => {
        const t = Date.parse(s.woChecked || '');
        return Number.isFinite(t) && t <= now + 5 * 60000 && now - t <= limit;
      };
      // short-form anime never go into the plan, so they don't count here
      const shows = next.shows.filter(s => !s.short),
        checked = shows.filter(isChecked);
      const withService = checked.filter(s => supported.has(String(s.wo || '').trim())).length;
      const noService = checked.length - withService,
        unchecked = shows.length - checked.length;
      const latest = Math.max(0, ...checked.map(s => Date.parse(s.woChecked || '')).filter(Number.isFinite));
      // the next PC run reads these too, and a missed run has its own warning (data:streams). Only when a run since the
      // reading began left most of them out is something wrong with the run itself
      const today = new Date(now),
        since = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), weekly ? 15 : 1);
      const level = unchecked * 2 > shows.length && Date.parse(stamp?.pcGenerated || '') >= since ? 'warn' : 'ok';
      const pcDay = pcNext(stamp?.pcGenerated, now);
      // the PC run checked more than seasons.json still has: lost when saving, not waiting for the PC
      // compared in the PC's own 28-day window: an old check it skipped (weekly here) is stale, not lost (Dec 2026)
      const inPcWindow = s => {
        const t = Date.parse(s.woChecked || '');
        return Number.isFinite(t) && t <= now + 5 * 60000 && now - t <= 28 * 24 * H;
      };
      const pc = stamp?.pcRefresh?.upcomingSeason,
        lost = unchecked && pc?.key === next.key && pc.checked > next.shows.filter(inPcWindow).length;
      const text =
        next.key.replace('-', ' ') +
        ': ' +
        withService +
        '/' +
        shows.length +
        ' mit genutztem Dienst · ' +
        noService +
        ' ohne · ' +
        unchecked +
        (lost ? ' fehlen (der PC-Lauf hatte ' + pc.checked + ' geprüft)' : ' ungeprüft') +
        (latest ? ' · zuletzt geprüft ' + ago(latest, now) : '');
      const why = lost
        ? 'Die Anbieter wurden vom PC-Lauf geprüft, fehlen aber in seasons.json: beim Speichern verloren gegangen, nicht ungeprüft. Der nächste PC-Lauf schreibt sie wieder.'
        : weekly
          ? 'Vor dem Season-Start prüft der PC-Lauf jede Woche, und seit über 8 Tagen ist das nicht passiert: PC aus, Lauf fehlgeschlagen oder ein altes tools/build-streams.mjs auf dem PC.'
          : entry.why;
      return {
        id: entry.id,
        group: 'data',
        name: entry.name,
        level,
        text,
        why: level === 'ok' ? '' : why,
        fix: level === 'ok' ? '' : entry.fix,
        ...(unchecked &&
          level === 'ok' && {
            pending: true,
            wait:
              unchecked +
              ' Anime der nächsten Season prüft der PC-Lauf' +
              (pcDay ? ' ab ' + pcDay : ', sobald der PC an ist.')
          })
      };
    }
    const file = stamp && typeof stamp === 'object' ? stamp : null;
    const metadata = entry.details && file ? file[entry.details] : null;
    // with a fallback the newer of the two stamps counts
    const stamps = file
      ? [entry.field, entry.fallback]
          .filter(Boolean)
          .map(key => Date.parse(file[key] || ''))
          .filter(Number.isFinite)
      : [Date.parse(stamp || '')].filter(Number.isFinite);
    const t = stamps.length ? Math.max(...stamps) : NaN;
    if (!Number.isFinite(t))
      return {
        id: entry.id,
        group: 'data',
        name: entry.name,
        level: 'warn',
        text: 'Stand unbekannt (Datei nicht lesbar)',
        why: entry.why,
        fix: entry.fix
      };
    const hours = (now - t) / H;
    const level = hours > entry.error ? 'error' : hours > entry.warn && !entry.wait ? 'warn' : 'ok';
    let text = 'Stand ' + ago(t, now);
    if (metadata) {
      const count = (value, total) => (Number.isFinite(value) && Number.isFinite(total) ? `${value}/${total}` : null);
      const season = metadata.upcomingSeason;
      const details = [
        Number.isFinite(metadata.sheetShows) ? `${metadata.sheetShows} Sheet-Titel` : null,
        count(metadata.matchedShows, metadata.sheetShows) &&
          `${count(metadata.matchedShows, metadata.sheetShows)} zugeordnet`,
        Number.isFinite(metadata.withGermanStream) && `${metadata.withGermanStream} mit deutschem Stream`,
        Number.isFinite(metadata.releaseTimings) && `${metadata.releaseTimings} Zeiten`,
        season?.key &&
          count(season.checked, season.shows) &&
          `${season.key}: ${count(season.checked, season.shows)} geprüft, ${Number.isFinite(season.withService) ? season.withService : 0} mit Dienst`
      ].filter(Boolean);
      if (details.length) text += ' · ' + details.join(' · ');
    }
    return {
      id: entry.id,
      group: 'data',
      name: entry.name,
      level,
      text,
      ...(level !== 'ok' && entry.title && { title: entry.title(Math.floor(hours / 24)) }),
      why: level === 'ok' ? '' : entry.why,
      fix: level === 'ok' ? '' : entry.fix,
      ...(level === 'ok' && hours > entry.warn && { pending: true, wait: entry.wait })
    };
  }
  // the Cloudflare helpers: "health" answers with {ok:true}; "reach" only has to answer at all
  const HELPERS = [
    {
      id: 'helper:votes',
      name: 'Abstimmungs-Helfer',
      what: 'Season Preview, Season Club, Pinnwand, Börse, Awards',
      url: 'https://anime-season-preview-votes.shigeruhagano.workers.dev/health',
      how: 'health'
    },
    {
      id: 'helper:delays',
      name: 'Speicher-Helfer',
      what: 'Verspätungen, Abwesenheiten, Verschiebungen speichern',
      url: 'https://schedule-delays.shigeruhagano.workers.dev/',
      how: 'reach'
    },
    {
      id: 'helper:mal',
      name: 'MyAnimeList-Helfer',
      what: 'MyAnimeList-Anmeldung und -Fortschritt',
      url: 'https://anime-schedule-mal.shigeruhagano.workers.dev/',
      how: 'reach'
    }
  ];
  // result: 'ok', 'offline' (not the helper's fault: no warning) or 'error'; detail says why, in plain words
  function helperState(helper, result, detail = '') {
    return {
      id: helper.id,
      group: 'helpers',
      name: helper.name,
      what: helper.what,
      level: result === 'error' ? 'error' : 'ok',
      text:
        result === 'ok'
          ? 'erreichbar'
          : result === 'offline'
            ? 'nicht geprüft (du bist offline)'
            : 'antwortet nicht' + (detail ? ' · ' + detail : ''),
      fix:
        result === 'error'
          ? 'Meist kurz bei Cloudflare: in ein paar Minuten „Neu prüfen“. Bleibt es, im Cloudflare-Dashboard die Logs des Workers ansehen.'
          : ''
    };
  }
  // the next season's Guckplan tab: the nightly Sheet copy finds it (chronicle/<key>.json, plan.source 'plan');
  // from the 15th of a season's last month a missing tab is worth a look, before Plan, post and bot run out
  const SEASON_KEYS = ['winter', 'spring', 'summer', 'fall'];
  const nextSeasonKey = (now = Date.now()) => {
    const d = new Date(now),
      i = Math.floor(d.getUTCMonth() / 3) + 1;
    return SEASON_KEYS[i % 4] + '-' + (d.getUTCFullYear() + (i > 3 ? 1 : 0));
  };
  // trailer (trailer-watch.json): the tab is made after the Trailer watch, so with its date known the warning waits until the day after
  function planState(chronicle, now = Date.now(), trailer = null) {
    const d = new Date(now),
      name = nextSeasonKey(now).replace('-', ' ');
    const german = name
      .replace(/^\w/, c => c.toUpperCase())
      .replace('Spring', 'Frühling')
      .replace('Summer', 'Sommer')
      .replace('Fall', 'Herbst');
    const base = {
      id: 'plan:next',
      group: 'data',
      name: 'Guckplan der nächsten Season',
      what: 'Plan, Tagespost und Bot ab dem Season-Start'
    };
    if (chronicle?.plan?.source === 'plan')
      return { ...base, level: 'ok', text: name + ': Tab „' + chronicle.plan.tab + '“ da' };
    const watch = trailer?.season === german && /^\d{4}-\d{2}-\d{2}$/.test(trailer.day || '') ? trailer.day : '';
    if (watch && now < Date.parse(watch + 'T23:00:00Z'))
      return {
        ...base,
        level: 'ok',
        pending: true,
        text: name + ': wird nach dem Trailer watch (' + watch.slice(8) + '.' + watch.slice(5, 7) + '.) geprüft'
      };
    if (!watch && (d.getUTCMonth() % 3 !== 2 || d.getUTCDate() < 15))
      return { ...base, level: 'ok', pending: true, text: name + ': wird ab Mitte des letzten Season-Monats geprüft' };
    return {
      ...base,
      level: 'warn',
      text: name + ': noch kein Guckplan-Tab',
      why: 'Ab dem Season-Start zeigen Plan, Tagespost und Bot sonst weiter die alte Season.',
      fix:
        'Im Google Sheet den Tab „Guckplan ' +
        german +
        '“ anlegen (Season-Helfer); die nächtliche Sicherung findet ihn.'
    };
  }
  // the last month before a season: Wartung gathers what the new season needs (Season-Start), with the Trailer watch
  // (trailer-watch.json) as its first step
  function seasonStart(now = Date.now()) {
    const d = new Date(now);
    if (d.getUTCMonth() % 3 !== 2) return null;
    const name = nextSeasonKey(now).replace('-', ' ');
    return {
      name: name
        .replace(/^\w/, c => c.toUpperCase())
        .replace('Spring', 'Frühling')
        .replace('Summer', 'Sommer')
        .replace('Fall', 'Herbst'),
      month: ['Januar', 'April', 'Juli', 'Oktober'][((d.getUTCMonth() + 1) % 12) / 3]
    };
  }
  function trailerState(trailer, now = Date.now()) {
    const base = { id: 'season:trailer', group: 'data', name: 'Trailer watch', level: 'ok' };
    const start = seasonStart(now);
    if (!start || trailer?.season !== start.name || !/^\d{4}-\d{2}-\d{2}$/.test(trailer.day || ''))
      return { ...base, pending: true, text: 'noch kein Termin' };
    const at = new Date(trailer.day + 'T12:00:00Z');
    const day =
      at.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }) +
      (trailer.time ? ', ' + trailer.time : '');
    const days = Math.round(
      (Date.parse(trailer.day + 'T12:00:00Z') - Date.parse(new Date(now).toISOString().slice(0, 10) + 'T12:00:00Z')) /
        (24 * H)
    );
    if (days < 0) return { ...base, text: 'war am ' + day };
    return {
      ...base,
      pending: true,
      text: day + (days === 0 ? ' (heute)' : days === 1 ? ' (morgen)' : ' (in ' + days + ' Tagen)')
    };
  }
  // the PC's German run, as it reported to the votes helper (/health pcRun; tools/weekly-run.mjs): done, skipped or
  // stopped, and from when the next one does the work (the site's stream data 6 days old; from mid-month earlier)
  function pcRunState(run, generated, now = Date.now()) {
    const base = {
      id: 'pc:run',
      group: 'data',
      name: 'PC-Lauf (Deutschland)',
      what: 'deutsche Stream-Links und Anbieter der nächsten Season'
    };
    const age = now - Date.parse(generated || ''),
      day = pcNext(generated, now);
    const next = !Number.isFinite(age)
      ? ''
      : day
        ? 'nächster Lauf ab ' + day
        : 'nächster Lauf: fällig, sobald der PC an ist';
    const t = Date.parse(run?.at || '');
    if (!Number.isFinite(t))
      return { ...base, level: 'ok', text: ['noch kein Bericht vom PC', next].filter(Boolean).join(' · ') };
    const what =
      run.status === 'done'
        ? 'erledigt' + (run.note ? ' (' + run.note + ')' : '')
        : run.status === 'skipped'
          ? 'übersprungen' + (run.note ? ' (' + run.note + ')' : '')
          : 'abgebrochen' + (run.note ? ': ' + run.note : '');
    const text = [
      'zuletzt ' + ago(t, now) + ': ' + what,
      now - t > 3 * 24 * H ? 'seitdem kein Bericht (PC aus?)' : '',
      next
    ]
      .filter(Boolean)
      .join(' · ');
    // the PC's GitHub key (tools/github-token.txt), as GitHub told the votes helper: warn two weeks ahead
    const ends = Date.parse(run.keyEnds || '');
    if (Number.isFinite(ends) && ends - now < 14 * 24 * H) {
      const day = new Date(ends).toLocaleDateString('de-DE', {
        day: 'numeric',
        month: 'numeric',
        year: 'numeric',
        timeZone: 'Europe/Berlin'
      });
      return {
        ...base,
        level: ends <= now ? 'error' : 'warn',
        text: text + ' · GitHub-Schlüssel des PCs ' + (ends <= now ? 'abgelaufen am ' : 'läuft ab am ') + day,
        why: 'Ohne gültigen Schlüssel kann der PC-Lauf weder hochladen noch berichten.',
        fix: 'Auf github.com: Settings › Developer settings › Personal access tokens, den Schlüssel verlängern oder neu anlegen (mit Schreibrecht für anime-schedule) und in tools\\github-token.txt auf dem PC speichern.'
      };
    }
    if (run.status !== 'stopped') return { ...base, level: 'ok', text };
    // a stopped run tries again at the PC's next start; once the links are really late, data:streams warns and points here
    const late = age > PC_LATE_DAYS * 24 * H;
    return {
      ...base,
      level: 'ok',
      pending: true,
      text: late ? text + ' · ' + PC_FIX : text,
      ...(!late && { wait: 'Der PC-Lauf wurde abgebrochen und versucht es beim nächsten Start wieder.' })
    };
  }
  // the bot release (bot-latest): the bot PC's auto-update fetches it every 15 minutes, and GitHub counts the
  // zip's downloads (a new release starts at 0), so still 0 a day after publishing means the auto-update is stuck
  // (a bot PC that is off for an evening is no problem)
  const BOT_RELEASE = 'https://github.com/RyoTsushigawa/anime-schedule/releases/tag/bot-latest';
  function botState(release, now = Date.now()) {
    const base = {
      id: 'bot:update',
      group: 'helpers',
      name: 'Bot-Update',
      what: 'ob der Bot-PC die neueste Bot-Version geholt hat'
    };
    const zip = release?.assets?.find(a => /^bot-update-[\w.-]+\.zip$/.test(a.name));
    if (!zip) return { ...base, level: 'ok', text: 'nicht geprüft (Release nicht lesbar)', unchecked: true };
    const version = 'v' + zip.name.replace(/^bot-update-|\.zip$/g, ''),
      t = Date.parse(zip.updated_at || zip.created_at);
    if (zip.download_count > 0) return { ...base, level: 'ok', text: version + ' geholt' };
    if (!(now - t > 24 * H))
      return { ...base, level: 'ok', text: version + ' veröffentlicht ' + ago(t, now) + ', wird gleich geholt' };
    return {
      ...base,
      level: 'warn',
      text: version + ' noch nicht geholt (veröffentlicht ' + ago(t, now) + ')',
      url: BOT_RELEASE,
      why: 'Das Auto-Update auf dem Bot-PC läuft wohl nicht.',
      fix: 'Auf dem Bot-Server „bash auto-update.sh“ von Hand starten: die Meldung zeigt den Grund (curl, unzip, Cron-Eintrag alle 15 Minuten).'
    };
  }
  // V64: the votes helper's monthly restore rehearsal (/health ledgerCheck), the newest weekly copy put back into a test ledger
  function ledgerCheckState(check, now = Date.now()) {
    const base = {
      id: 'ledger:check',
      group: 'helpers',
      name: 'Sicherung (Probe)',
      what: 'ob die wöchentliche Kopie von Börse, Pinnwand und Anmeldungen sich zurückspielen lässt'
    };
    const t = Date.parse(check?.at || '');
    if (!Number.isFinite(t)) return { ...base, level: 'ok', text: 'noch keine Probe (am ersten Montag im Monat)' };
    if (check.ok && now - t < 40 * 24 * H)
      return {
        ...base,
        level: 'ok',
        text: check.records + ' Einträge vom ' + check.day + ' zurückgespielt, ' + ago(t, now)
      };
    return {
      ...base,
      level: 'warn',
      text: check.ok
        ? 'letzte Probe ' + ago(t, now) + ', seitdem keine'
        : 'Probe ' +
          ago(t, now) +
          ' fehlgeschlagen: ' +
          (check.error || 'Unterschiede bei ' + (check.differ || []).join(', ')),
      why: 'Die Sonntags-Kopie liesse sich im Notfall vielleicht nicht zurückspielen.',
      fix: 'Nach Hilfe fragen und diese Meldung nennen; die echten Daten sind davon nicht betroffen.'
    };
  }
  const rank = { error: 2, warn: 1, ok: 0 };
  const worst = items => items.reduce((w, i) => (rank[i.level] > rank[w] ? i.level : w), 'ok');
  const summary = items => {
    const bad = items.filter(i => i.level !== 'ok');
    return bad.length ? (bad.length === 1 ? '1 Sache für dich' : bad.length + ' Sachen für dich') : 'Nichts zu tun';
  };
  return {
    JOBS,
    DATA,
    HELPERS,
    overdueAfter,
    ago,
    jobState,
    dataInput,
    dataState,
    helperState,
    nextSeasonKey,
    planState,
    seasonStart,
    trailerState,
    pcRunState,
    ledgerCheckState,
    botState,
    worst,
    summary
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = HealthCore;
