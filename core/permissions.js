// Who may open which section, and who may hand access to others.
import { fail } from './util.js';

export const SECTIONS = {
  sales: 'Sales dashboard', customers: 'Customers', search: 'Search Console', analytics: 'Google Analytics', popups: 'Popups', hero: 'Homepage hero',
  newsletter: 'Newsletter', cold: 'Cold emailing', contact: 'Contact us', templates: 'Templates',
  courses: 'Course builder', linkhub: 'Linkhub', emails: 'Sending emails', notifications: 'Notifications',
  apikeys: 'API keys', changes: 'AI changes', users: 'Users'
};
export const ROLES = { admin: 'Admin', custom: 'Custom', bot: 'Bot' };
// A bot never reaches these, whatever its record says.
export const BOT_BLOCKED = ['users', 'apikeys', 'emails', 'notifications', 'changes'];
export const botSections = () => Object.keys(SECTIONS).filter((s) => !BOT_BLOCKED.includes(s));

export const sectionsOf = (u) => {
  if (!u || u.disabled) return [];
  if (u.role === 'admin') return Object.keys(SECTIONS);
  const own = (u.sections || []).filter((s) => SECTIONS[s]);
  return u.role === 'bot' ? own.filter((s) => !BOT_BLOCKED.includes(s)) : own;
};
export const can = (u, section) => sectionsOf(u).includes(section);
export const need = (u, section) => { if (!can(u, section)) fail(403, `You don't have access to ${SECTIONS[section] || 'this section'}.`); };
// "Can give access" is its own switch: opening Users is not enough to hand out access.
export const canGrant = (u) => u?.role === 'admin' || (u?.role === 'custom' && !!u.canGrant && can(u, 'users'));

// Checks one change to a user record. before is null for a new user. Nobody can give, or manage someone
// who already has, more than they have themselves.
export function checkGrant(actor, before, after) {
  if (actor.role === 'admin') return;
  if (!canGrant(actor)) fail(403, "You can't give access to other people. Ask an admin to turn on “Can give access” for you.");
  const mine = sectionsOf(actor);
  const outside = (u) => u.role === 'admin' || (u.sections || []).some((s) => !mine.includes(s));
  if (before && outside(before)) fail(403, 'This person has access you don’t have, so only an admin can change them.');
  if (after?.role === 'admin') fail(403, 'Only an admin can make someone an admin.');
  const extra = (after?.sections || []).filter((s) => !mine.includes(s));
  if (extra.length) fail(403, `You can only give access you have yourself. Remove: ${extra.map((s) => SECTIONS[s] || s).join(', ')}.`);
}

export function passwordStrength(pw = '', about = []) {
  const p = String(pw), low = p.toLowerCase();
  const common = ['password', 'admin', 'qwerty', 'letmein', 'welcome', '123456', '12345678', 'abc123', 'iloveyou', 'hazwoper', 'osha'];
  let bits = 0;
  if (p) {
    const pool = (/[a-z]/.test(p) ? 26 : 0) + (/[A-Z]/.test(p) ? 26 : 0) + (/\d/.test(p) ? 10 : 0) + (/[^a-zA-Z0-9]/.test(p) ? 30 : 0);
    bits = new Set(p).size > 1 ? Math.min(p.length, new Set(p).size * 2) * Math.log2(pool || 1) : 4;
  }
  const tips = [];
  if (p.length < 12) tips.push('Use 12 or more characters');
  if (common.some((c) => low.includes(c))) { bits = Math.min(bits, 20); tips.push('Avoid common words such as “password” or “admin”'); }
  if (about.some((a) => a && String(a).length > 2 && low.includes(String(a).toLowerCase()))) { bits = Math.min(bits, 24); tips.push('Leave out names, usernames and emails'); }
  if (/^\d+$/.test(p)) tips.push('Add letters');
  const score = bits < 28 ? 0 : bits < 45 ? 1 : bits < 65 ? 2 : 3;
  return { score, label: ['Weak', 'Fair', 'Good', 'Strong'][score], weak: score < 2, tips };
}
