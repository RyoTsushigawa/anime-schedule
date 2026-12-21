import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// The title links of the Season Preview go to the show's MyAnimeList page even when the Sheet spells it
// a little differently from LiveChart (found at the Trailer watch for Winter 2027)
const source=readFileSync(new URL('../season-preview.js',import.meta.url),'utf8');
const logic=source.slice(source.indexOf('function indexEntry(show){'),source.indexOf('function carryoverStatus('));
const clean=s=>String(s||'').trim();
const seasons={'winter-2027':[
 {romaji:'CARDFIGHT!! Vanguard VeilLift',english:'',mal:'https://myanimelist.net/anime/65644'},
 {romaji:'Game Sekai Tensei "Dan-katsu": Gamer wa "Dungeon Shuukatsu no Susume" wo "Hajime kara" Play suru',english:'REINCARNATED IN A WORLD OF ROLEPLAYING GAME DAN-KATSU',mal:'https://myanimelist.net/anime/63706'},
 {romaji:'Everyday Host Season2',english:'Everyday HOST CLUB Season2',mal:'https://myanimelist.net/anime/63035'},
 {romaji:'Kimi to Koete Koi ni Naru 2nd Season',english:'',mal:'https://myanimelist.net/anime/1'},
 {romaji:'Kimi to Koete Koi ni Naru Movie',english:'',mal:'https://myanimelist.net/anime/2'},
]};
const {malLink}=new Function('clean','seasonKey','current','animeIndex',logic+'\nreturn {malLink};')(clean,()=>'winter-2027',{},{seasons});
const link=(title,english='')=>malLink({title,english});

test('small spelling differences still find the MAL page',()=>{
 assert.equal(link('CARDFIGHT!! VANGUARD Veil Lift','CARDFIGHT!! VANGUARD Veil Lift').url,'https://myanimelist.net/anime/65644');
 assert.equal(link('Game Sekai Tensei "Dankatsu": Gamer wa "Dungeon Shuukatsu no Susume" wo "Hajime kara" Play suru','Reincarnation in the Game World Dankatsu').url,'https://myanimelist.net/anime/63706');
 assert.equal(link('Everyday Host (Sequel)','Everyday HOST CLUB (Sequel)').url,'https://myanimelist.net/anime/63035');
 assert.equal(link('Kimi to Koete Koi ni Naru Season 2').url,'https://myanimelist.net/anime/1');
});

test('a title several entries start with is not guessed',()=>{
 const m=link('Kimi to Koete Koi ni Naru');
 assert.equal(m.label,'Auf MyAnimeList suchen');
 assert.equal(m.url,'https://myanimelist.net/anime.php?q=Kimi%20to%20Koete%20Koi%20ni%20Naru&cat=anime');
});

test('the search uses the romaji title without "(Sequel)"',()=>{
 assert.equal(link('Unbekannt (Sequel)','Unknown (Sequel)').url,'https://myanimelist.net/anime.php?q=Unbekannt&cat=anime');
});


test('Part 2 never gets the page of Part 1',()=>{
 const {malLink:only}=new Function('clean','seasonKey','current','animeIndex',logic+'\nreturn {malLink};')(clean,()=>'winter-2027',{},
  {seasons:{'winter-2027':[{romaji:'Chitose-kun wa Ramune Bin no Naka',english:'',mal:'https://myanimelist.net/anime/5'}]}});
 assert.equal(only({title:'Chitose-kun wa Ramune Bin no Naka Part 2',english:''}).label,'Auf MyAnimeList suchen');
 const {malLink:cour}=new Function('clean','seasonKey','current','animeIndex',logic+'\nreturn {malLink};')(clean,()=>'winter-2027',{},
  {seasons:{'winter-2027':[{romaji:'Chitose-kun wa Ramune Bin no Naka 2nd Cour',english:'',mal:'https://myanimelist.net/anime/6'}]}});
 assert.equal(cour({title:'Chitose-kun wa Ramune Bin no Naka Part 2',english:''}).url,'https://myanimelist.net/anime/6');
});
