import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeTags, renderEmail, messageToHtml, contactVars, cleanHtml } from '../core/render.js';

test('missing tags never leave holes', () => {
  assert.equal(mergeTags('Hi {{first_name}},', {}), 'Hi there,');
  assert.equal(mergeTags('Hi {{first_name}},', { first_name: 'Ana' }), 'Hi Ana,');
  assert.equal(mergeTags('Thanks {{first_name}}, bye', {}), 'Thanks, bye');
  assert.equal(mergeTags('News, {{first_name}}!', {}), 'News!');
  assert.equal(mergeTags('For the team at {{company|your company}}.', {}), 'For the team at your company.');
  assert.equal(mergeTags('{{first_name}}, a new course', {}), 'a new course');
  assert.equal(mergeTags('A{{#if company}} at {{company}}{{else}} there{{/if}}.', {}), 'A there.');
  assert.equal(mergeTags('A{{#if company}} at {{company}}{{/if}}.', { company: 'X' }), 'A at X.');
  assert.equal(mergeTags('x {{#if a}}y', {}), 'x y');
  assert.equal(mergeTags('Oops {{ not a tag! }} ok {{unknown}}', {}), 'Oops ok');
  assert.equal(mergeTags('({{company}}) ok', {}), 'ok');
});
test('an email with only an address renders without a single brace or "undefined"', () => {
  const r = renderEmail({ subject: '{{first_name}}, new at {{company}}', message: 'Hi {{first_name}},\n\nTags: {{tags}} {{custom}}\n\n{{#if state}}In {{state}}{{/if}}' }, contactVars({ email: 'a@b.co' }));
  for (const s of [r.subject, r.html, r.text]) assert.ok(!/\{\{|undefined|null|\u0001/.test(s), s);
  assert.match(r.text, /Hi there,/);
});
test('values cannot inject HTML', () => {
  const r = renderEmail({ subject: 's', message: 'Hi {{first_name}}' }, { first_name: '<img src=x onerror=alert(1)>' });
  assert.ok(!r.html.includes('<img src=x'));
  const h = renderEmail({ subject: 's', html: '<p>Hi {{first_name}}</p>' }, { first_name: '<b>x</b>' });
  assert.ok(h.html.includes('&lt;b&gt;'));
  assert.ok(!/javascript:/.test(messageToHtml('[x](javascript:alert(1))').match(/href="[^"]*"/)?.[0] || ''));
  assert.ok(!/<script|onclick/i.test(cleanHtml('<script>x</script><a onclick="y()" href="javascript:1">z</a>')));
});
test('formatting', () => {
  const h = messageToHtml('# Title\nLine one\nline **two**\n\n- a\n- b\n\n[button: Go](https://x.co/a?b=1&c=2)\n\nSee https://x.co/y.');
  assert.match(h, /<h1[^>]*>Title<\/h1>/); assert.match(h, /Line one<br>line <strong>two<\/strong>/); assert.match(h, /<li[^>]*>a<\/li>/);
  assert.match(h, /href="https:\/\/x\.co\/a\?b=1&amp;c=2"/); assert.match(h, /x\.co\/y<\/a>\./);
});
