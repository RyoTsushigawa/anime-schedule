import test from 'node:test';
import assert from 'node:assert/strict';
import { animeCatalog, searchAnime, formatAnimeCard } from '../features/anime.js';

const meta = {
  status: {
    '159042': {
      titles: ['Tensei Shitara Ken Deshita II', 'Reincarnated as a Sword Season 2'],
      url: 'https://www.livechart.me/anime/11748',
      next: { episode: 10, at: 1796225400 },
      recaps: [{ episode: 10, at: 1796225400 }],
      airingStatus: { status: 'RELEASING', episodes: 12 }
    },
    '189123': {
      titles: ['Ao no Hako', 'Blue Box'],
      url: 'https://www.livechart.me/anime/12345',
      airingStatus: { status: 'FINISHED', episodes: 25 }
    }
  },
  streams: {
    '159042': [
      { name: 'Animation Digital Network', url: 'https://animationdigitalnetwork.com/video/970' },
      { name: 'Prime Video DE', url: 'https://www.amazon.de/dp/B0HLC9F74S', extra: 'aniverse or ADN' }
    ]
  },
  names: {
    '159042': 'Schwert <:kek:123>',
    '189123': 'Blue Box'
  }
};

test('animeCatalog merges nicknames, titles and streaming links cleanly', () => {
  const list = animeCatalog(meta);
  assert.equal(list.length, 2);
  const sword = list.find(x => x.id === '159042');
  assert.equal(sword.nick, 'Schwert');
  assert.equal(sword.streams.length, 2);
});

test('searchAnime finds shows by nickname, romaji, english title or AniList ID', () => {
  assert.equal(searchAnime('schwert', meta)[0].id, '159042');
  assert.equal(searchAnime('Tensei Shitara', meta)[0].id, '159042');
  assert.equal(searchAnime('189123', meta)[0].id, '189123');
  assert.equal(searchAnime('Blue Box', meta)[0].id, '189123');
  assert.equal(searchAnime('nonexistent-xyz', meta).length, 0);
});

test('formatAnimeCard includes status, next episode timestamp, recap notice and stream links', () => {
  const sword = searchAnime('159042', meta)[0];
  const card = formatAnimeCard(sword, 1796000000);
  assert.match(card, /\*\*Schwert\*\*/);
  assert.match(card, /Läuft aktuell \(12 Folgen\)/);
  assert.match(card, /Folge 10 · <t:1796225400:F>/);
  assert.match(card, /Recap\/Pause:/);
  assert.match(card, /\[Animation Digital Network\]\(<https:\/\/animationdigitalnetwork\.com\/video\/970>\)/);
  assert.match(card, /Prime Video DE.*\(aniverse or ADN\)/);
  assert.match(card, /https:\/\/anilist\.co\/anime\/159042/);
});
