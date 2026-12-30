// Everything a new installation starts with. All of it can be changed in the panel.
export const DEFAULT_RECIPIENT = 'hasan@hazwoperosha.org';
export const INDEXES = {
  sales: ['date', 'email', 'dedupe'], customers: ['email'], contacts: ['list', 'email', 'token'], sends: ['campaignId', 'status', 'token', 'messageId', 'email', 'contactId'],
  outbox: ['status'], sessions: ['userId'], messages: ['status'], inbox: ['list'], jobs: ['status', 'slug'], users: ['username'], log: ['at'], changes: ['status']
};

export const NOTIFICATIONS = {
  new_sale: ['New sale', 'A course was bought on the website or added by an API.'],
  new_contact: ['New contact us form', 'Someone sent the contact form.'],
  new_subscriber: ['New newsletter subscriber', 'Someone signed up on the website.'],
  unsubscribed: ['Unsubscribe', 'Someone left the newsletter or cold email list.'],
  new_reply: ['Reply to a campaign', 'A person answered a newsletter or cold email.'],
  campaign_done: ['Campaign finished', 'Every email of a campaign has been sent.'],
  course_ready: ['Course generated', 'A course finished. The email has the SCORM package and the JSON.'],
  course_failed: ['Course generation failed', 'A course stopped with an error.'],
  change_request: ['AI changes to review', 'A bot sent a batch of changes that needs your approval.'],
  key_failed: ['API key stopped working', 'A provider refused a saved key, and a backup took over if there is one.'],
  sender_failed: ['Sending email stopped working', 'A sending address could not send with any of its keys.'],
  new_user: ['New user', 'Someone was added to the admin panel.']
};

// The public Stripe key of the website's checkout (the same one is on the checkout page, so it is not a secret). With the
// one-time code of an order, it can look up that one payment and nothing else. Keep it equal to the website's site.config.mjs.
export const STRIPE_PUBLIC_KEY = 'pk_live_doCHB0jglD5eISjEmB1vB6mb00xIg51noK';

export const SETTINGS = {
  id: 'main', siteUrl: 'https://cei.ictraining.us', adminUrl: '', origins: ['https://cei.ictraining.us', 'https://cei-ictraining.pages.dev', 'https://www.careereducationinstitute.org'],
  timeZone: 'America/Los_Angeles', brandName: 'Career Education Institute',
  postalAddress: '11901 Santa Monica Blvd., Suite # 414, Los Angeles, CA 90025', footerText: '',
  trackOpens: true, trackClicks: true,
  heroTimeZone: 'visitor', heroHeadline: '', heroSubhead: '',
  autoCourse: { on: false, verifiedOnly: true, once: true, dailyCap: 5 }
};

// The automatic emails. Each uses the one enabled template of its slot.
export const SLOTS = {
  'newsletter-subscribe': ['Newsletter: subscribed', 'Sent when someone signs up for the newsletter.'],
  'newsletter-unsubscribe': ['Newsletter: unsubscribed', 'Sent when someone unsubscribes.'],
  'contact-received': ['Contact us: we got your message', 'Sent when someone sends the contact form.'],
  'contact-reply': ['Contact us: reply', 'Wraps the reply you write in Contact us. Keep {{reply}} in it.']
};
export const DISCOUNT_LINE = 'Your discount code: **{{discount_code}}**{{#if discount_offer}} ({{discount_offer}}){{/if}}. Enter it at checkout.';
export const TEMPLATES = [
  { slot: 'newsletter-subscribe', name: 'Newsletter: subscribed', subject: 'You’re subscribed, {{first_name}}', style: 'branded', preheader: 'New career articles, salary updates and training tips.',
    message: 'Hi {{first_name}},\n\nThanks for signing up for the Career Education Institute newsletter. You’ll get new career articles, salary updates, training tips and hiring insights by email.\n\n{{#if discount_code}}' + DISCOUNT_LINE + '{{/if}}\n\n[button: Browse career guides](https://cei.ictraining.us/guides/)\n\nIf you didn’t sign up, you can [unsubscribe]({{unsubscribe_url}}) at any time.' },
  { slot: 'newsletter-unsubscribe', name: 'Newsletter: unsubscribed', subject: 'You’ve been unsubscribed', style: 'branded', preheader: '',
    message: 'Hi {{first_name}},\n\nYou won’t get any more newsletter emails at {{email}}.\n\nChanged your mind? You can [sign up again](https://cei.ictraining.us/newsletter/) whenever you like.' },
  { slot: 'contact-received', name: 'Contact us: we got your message', subject: 'We got your message', style: 'branded', preheader: 'We’ll reply as soon as we can.',
    message: 'Hi {{first_name}},\n\nThanks for contacting Career Education Institute. We got your message and will reply by email, usually within one business day.\n\nIf it’s urgent, call us at 1-866-429-6742.' },
  { slot: 'contact-reply', name: 'Contact us: reply', subject: 'Re: {{subject|your message}}', style: 'branded', preheader: '',
    message: 'Hi {{first_name}},\n\n{{reply}}\n\nCareer Education Institute\n1-866-429-6742\n\n---\n\n**You wrote:**\n\n{{original_message}}' }
];

const hero = (name, o) => ({ name, enabled: true, when: 'any', from: '', to: '', timeFrom: '', timeTo: '', days: [], image: '', effect: 'none', overlay: 45, color: '#022350', color2: '#0c3a6e', headline: '', subhead: '', ...o });
// Takes over from the newsletter popup that was built into the blog.
export const POPUPS = [{ name: 'Newsletter sign-up', enabled: true, heading: 'Get new career articles by email', message: 'Career advice, salary updates, training tips and hiring insights from our blog, sent to your inbox.', image: '', imageAlt: '', buttonText: 'Sign up', buttonUrl: '', signup: true, signupTags: [], look: 'light', place: 'center', pages: ['blog'], paths: [], exclude: [], trigger: 'delay', delay: 1.2, scroll: 50, frequency: 'once', everyDays: 7, startsAt: '', endsAt: '', order: 0 }];
export const HEROES = [
  hero('Christmas', { when: 'dates', from: '12-01', to: '12-26', effect: 'snow', color: '#0b3b2e', color2: '#5c1220' }),
  hero('New Year', { when: 'dates', from: '12-27', to: '01-02', effect: 'snow', color: '#1a1440', color2: '#022350' }),
  hero('Night', { timeFrom: '20:00', timeTo: '06:00', effect: 'season', color: '#01101f', color2: '#022350', enabled: false }),
  hero('Winter', { when: 'winter', effect: 'snow', color: '#021a38', color2: '#0c3a6e' }),
  hero('Spring', { when: 'spring', effect: 'rain', color: '#04324a', color2: '#036f86' }),
  hero('Summer', { when: 'summer', effect: 'sun', color: '#022350', color2: '#0b56b8' }),
  hero('Autumn', { when: 'autumn', effect: 'leaves', color: '#1d1a2e', color2: '#4a2412' })
].map((h, i) => ({ ...h, order: i + 1 }));

export const LINKHUB_REPO = 'LJ-Web-Management/linkhub-data';
export const LINKHUB_SITES = [
  { file: 'careereducationinstitute.json', name: 'Career Education Institute', url: 'https://linkhub.cei.ictraining.us/', color: '#cc9628' },
  { file: 'ictraining.json', name: 'Industrial Certified Training', url: 'https://linkhub.ictraining.us/', color: '#1d5fd6' },
  { file: 'ai-skills.json', name: 'AI Skills', url: 'https://linkhub.aiskills.ictraining.us/', color: '#01335d' },
  { file: 'hazwoper-osha.json', name: 'HAZWOPER-OSHA', url: 'https://linkhub.hazwoper-osha.com/', color: '#fecc07' }
];
export const NETWORKS = { facebook: 'Facebook', instagram: 'Instagram', youtube: 'YouTube', tiktok: 'TikTok', spotify: 'Spotify', applepodcasts: 'Apple Podcasts', x: 'X (Twitter)', linkedin: 'LinkedIn', pinterest: 'Pinterest', website: 'Website' };

// group: what the key is for. config: extra, non-secret fields.
export const PROVIDERS = {
  anthropic: { name: 'Claude (Anthropic)', group: 'ai', secret: 'API key', config: { model: 'Model (optional)' } },
  openai: { name: 'ChatGPT (OpenAI)', group: 'ai', secret: 'API key', config: { model: 'Model (optional)' } },
  resend: { name: 'Resend', group: 'email', secret: 'API key' },
  sendgrid: { name: 'SendGrid', group: 'email', secret: 'API key' },
  postmark: { name: 'Postmark', group: 'email', secret: 'Server token', config: { stream: 'Message stream (optional)' } },
  mailgun: { name: 'Mailgun', group: 'email', secret: 'API key', config: { domain: 'Sending domain', region: 'Region: us or eu' } },
  smtp: { name: 'SMTP (Amazon SES, Google Workspace, any mailbox)', group: 'email', secret: 'Password', config: { host: 'Server', port: 'Port (587 or 465)', user: 'Username' } },
  imap: { name: 'IMAP inbox password', group: 'inbox', secret: 'Password or app password' },
  github: { name: 'GitHub token', group: 'github', secret: 'Fine-grained token' },
  stripe: { name: 'Stripe restricted key (optional)', group: 'payments', secret: 'Restricted key, read access to PaymentIntents' },
  google_search: { name: 'Google Search Console', group: 'search', secret: 'Service account key, the whole JSON file' },
  google_tts: { name: 'Google Text-to-Speech', group: 'course', secret: 'API key' },
  gemini: { name: 'Google Gemini', group: 'course', secret: 'API key' },
  recraft: { name: 'Recraft', group: 'course', secret: 'API key' },
  xai: { name: 'xAI (Grok video)', group: 'course', secret: 'API key' },
  lms: { name: 'LMS upload', group: 'course', secret: 'API token', config: { url: 'Upload address (https://)', name: 'Name shown in the course builder' } }
};
export const MAX_AI_KEYS = 3;
