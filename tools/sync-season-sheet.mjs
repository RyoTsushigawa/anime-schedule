// Non-destructive sync of the upcoming season voting tab (e.g. "Winter 2027") in Google Sheets
// from seasons.json + streams-de.json.
// - Runs ONLY if the upcoming season voting tab already exists in the spreadsheet.
// - NEVER modifies vote columns, NEVER deletes rows, NEVER touches the footer block below the anime rows.
// - Updates empty/rough metadata (Eng Anime Titel, Startdatum, Wo, Tag, Uhrzeit) and inserts newly
//   announced non-short shows right above the footer using insertDimension (inheritFromBefore: true).
// Usage: node tools/sync-season-sheet.mjs [--dry-run] [--season winter-2027]
import { readFile } from 'node:fs/promises';
import { createSign } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const DEFAULT_SHEET_ID = '1cbkuLjyLfHpYDor5A1LvIskEOUB9Ij2Nm2TYch62-hQ';
const VALID_WO = new Set(['C', 'N', 'AM', 'D+', 'Y', 'P']);
const MAL_URL_RE = /^https:\/\/myanimelist\.net\/anime\/\d+(?:\/[^\s"'<>]*)?$/i;
const DATE_RE = /^\d{1,2}\.\d{1,2}\.\d{2,4}$/;
const SEASON_PATTERNS = {
  winter: 'winter',
  spring: '(?:frühling|fruehling|frühjahr|spring)',
  summer: '(?:sommer|summer)',
  fall: '(?:herbst|fall|autumn)',
};
const WEEKDAY_MAP = {
  mo: 'Mo.',
  di: 'Di.',
  mi: 'Mi.',
  do: 'Do.',
  fr: 'Fr.',
  sa: 'Sa.',
  so: 'So.',
};

const str = v => (typeof v === 'string' ? v.trim() : '');
const cleanCell = (v, max = 250) => {
  if (v === null || v === undefined) return '';
  const s = String(v).replace(/[\r\n\t]+/g, ' ').trim();
  return s.length > max ? s.slice(0, max) : s;
};

export function columnName(index) {
  let letters = '';
  for (let n = index; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return letters;
}

export function normalizeTitle(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function upcomingSeasonKey(now = new Date()) {
  const quarters = ['winter', 'spring', 'summer', 'fall'];
  const q = Math.floor(now.getUTCMonth() / 3);
  const year = now.getUTCFullYear();
  return q === 3 ? `winter-${year + 1}` : `${quarters[q + 1]}-${year}`;
}

export function previousSeasonKey(seasonKey) {
  const quarters = ['winter', 'spring', 'summer', 'fall'];
  const [, q, y] = str(seasonKey).match(/^(\w+)-(\d{4})$/) || [];
  const i = quarters.indexOf(q);
  return i === 0 ? `fall-${+y - 1}` : `${quarters[i - 1]}-${y}`;
}

export function findSeasonVotingTab(sheets, seasonKey) {
  const m = str(seasonKey).match(/^(winter|spring|summer|fall)-(20\d{2})$/i);
  if (!m) return null;
  const pattern = SEASON_PATTERNS[m[1].toLowerCase()];
  const year = m[2];
  const re = new RegExp(`^${pattern}\\s+${year}$`, 'i');
  return (sheets || []).find(s => re.test(str(s?.title))) || null;
}

export function formatBerlinPremiere(entry) {
  const precision = Number(entry?.precision || 0);
  const premiere = Number(entry?.premiere || 0);
  if (!Number.isFinite(premiere) || premiere <= 0 || precision < 3) {
    return { start: '', tag: '', time: '' };
  }
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('de-DE', {
      timeZone: 'Europe/Berlin',
      weekday: 'short',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
      .formatToParts(new Date(premiere * 1000))
      .map(p => [p.type, p.value])
  );
  const start = parts.day && parts.month && parts.year ? `${parts.day}.${parts.month}.${parts.year}` : '';
  const wdKey = str(parts.weekday).toLowerCase().slice(0, 2);
  const tag = WEEKDAY_MAP[wdKey] || '';
  let hour = parts.hour || '';
  if (hour === '24') hour = '00';
  const time = precision >= 4 && hour && parts.minute ? `${hour}:${parts.minute}` : '';
  return { start, tag, time };
}

export function mapServiceToWo(services) {
  if (!Array.isArray(services) || !services.length) return '';
  const names = services.map(s => `${s?.name || ''} ${s?.extra || ''}`.toLowerCase());
  if (names.some(n => n.includes('crunchyroll'))) return 'C';
  if (names.some(n => n.includes('netflix'))) return 'N';
  if (names.some(n => n.includes('disney'))) return 'D+';
  if (names.some(n => n.includes('prime video') || n.includes('amazon') || n.includes('aniverse'))) return 'AM';
  if (names.some(n => n.includes('youtube'))) return 'Y';
  return '';
}

export function resolveStreamCode(entry, streamsDe) {
  const direct = str(entry?.wo).toUpperCase();
  if (VALID_WO.has(direct)) return direct;
  if (!streamsDe) return '';
  const coverId = str(entry?.cover).match(/\/bx?(\d+)-/)?.[1];
  if (coverId && streamsDe.byAnilist?.[coverId]) {
    const code = mapServiceToWo(streamsDe.byAnilist[coverId]);
    if (code) return code;
  }
  const lcId = str(entry?.livechartId);
  if (lcId && streamsDe.status) {
    const suffix = '/anime/' + lcId;
    for (const [anilistId, info] of Object.entries(streamsDe.status)) {
      if (str(info?.url).endsWith(suffix) && streamsDe.byAnilist?.[anilistId]) {
        const code = mapServiceToWo(streamsDe.byAnilist[anilistId]);
        if (code) return code;
      }
    }
  }
  return '';
}

export function locateSeasonTable(rows) {
  const headers = (rows || [])
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => r.some(v => str(v) === 'Anime Titel') && r.some(v => str(v) === 'Uhrzeit'));
  if (headers.length !== 1) {
    throw new Error('Tabellen-Kopfzeile im Season-Tab nicht eindeutig.');
  }
  const { r: header, i: headerRow } = headers[0];
  const fixedCols = {};
  for (let i = 0; i < header.length; i++) {
    const key = str(header[i]).toLowerCase();
    if (key && fixedCols[key] === undefined) fixedCols[key] = i;
  }
  const animeCol = fixedCols['anime titel'];
  const timeCol = fixedCols['uhrzeit'];
  if (animeCol === undefined || timeCol === undefined) {
    throw new Error('Pflichtspalten (Anime Titel, Uhrzeit) nicht gefunden.');
  }
  const personCols = [];
  for (let i = timeCol + 1; i < header.length; i++) {
    const name = str(header[i]);
    if (name) personCols.push({ col: i, name });
  }
  const dataStart = headerRow + 1;
  let dataEnd = dataStart;
  while (dataEnd < rows.length) {
    const title = str(rows[dataEnd]?.[animeCol]);
    if (!title || /^(trailer liste|amount)$/i.test(title)) break;
    dataEnd++;
  }
  return { headerRow, header, fixedCols, animeCol, timeCol, personCols, dataStart, dataEnd };
}

export function buildSeasonSyncPlan(sheetRows, seasonEntries, streamsDe = null, options = {}) {
  // carryOver: MAL links of last season's shows. Running-on shows came into the list only if someone
  // watched them (Season-Helfer), so they are never inserted here.
  const { sheetId = 0, tabTitle = 'Season', carryOver = [] } = options;
  const carried = new Set(carryOver.map(str).filter(Boolean));
  const table = locateSeasonTable(sheetRows);
  const { fixedCols, animeCol, personCols, dataStart, dataEnd } = table;
  const engCol = fixedCols['eng anime titel'];
  const startCol = fixedCols['startdatum'];
  const woCol = fixedCols['wo'];
  const tagCol = fixedCols['tag'];
  const timeCol = fixedCols['uhrzeit'];
  const quoted = `'${String(tabTitle).replace(/'/g, "''")}'`;

  const byNormTitle = new Map();
  for (let rowIdx = dataStart; rowIdx < dataEnd; rowIdx++) {
    const row = sheetRows[rowIdx] || [];
    const romajiNorm = normalizeTitle(row[animeCol]);
    const engNorm = engCol !== undefined ? normalizeTitle(row[engCol]) : '';
    if (romajiNorm && !byNormTitle.has(romajiNorm)) byNormTitle.set(romajiNorm, rowIdx);
    if (engNorm && !byNormTitle.has(engNorm)) byNormTitle.set(engNorm, rowIdx);
  }

  const metadataUpdates = [];
  const updatedCells = new Set();
  const queueCell = (rowIdx, colIdx, value, colName, title) => {
    if (colIdx === undefined || !value) return;
    const key = `${rowIdx}:${colIdx}`;
    if (updatedCells.has(key)) return;
    updatedCells.add(key);
    const addr = `${quoted}!${columnName(colIdx + 1)}${rowIdx + 1}`;
    metadataUpdates.push({ range: addr, values: [[value]], row: rowIdx + 1, colName, title, value });
  };

  const allCols = [...Object.values(fixedCols), ...personCols.map(p => p.col)];
  const maxCol = Math.max(animeCol, ...allCols);
  const newRows = [];
  const seenNew = new Set();

  for (const entry of seasonEntries || []) {
    if (!entry || typeof entry !== 'object') continue;
    const romaji = cleanCell(entry.romaji || entry.english, 250);
    if (!romaji) continue;
    const english = cleanCell(entry.english || entry.romaji, 250);
    const normRomaji = normalizeTitle(romaji);
    const normEnglish = normalizeTitle(english);

    const existingRowIdx = byNormTitle.get(normRomaji) ?? (normEnglish ? byNormTitle.get(normEnglish) : undefined);
    const { start, tag, time } = formatBerlinPremiere(entry);
    const wo = resolveStreamCode(entry, streamsDe);

    if (existingRowIdx !== undefined) {
      const row = sheetRows[existingRowIdx] || [];
      const curRomaji = str(row[animeCol]);
      const curEng = engCol !== undefined ? str(row[engCol]) : '';
      const curStart = startCol !== undefined ? str(row[startCol]) : '';
      const curWo = woCol !== undefined ? str(row[woCol]) : '';
      const curTag = tagCol !== undefined ? str(row[tagCol]) : '';
      const curTime = timeCol !== undefined ? str(row[timeCol]) : '';

      if (engCol !== undefined && entry.english && (!curEng || normalizeTitle(curEng) === normalizeTitle(curRomaji))) {
        if (normalizeTitle(entry.english) !== normalizeTitle(curEng)) {
          queueCell(existingRowIdx, engCol, english, 'Eng Anime Titel', curRomaji);
        }
      }
      if (startCol !== undefined && start && (!curStart || !DATE_RE.test(curStart))) {
        queueCell(existingRowIdx, startCol, start, 'Startdatum', curRomaji);
      }
      if (woCol !== undefined && wo && !curWo) {
        queueCell(existingRowIdx, woCol, wo, 'Wo', curRomaji);
      }
      if (tagCol !== undefined && tag && !curTag) {
        queueCell(existingRowIdx, tagCol, tag, 'Tag', curRomaji);
      }
      if (timeCol !== undefined && time && !curTime) {
        queueCell(existingRowIdx, timeCol, time, 'Uhrzeit', curRomaji);
      }
      continue;
    }

    // Do not auto-insert short-form anime into the main voting list (matches Season Helper behavior).
    if (entry.short) continue;
    if (carried.has(str(entry.mal))) continue;
    if ((normRomaji && seenNew.has(normRomaji)) || (normEnglish && seenNew.has(normEnglish))) continue;
    if (normRomaji) seenNew.add(normRomaji);
    if (normEnglish) seenNew.add(normEnglish);

    const line = Array(maxCol + 1).fill('');
    line[animeCol] = romaji;
    if (engCol !== undefined) line[engCol] = english;
    if (startCol !== undefined) line[startCol] = start;
    if (woCol !== undefined) line[woCol] = wo;
    if (tagCol !== undefined) line[tagCol] = tag;
    if (timeCol !== undefined) line[timeCol] = time;
    for (const p of personCols) line[p.col] = 'Default';

    const mal = str(entry.mal);
    newRows.push({
      title: romaji,
      english,
      mal: MAL_URL_RE.test(mal) ? mal : '',
      values: line,
    });
  }

  const insertRequest = newRows.length
    ? {
        insertDimension: {
          range: {
            sheetId,
            dimension: 'ROWS',
            startIndex: dataEnd,
            endIndex: dataEnd + newRows.length,
          },
          inheritFromBefore: dataEnd > dataStart,
        },
      }
    : null;

  const appendRange = newRows.length
    ? `${quoted}!A${dataEnd + 1}:${columnName(maxCol + 1)}${dataEnd + newRows.length}`
    : null;
  const appendValues = newRows.map(r => r.values);

  const linkRequests = [];
  for (let i = 0; i < newRows.length; i++) {
    const mal = newRows[i].mal;
    if (!mal) continue;
    const cols = engCol !== undefined && engCol !== animeCol ? [animeCol, engCol] : [animeCol];
    for (const col of cols) {
      linkRequests.push({
        updateCells: {
          range: {
            sheetId,
            startRowIndex: dataEnd + i,
            endRowIndex: dataEnd + i + 1,
            startColumnIndex: col,
            endColumnIndex: col + 1,
          },
          rows: [{ values: [{ userEnteredFormat: { textFormat: { link: { uri: mal } } } }] }],
          fields: 'userEnteredFormat.textFormat.link',
        },
      });
    }
  }

  return {
    changed: metadataUpdates.length > 0 || newRows.length > 0,
    dataStart,
    dataEnd,
    metadataUpdates,
    newRows,
    insertRequest,
    appendRange,
    appendValues,
    linkRequests,
  };
}

function base64url(input) {
  return Buffer.from(input).toString('base64url');
}

async function googleTokenFromEnv(env, fetchImpl = globalThis.fetch) {
  if (env.GOOGLE_REFRESH_TOKEN) {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return null;
    const res = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: env.GOOGLE_REFRESH_TOKEN,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
      }),
    });
    if (!res.ok) throw new Error(`Google OAuth token refresh failed (${res.status})`);
    return (await res.json()).access_token;
  }
  if (env.GOOGLE_SERVICE_ACCOUNT_EMAIL && env.GOOGLE_PRIVATE_KEY) {
    const now = Math.floor(Date.now() / 1000);
    const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const payload = base64url(
      JSON.stringify({
        iss: env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
        scope: 'https://www.googleapis.com/auth/spreadsheets',
        aud: 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 1800,
      })
    );
    const unsigned = `${header}.${payload}`;
    const signer = createSign('RSA-SHA256');
    signer.update(unsigned);
    const sig = signer.sign(env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n')).toString('base64url');
    const res = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${unsigned}.${sig}`,
      }),
    });
    if (!res.ok) throw new Error(`Google Service Account auth failed (${res.status})`);
    return (await res.json()).access_token;
  }
  return null;
}

async function sheetsApi(path, token, options = {}, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(`https://sheets.googleapis.com/v4/spreadsheets/${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, ...options.headers },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Google Sheets API error (${res.status}): ${data?.error?.message || 'unknown'}`);
  return data;
}

export async function syncUpcomingSeasonSheet({
  env = process.env,
  seasonKey = upcomingSeasonKey(),
  dryRun = false,
  seasonsData,
  streamsData = null,
  fetchImpl = globalThis.fetch,
} = {}) {
  const sheetId = str(env.SHEET_ID) || DEFAULT_SHEET_ID;
  const entries = seasonsData?.seasons?.[seasonKey];
  if (!Array.isArray(entries) || !entries.length) {
    return { skipped: true, reason: `Keine Einträge für ${seasonKey} in seasons.json.` };
  }
  const token = await googleTokenFromEnv(env, fetchImpl);
  if (!token) {
    return { skipped: true, reason: 'Google-Sheets-Zugangsdaten nicht gesetzt – Sync übersprungen.' };
  }
  const root = encodeURIComponent(sheetId);
  const meta = await sheetsApi(`${root}?fields=sheets(properties(sheetId,title))`, token, {}, fetchImpl);
  const sheets = (meta.sheets || []).map(s => s.properties || {});
  const tab = findSeasonVotingTab(sheets, seasonKey);
  if (!tab) {
    return { skipped: true, reason: `Kein Abstimmungs-Tab für ${seasonKey} im Google Sheet vorhanden.` };
  }
  const quoted = `'${String(tab.title).replace(/'/g, "''")}'`;
  const content = await sheetsApi(`${root}/values/${encodeURIComponent(quoted + '!A1:AZ400')}`, token, {}, fetchImpl);
  const plan = buildSeasonSyncPlan(content.values || [], entries, streamsData, {
    sheetId: tab.sheetId,
    tabTitle: tab.title,
    carryOver: (seasonsData.seasons[previousSeasonKey(seasonKey)] || []).map(e => e?.mal),
  });

  if (!plan.changed || dryRun) {
    return {
      skipped: false,
      dryRun,
      tabTitle: tab.title,
      seasonKey,
      updatedCells: plan.metadataUpdates.length,
      insertedRows: plan.newRows.length,
      plan,
    };
  }

  if (plan.metadataUpdates.length) {
    await sheetsApi(
      `${root}/values:batchUpdate`,
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          valueInputOption: 'RAW',
          data: plan.metadataUpdates.map(({ range, values }) => ({ range, majorDimension: 'ROWS', values })),
        }),
      },
      fetchImpl
    );
  }

  if (plan.insertRequest && plan.appendRange) {
    await sheetsApi(
      `${root}:batchUpdate`,
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requests: [plan.insertRequest] }),
      },
      fetchImpl
    );
    await sheetsApi(
      `${root}/values/${encodeURIComponent(plan.appendRange)}?valueInputOption=RAW`,
      token,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ range: plan.appendRange, majorDimension: 'ROWS', values: plan.appendValues }),
      },
      fetchImpl
    );
    if (plan.linkRequests.length) {
      await sheetsApi(
        `${root}:batchUpdate`,
        token,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ requests: plan.linkRequests }),
        },
        fetchImpl
      );
    }
  }

  return {
    skipped: false,
    dryRun: false,
    tabTitle: tab.title,
    seasonKey,
    updatedCells: plan.metadataUpdates.length,
    insertedRows: plan.newRows.length,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const seasonIdx = args.indexOf('--season');
  const seasonKey = seasonIdx >= 0 && args[seasonIdx + 1] ? args[seasonIdx + 1] : upcomingSeasonKey();
  const seasonsData = JSON.parse(await readFile(new URL('../seasons.json', import.meta.url), 'utf8'));
  const streamsData = await readFile(new URL('../streams-de.json', import.meta.url), 'utf8')
    .then(JSON.parse)
    .catch(() => null);
  const result = await syncUpcomingSeasonSheet({ seasonKey, dryRun, seasonsData, streamsData });
  if (result.skipped) {
    console.log(result.reason);
  } else {
    console.log(
      `${dryRun ? '[dry-run] ' : ''}${result.tabTitle} (${result.seasonKey}): ` +
        `${result.updatedCells} Metadaten-Zellen aktualisiert, ${result.insertedRows} neue Serien ergänzt.`
    );
  }
}
