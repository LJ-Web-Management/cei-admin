import test from 'node:test';
import assert from 'node:assert/strict';
import { pickHero, popupOnPage, popupDue, inTime } from '../web/site/schedule.js';
import { checkGrant, can, passwordStrength } from '../core/permissions.js';

const at = (s) => new Date(s);
test('Christmas wins over the rest of winter, and night over day', () => {
  const list = [{ id: 'xmas', when: 'dates', from: '12-01', to: '12-26' }, { id: 'ny', when: 'dates', from: '12-27', to: '01-02' }, { id: 'winter-night', when: 'winter', timeFrom: '18:00', timeTo: '06:00' }, { id: 'winter', when: 'winter' }, { id: 'any', when: 'any' }];
  const id = (d) => pickHero(list, at(d))?.id;
  assert.equal(id('2026-12-25T10:00'), 'xmas'); assert.equal(id('2026-12-31T10:00'), 'ny'); assert.equal(id('2027-01-02T10:00'), 'ny');
  assert.equal(id('2027-01-15T10:00'), 'winter'); assert.equal(id('2027-01-15T23:00'), 'winter-night'); assert.equal(id('2027-01-15T06:00'), 'winter');
  assert.equal(id('2028-02-29T10:00'), 'winter'); assert.equal(id('2027-07-01T10:00'), 'any');
  assert.equal(pickHero(list, at('2027-01-15T04:00:00Z'), 'America/Los_Angeles').id, 'winter-night');
  assert.ok(inTime('18:00', '18:00', '06:00') && !inTime('06:00', '18:00', '06:00'));
});
test('popup targeting', () => {
  assert.ok(popupOnPage({ pages: ['courses'] }, '/training/welder/')); assert.ok(!popupOnPage({ pages: ['courses'] }, '/training/'));
  assert.ok(popupOnPage({ pages: ['home'] }, '/index.html')); assert.ok(popupOnPage({ pages: ['custom'], paths: ['/careers/*'] }, '/careers/x/salary/'));
  assert.ok(!popupOnPage({ pages: ['all'], exclude: ['/checkout/*'] }, '/checkout/?course=x'));
  assert.ok(!popupDue({ frequency: 'once' }, { at: 0 })); assert.ok(popupDue({ frequency: 'once' }, null)); assert.ok(popupDue({ frequency: 'days', everyDays: 3 }, { at: Date.now() - 4 * 864e5 }));
});
test('nobody can give access they lack', () => {
  const boss = { role: 'custom', sections: ['users', 'sales'], canGrant: true }, plain = { role: 'custom', sections: ['users', 'sales'] };
  checkGrant(boss, null, { role: 'custom', sections: ['sales'] });
  assert.throws(() => checkGrant(boss, null, { role: 'custom', sections: ['apikeys'] }), /only give access you have/);
  assert.throws(() => checkGrant(boss, null, { role: 'admin' }), /Only an admin/);
  assert.throws(() => checkGrant(boss, { role: 'admin' }, { role: 'custom', sections: [] }), /only an admin/);
  assert.throws(() => checkGrant(plain, null, { role: 'custom', sections: ['sales'] }), /can't give access/);
  assert.ok(!can({ role: 'bot', sections: ['users', 'apikeys', 'sales'] }, 'apikeys')); assert.ok(can({ role: 'bot', sections: ['sales'] }, 'sales'));
  assert.ok(passwordStrength('admin').weak && !passwordStrength('Tr4il-mossy-Kettle-91').weak);
});
