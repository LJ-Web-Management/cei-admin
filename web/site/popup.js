// Draws one popup. It lives in a shadow root, so the website's styles and the popup's can't disturb each other.
const CSS = `:host{all:initial}*{box-sizing:border-box}
.shade{position:fixed;inset:0;background:rgba(2,18,42,.62);z-index:2147483000;display:grid;place-items:center;padding:20px;animation:in .2s}
.box{position:relative;font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;width:100%;max-width:460px;max-height:calc(100vh - 40px);overflow:auto;border-radius:14px;background:var(--bg);color:var(--ink);box-shadow:0 18px 50px rgba(2,18,42,.35)}
.dark{--bg:#022350;--ink:#fff;--btn:#cc9628;--btnink:#022350;--head:#ffd98a}.light{--bg:#fff;--ink:#1d2433;--btn:#022350;--btnink:#fff;--head:#022350}.gold{--bg:#fdf2d8;--ink:#1d2433;--btn:#022350;--btnink:#fff;--head:#022350}
.pic{display:block;width:100%;max-height:220px;object-fit:cover}.in{padding:26px 28px 28px}
h2{font:700 25px/1.2 "Iowan Old Style",Charter,Cambria,Georgia,serif;color:var(--head);margin:0 28px 10px 0}
.msg>*:first-child{margin-top:0}.msg p{margin:0 0 12px}.msg a{color:inherit}.msg img{max-width:100%}
.go{display:inline-block;font:inherit;font-weight:700;background:var(--btn);color:var(--btnink)!important;border:0;border-radius:8px;padding:12px 20px;text-decoration:none;cursor:pointer;margin-top:4px}
form{display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 4px}input{flex:1 1 180px;min-width:0;font:inherit;padding:11px 12px;border:1px solid #8a93a6;border-radius:8px;background:#fff;color:#1d2433}form .go{margin:0}
.gift{display:grid;gap:8px;margin:6px 0 0;animation:up .3s}.gift p{margin:0}.code{display:flex;align-items:center;justify-content:space-between;gap:12px;border:2px dashed var(--btn);border-radius:10px;padding:8px 8px 8px 16px}.code b{font:700 20px/1.3 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.06em;overflow-wrap:anywhere;user-select:all;-webkit-user-select:all}.code .go{margin:0;padding:9px 16px;min-width:92px}
.hp{position:absolute;left:-9999px}.note{font-size:13.5px;margin:8px 0 0}
.x{position:absolute;top:10px;right:10px;width:36px;height:36px;border:0;border-radius:50%;background:rgba(127,127,127,.28);color:inherit;font:22px/1 Arial;cursor:pointer;z-index:1}
.x:focus-visible,.go:focus-visible,input:focus-visible{outline:3px solid #cc9628;outline-offset:2px}
.corner{position:fixed;right:20px;bottom:20px;z-index:2147483000;width:min(380px,calc(100vw - 32px));animation:up .25s}.corner .in{padding:22px 22px 24px}.corner h2{font-size:21px}
.bar{position:fixed;left:0;right:0;bottom:0;z-index:2147483000;animation:up .25s}.bar .box{max-width:none;border-radius:0}.bar .in{display:flex;gap:10px 24px;align-items:center;justify-content:center;flex-wrap:wrap;padding:14px 60px 14px 20px}.bar h2{font-size:19px;margin:0}.bar .msg p{margin:0}.bar .pic{display:none}.bar .go{margin:0;padding:9px 16px}
.preview .shade,.preview .corner,.preview .bar{position:absolute}
@keyframes in{from{opacity:0}}@keyframes up{from{transform:translateY(20px);opacity:0}}@media(prefers-reduced-motion:reduce){*{animation:none!important}}`;
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k in e) e[k] = v; else e.setAttribute(k, v); } e.append(...kids.filter(Boolean)); return e; };
export function openPopup(p, { parent = document.body, preview = false, subscribe, onClose = () => {}, onAction = () => {} } = {}) {
  const host = el('div'), root = host.attachShadow({ mode: 'open' }), back = document.activeElement; let onKey;
  const close = (done) => { document.removeEventListener('keydown', onKey, true); host.remove(); if (!preview) back?.focus?.({ preventScroll: true }); onClose(!!done); };
  const x = el('button', { type: 'button', className: 'x', 'aria-label': 'Close' }, '×'); x.onclick = () => close();
  const msg = el('div', { className: 'msg' }); msg.innerHTML = p.html || ''; // the admin panel's own formatter made this, with everything escaped
  let form;
  if (p.signup) {
    const mail = el('input', { type: 'email', name: 'email', required: true, placeholder: 'Email address', 'aria-label': 'Email address', autocomplete: 'email' }), trap = el('input', { name: 'website', tabIndex: -1, autocomplete: 'off', className: 'hp', 'aria-hidden': 'true' }), send = el('button', { className: 'go' }, p.buttonText || 'Sign up'), note = el('p', { className: 'note', role: 'status' });
    form = el('div', {}, el('form', {}, mail, trap, send), note);
    const thanks = (r) => {
      form.firstChild.remove(); if (!r?.code) { note.textContent = 'Thanks! Check your inbox.'; return; }
      const code = el('b', {}, r.code), copy = el('button', { type: 'button', className: 'go' }, 'Copy');
      copy.onclick = async () => { try { await navigator.clipboard.writeText(r.code); copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 1800); } catch { getSelection().selectAllChildren(code); } };
      note.textContent = 'Enter it at checkout.'; note.before(el('div', { className: 'gift' }, el('p', {}, r.offer ? `Thanks! Here’s your code for ${r.offer}:` : 'Thanks! Here’s your discount code:'), el('div', { className: 'code' }, code, copy))); copy.focus({ preventScroll: true });
    };
    form.firstChild.onsubmit = async (e) => { e.preventDefault(); if (preview) { if (p.discountCode) thanks({ code: p.discountCode, offer: p.discountOffer }); else note.textContent = 'Preview only.'; return; } send.disabled = true; try { thanks(await subscribe({ email: mail.value, website: trap.value, popup: p.id })); onAction(); } catch (err) { note.textContent = err.message; send.disabled = false; } };
  }
  const go = !p.signup && p.buttonText && p.buttonUrl && el('a', { className: 'go', href: p.buttonUrl }, p.buttonText); if (go) go.onclick = (e) => { if (preview) e.preventDefault(); else onAction(); };
  const id = 'cei-popup-title', box = el('div', { className: `box ${p.look || 'dark'}`, role: p.place === 'center' ? 'dialog' : 'region', 'aria-modal': p.place === 'center' ? 'true' : 'false', ...(p.heading ? { 'aria-labelledby': id } : { 'aria-label': 'Message' }) }, x, p.image && el('img', { className: 'pic', src: p.image, alt: p.imageAlt || '' }), el('div', { className: 'in' }, p.heading && el('h2', { id }, p.heading), p.html && msg, form, go));
  const wrap = el('div', { className: p.place === 'corner' ? 'corner' : p.place === 'bar' ? 'bar' : 'shade' }, box); if (p.place === 'center') wrap.onclick = (e) => { if (e.target === wrap) close(); };
  root.append(el('style', {}, CSS), el('div', { className: preview ? 'preview' : '' }, wrap)); parent.append(host);
  if (!preview) { onKey = (e) => { if (e.key === 'Escape') close(); if (e.key === 'Tab' && p.place === 'center') { const f = [...root.querySelectorAll('button,a[href],input:not(.hp)')], i = f.indexOf(root.activeElement); e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus(); } }; document.addEventListener('keydown', onKey, true); if (p.place === 'center') x.focus({ preventScroll: true }); }
  return { close, host };
}
