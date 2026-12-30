// Instructions an AI reads before it uses the API: GET /api/v1/guide.
import { SECTIONS } from './permissions.js';
import { LINKHUB_SITES, SLOTS } from './defaults.js';
const DAY = 'MM-DD', TIME = 'HH:MM (24 hours)';
const FIELDS = {
  templates: ['templates', { slot: `one of ${Object.keys(SLOTS).join(', ')}`, name: 'text', subject: 'text, merge tags allowed', preheader: 'text', message: 'text in the message format below', html: 'full HTML instead of message (optional)', style: 'branded | plain', enabled: 'true | false; one template per slot is on, so enabling one turns the others off' }],
  heroes: ['hero', { name: 'text', enabled: 'true | false', when: 'any | winter | spring | summer | autumn | dates', from: `${DAY}, for when=dates`, to: `${DAY}, for when=dates; may run past New Year`, timeFrom: TIME, timeTo: TIME, days: 'list of weekdays, 0 = Sunday; empty = every day', image: 'https:// image, 2000 px wide or more (optional)', color: '#rrggbb', color2: '#rrggbb, the other end of the gradient', effect: 'none | season | snow | rain | sun | leaves', overlay: '0 to 90, how dark the picture gets behind the text', headline: 'text; empty keeps the normal headline', subhead: 'text', order: 'number; the lowest that fits the date and time is shown' }],
  popups: ['popups', { name: 'text', enabled: 'true | false', heading: 'text', message: 'message format', image: 'https:// image', buttonText: 'text', buttonUrl: 'https:// or /path/', signup: 'true shows a newsletter sign-up box', signupTags: 'list', discountCode: 'optional; a code that already works at checkout, shown and emailed to people who sign up', discountOffer: 'what the code gives, such as 10% off your first course', look: 'dark | light | gold', place: 'center | corner | bar', pages: 'list of all, home, courses, blog, custom', paths: 'for custom, such as ["/training/welder/", "/careers/*"]', exclude: 'list of paths', trigger: 'delay | scroll | exit', delay: 'seconds', scroll: 'percent', frequency: 'once (first visit) | session | days | always', everyDays: 'number', startsAt: 'date', endsAt: 'date' }],
  content: ['newsletter or cold', { list: 'newsletter | cold', name: 'text', subject: 'text; leave empty on a follow-up to answer in the same thread', preheader: 'text', message: 'message format', style: 'branded | plain', tags: 'list, matched with contact tags' }],
  campaigns: ['newsletter or cold', { list: 'newsletter | cold', name: 'text', contentIds: 'list of content ids', pick: 'random | tags', audience: '{ tags: [], match: any | all, exclude: [], sample: 0 = everyone, customers: any | only | not }', followups: '[{ days, contentId }]', senderIds: 'list; empty = every address allowed to send this list' }],
  contacts: ['newsletter or cold', { list: 'newsletter | cold', email: 'required', first: 'text', last: 'text', phone: 'text', company: 'text', tags: 'list', fields: '{ any_name: value } for your own merge tags' }],
  customers: ['customers', { email: 'required', first: 'text', last: 'text', phone: 'text', company: 'text', address: 'text', city: 'text', state: 'text', zip: 'text', tags: 'list', notes: 'text' }],
  sales: ['sales', { date: 'date', course: 'required', price: 'number per seat', seats: 'number', total: 'number (optional)', email: 'required', first: 'text', last: 'text', phone: 'text', company: 'text', orderRef: 'text' }],
  unsublinks: ['newsletter', { slug: 'end of the link', heading: 'text', message: 'text', done: 'text after unsubscribing', tag: 'only leaves this tag (optional)', redirect: 'https:// (optional)' }],
  courses: ['courses', { name: 'text', link: 'https:// course page to read the brief and modules from', minutes: '10 to 600, when there is no page', level: 'Beginner | Intermediate | Advanced', audience: 'text', goals: 'text' }],
  linkhub: ['linkhub', { id: LINKHUB_SITES.map((s) => s.file).join(' | '), data: '{ sections: [{ title, links: [{ title, subtitle, url, icon }] }], social: [{ network, url }] }; send the whole page, read it first with GET /linkhub/<id>' }],
  settings: ['hero', { heroHeadline: 'text', heroSubhead: 'text', heroTimeZone: 'visitor or a zone such as America/Los_Angeles' }]
};
export function apiGuide({ user, sections, base }) {
  const mine = Object.fromEntries(Object.entries(FIELDS).filter(([, [s]]) => s.split(' or ').some((x) => sections.includes(x))).map(([k, [, f]]) => [k, f]));
  return {
    about: 'Admin panel API of Career Education Institute. Send changes in a batch; a person reviews and approves them before anything goes live.',
    baseUrl: `${base}/api/v1`, auth: 'Authorization: Bearer <bot token>', you: { username: user.username, sections: sections.map((s) => SECTIONS[s]), changesNeedApproval: user.needsApproval !== false },
    read: { 'GET /r/<resource>?q=&limit=&offset=': 'list records; add list=newsletter or list=cold for contacts, content and campaigns', 'GET /r/<resource>/<id>': 'one record', 'GET /linkhub/<file>': 'a Linkhub page', 'POST /preview': 'render an email: { subject, message, style }', ...(sections.includes('contact') ? { 'GET /messages': 'contact us messages' } : {}) },
    submit: {
      'POST /batches': { title: 'Short name the reviewer sees', note: 'Why you suggest this', operations: [{ op: 'create', resource: 'content', ref: 'spring', data: { list: 'newsletter', name: 'Spring news', subject: 'New for spring', message: 'Hi {{first_name}},\n\n...' }, note: 'optional reason' }, { op: 'create', resource: 'campaigns', data: { list: 'newsletter', name: 'Spring', contentIds: ['$ref:spring'] } }, { op: 'enable', resource: 'heroes', id: '<id>' }] },
      operations: 'op is create, update, enable, disable, delete or import (data.rows). update needs only the fields that change. "$ref:name" points to an earlier create in the same batch. Up to 200 operations. If one is wrong, nothing is submitted and every error is listed.',
      'GET /batches/<id>': 'status of a batch and of each operation: pending, applied, rejected or failed'
    },
    limits: 'You can’t launch campaigns, send emails or see users, API keys, sending emails or notification settings. A campaign you create is a draft.',
    messageFormat: 'Plain text. Blank line = new paragraph, # heading, - list, **bold**, [text](https://link), and on its own line [button: Label](https://link). Merge tags: {{first_name}}, {{last_name}}, {{company}}, {{email}}, {{tags}}, {{first_name|fallback}}, {{#if company}}...{{else}}...{{/if}}. Only email is always known, so write sentences that work without the rest.',
    resources: mine
  };
}
