import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<div id="box"></div>', { url: 'https://example.test/' });
globalThis.document = dom.window.document;
globalThis.localStorage = dom.window.localStorage;
globalThis.Option = dom.window.Option;
let api = '';
globalThis.votesApi = async () => api;
globalThis.isMember = () => true;
globalThis.notSaved = (error, what) => `${what}: ${error.message}.`;
globalThis.memberHeaders = headers => headers;
globalThis.Identity = {
  ready: Promise.resolve(),
  myPeople: () => ['Rei'],
  canAct: () => true,
  headers: () => ({}),
  draw() {},
  askSignIn() {}
};
const { showGameReward } = await import('../game-rewards.mjs');
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

test('an unreachable helper keeps the reward box visible with a retry button', async () => {
  const box = document.getElementById('box');
  showGameReward(box, 'quiz', { day: '2026-12-18', score: 5 }, ['Rei']);
  await tick();
  assert.equal(box.hidden, false);
  assert.match(box.textContent, /nicht erreichbar/);
  const retry = box.querySelector('.retry');
  assert.equal(retry.hidden, false);
  api = 'https://helper.example';
  retry.click();
  await tick();
  assert.equal(retry.hidden, true);
  assert.equal(box.querySelector('button').hidden, false);
});

test('a failed claim shows the real error and can be tried again', async () => {
  api = 'https://helper.example';
  globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({ error: 'KV limit' }) });
  const box = document.createElement('div');
  document.body.append(box);
  showGameReward(box, 'quiz', { day: '2026-12-18', score: 5 }, ['Rei']);
  await tick();
  const claim = box.querySelector('button');
  claim.click();
  await tick();
  assert.match(box.textContent, /KV limit/);
  assert.equal(claim.hidden, false);
  assert.equal(claim.disabled, false);
});
