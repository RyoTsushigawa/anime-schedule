import test from 'node:test';
import assert from 'node:assert/strict';
import { captionEvidence, claimedLanguages, subtitleEvidence, verifiedLanguages, subtitleBonus } from '../tools/trailer-subtitles.mjs';

const track = (language, trackKind = 'standard', extra = {}) => ({ snippet: { language, trackKind, status: 'serving', ...extra } });
const video = { id: 'example1234', snippet: { title: 'Official trailer', channelTitle: 'Crunchyroll' }, contentDetails: { caption: 'true' } };

test('only usable human-supplied German and English tracks verify subtitle languages', () => {
  const evidence = captionEvidence([track('en-US'), track('en-GB'), track('de-DE'), track('ja'), track('en', 'ASR'), track('de', 'forced'), track('de', 'standard', { isDraft: true }), track('en', 'standard', { status: 'failed' })]);
  assert.deepEqual(evidence, { tracks: ['de', 'en'], automatic: ['en'], forced: ['de'] });
  const unverified = subtitleEvidence(video, [track('en', 'ASR'), track('de', 'forced'), track('en', 'standard', { isDraft: true })]);
  assert.deepEqual(verifiedLanguages(unverified), []);
});
test('generic CC and channel name never confirm a subtitle language', () => {
  assert.deepEqual(verifiedLanguages(subtitleEvidence(video, [])), []);
  assert.equal(subtitleBonus(subtitleEvidence(video, [])), 0);
  assert.equal(subtitleEvidence(video, null).status, 'unavailable');
  assert.equal(subtitleEvidence(video, []).status, 'checked');
});
test('explicit titles and descriptions contribute only hints', () => {
  assert.deepEqual(claimedLanguages({ title: 'PV [English Sub]', description: 'Mit deutschen Untertiteln' }), ['de','en']);
  assert.deepEqual(claimedLanguages({ title: 'English dub', description: 'No English subtitles\nGerman subtitles coming soon' }), []);
  const evidence = subtitleEvidence({ ...video, snippet: { title: 'Main PV (English Subtitles)' } }, []);
  assert.equal(subtitleBonus(evidence), 3);
  assert.deepEqual(verifiedLanguages(evidence), []);
});
test('verified OCR is video-specific and never inferred from metadata', () => {
  const previous = { videoId: video.id, ocr: { verified: true, languages: ['de'] } };
  assert.deepEqual(verifiedLanguages(subtitleEvidence(video, [], previous)), ['de']);
  assert.deepEqual(verifiedLanguages(subtitleEvidence({ ...video, id: 'other' }, [], previous)), []);
  assert.equal(subtitleEvidence(video, [], { ...previous, ocr: { verified: false, languages: ['de'] } }).ocr, undefined);
});
