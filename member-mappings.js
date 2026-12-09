// Public group defaults only. These mappings are not authentication or list-sync permissions.
const MemberMappings = (() => {
  function normalize(data) {
    const result = {};
    if (!data || typeof data !== 'object' || Array.isArray(data)) return result;
    for (const [person, accounts] of Object.entries(data)) {
      if (['__proto__', 'constructor', 'prototype'].includes(person) || !Array.isArray(accounts)) continue;
      const valid = accounts.filter(a => ['anilist', 'mal'].includes(a?.provider)
        && typeof a.name === 'string' && /^[-\w]{1,50}$/.test(a.name));
      if (valid.length) result[person] = valid.map(({provider, name}) => ({provider, name}));
    }
    return result;
  }
  async function load() {
    const response = await fetch('wrapped-profiles.json', {cache: 'no-cache'});
    if (!response.ok) throw Error('Gruppenprofile nicht erreichbar');
    return normalize(await response.json());
  }
  // A shared schedule column can represent several individual voters/raters.
  // Keep the original plan identity intact; these are display names for Hot Seat only.
  function hotSeatAccounts(data) {
    const accounts = [], seen = new Set();
    for (const [person, linked] of Object.entries(normalize(data))) {
      for (const account of linked) {
        if (account.provider !== 'anilist') continue;
        const key = account.name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const display = key === 'ryotsushigawa' ? 'Ryo' : key === 'milkyway95' ? 'Marvin' : person;
        accounts.push({name: account.name, person: display});
      }
    }
    return accounts;
  }
  // Only expand a current plan selection for individual group activities.
  // Historical sheet column labels and plan statistics must remain untouched.
  const sharedPlans = Object.freeze({MaRyo: Object.freeze(['Ryo', 'Marvin'])});
  function individualParticipants(plan, {alphabetical = false} = {}) {
    if (typeof plan !== 'string' || !plan) return [];
    const result = Object.hasOwn(sharedPlans, plan) ? [...sharedPlans[plan]] : [plan];
    return alphabetical ? result.sort() : result;
  }
  return {normalize, load, hotSeatAccounts, individualParticipants};
})();

// The nightly Node job consumes the same code as the browser.
if (typeof module !== 'undefined' && module.exports) module.exports = MemberMappings;
