// Public YouTube metadata is evidence, not proof of hard-coded subtitles.
export const languages = values => [...new Set(values.map(v => String(v || '').toLowerCase().split(/[-_]/)[0]).filter(v => v === 'en' || v === 'de'))].sort();

export function captionEvidence(items) {
  const available = items.map(c => c.snippet || {}).filter(c => !c.isDraft && c.status === 'serving');
  const tracks = kind => languages(available.filter(c => String(c.trackKind || 'standard').toLowerCase() === kind).map(c => c.language));
  return { tracks: tracks('standard'), automatic: tracks('asr'), forced: tracks('forced') };
}

export function claimedLanguages(snippet = {}) {
  const found = [];
  for (const line of [snippet.title, ...String(snippet.description || '').split(/\r?\n/)].filter(Boolean)) {
    if (/\b(?:no|without|not|keine?|ohne)\b|\b(?:coming soon|soon available|not yet)\b/i.test(line)) continue;
    if (/\b(?:english\s*(?:sub(?:s|bed|titles?)?|captions?)|eng?\s*[-.]?\s*subs?)(?!\w)|\b(?:subtitles?|captions?|subbed)\s*(?:in|:|-)?\s*english\b/i.test(line)) found.push('en');
    if (/\b(?:german\s*(?:sub(?:s|bed|titles?)?|captions?)|deutsche[nr]?\s+untertiteln?|deutsch\s+untertitelt|de\s*[-.]?\s*subs?)(?!\w)|\b(?:untertitel|subtitles?|captions?)\s*(?:auf|in|:|-)?\s*(?:deutsch|german)\b/i.test(line)) found.push('de');
  }
  return languages(found);
}

// OCR integration point: only an explicit verified result for this exact video may
// classify burned-in subtitles; API metadata alone never does.
export function subtitleEvidence(video, items, previous) {
  const ocr = previous?.videoId === video.id && previous.ocr?.verified === true
    ? { verified: true, languages: languages(previous.ocr.languages || []) } : undefined;
  return { videoId: video.id, checkedAt: new Date().toISOString(),
    status: Array.isArray(items) ? 'checked' : 'unavailable',
    ...captionEvidence(Array.isArray(items) ? items : []),
    claimed: claimedLanguages(video.snippet),
    ...(ocr && { ocr }) };
}

export const verifiedLanguages = evidence => languages([...(evidence?.tracks || []), ...(evidence?.ocr?.verified === true ? evidence.ocr.languages || [] : [])]);
export const subtitleBonus = evidence => verifiedLanguages(evidence).length ? 7 : evidence?.claimed?.length ? 3 : evidence?.automatic?.length ? 1 : 0;
