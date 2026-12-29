// Public group defaults only. These mappings are not authentication or list-sync permissions.
const MemberMappings = (() => {
  function normalize(data) {
    const result = {};
    if (!data || typeof data !== 'object' || Array.isArray(data)) return result;
    for (const [person, accounts] of Object.entries(data)) {
      if (['__proto__', 'constructor', 'prototype'].includes(person) || !Array.isArray(accounts)) continue;
      const valid = accounts.filter(
        a => ['anilist', 'mal'].includes(a?.provider) && typeof a.name === 'string' && /^[-\w]{1,50}$/.test(a.name)
      );
      if (valid.length) result[person] = valid.map(({ provider, name }) => ({ provider, name }));
    }
    return result;
  }
  async function load() {
    const response = await fetch('wrapped-profiles.json', { cache: 'no-cache' });
    if (!response.ok) throw Error('Gruppenprofile nicht erreichbar');
    return normalize(await response.json());
  }
  // Only expand a current plan selection for individual group activities.
  // Historical sheet column labels and plan statistics must remain untouched.
  const sharedPlans = Object.freeze({ MaRyo: Object.freeze(['Ryo', 'Marvin']) });
  function individualParticipants(plan, { alphabetical = false } = {}) {
    if (typeof plan !== 'string' || !plan) return [];
    const result = Object.hasOwn(sharedPlans, plan) ? [...sharedPlans[plan]] : [plan];
    return alphabetical ? result.sort() : result;
  }
  return { normalize, load, individualParticipants };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = MemberMappings;
