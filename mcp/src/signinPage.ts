// The "Sign in to Velaro Events" page an MCP app (Claude, ChatGPT, Cursor...) opens when someone connects.
// One page does sign-in and consent: it names the app asking and where access goes, then signs the
// person in with a texted code (default) or email and password. Brand: Progress ring, emerald/gold/ivory.

export const esc = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export type Step = 'phone' | 'code' | 'email';

export interface PageModel {
  handle: string;
  clientName: string;
  clientDomain?: string;
  redirectHost: string;
  redirectIsLoopback: boolean;
  step: Step;
  phone?: string;
  email?: string;
  error?: string;
  notice?: string;
}

const CSS = `
:root{--em:#0B4F3E;--gold:#D4AF37;--ivory:#FAF8F5;--ink:#132620;--muted:#55665f;--line:#e3e0d8;--err:#b3261e}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--ivory);color:var(--ink);
font:16px/1.5 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:24px}
.card{width:100%;max-width:420px;background:#fff;border:1px solid var(--line);border-radius:16px;padding:28px 24px;box-shadow:0 8px 30px rgba(19,38,32,.08)}
.logo{height:34px;display:block;margin:0 0 20px}.logo-dark{display:none}
h1{font:600 22px/1.25 "Space Grotesk",Inter,system-ui,sans-serif;margin:0 0 8px}
p{margin:0 0 14px}.muted{color:var(--muted);font-size:14px}
.who{border-left:3px solid var(--gold);padding:8px 12px;margin:0 0 18px;font-size:14px;color:var(--muted)}
.who strong{color:var(--ink)}
.warn{background:rgba(212,175,55,.14);border-radius:8px;padding:10px 12px;font-size:14px;margin:0 0 16px}
label{display:block;font-weight:500;font-size:14px;margin:0 0 6px}
input[type=tel],input[type=email],input[type=password],input[type=text]{width:100%;font-size:16px;min-height:44px;padding:10px 12px;border:1px solid var(--line);
border-radius:10px;background:transparent;color:inherit;margin:0 0 14px}
input:focus{outline:2px solid var(--em);outline-offset:1px}
input[aria-invalid=true]{border-color:var(--err)}
.code{letter-spacing:.4em;text-align:center;font-variant-numeric:tabular-nums}
.btn{width:100%;min-height:44px;border:0;border-radius:10px;background:var(--em);color:#fff;font:600 16px Inter,system-ui,sans-serif;cursor:pointer}
.btn[disabled]{opacity:.6;cursor:progress}
.link{background:none;border:0;padding:0;color:var(--em);font:inherit;font-size:14px;text-decoration:underline;cursor:pointer;min-height:44px}
@media (prefers-color-scheme:dark){.link{color:var(--gold)}}
.row{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
.err{color:var(--err);font-size:14px;margin:-8px 0 14px}
.ok{color:var(--em);font-size:14px;margin:0 0 14px}
.foot{margin-top:18px;font-size:13px;color:var(--muted)}
@media (prefers-color-scheme:dark){:root{--ivory:#0c1512;--ink:#FAF8F5;--muted:#a9b8b1;--line:#24352f;--err:#ff8a80}
.card{background:#132620!important}.btn{background:var(--gold)!important;color:#132620!important}.logo-light{display:none!important}.logo-dark{display:block!important}}
@media (prefers-reduced-motion:no-preference){.card{animation:in .2s ease-out}@keyframes in{from{opacity:0;transform:translateY(4px)}}}
`;

// Disables the button while posting (no double submit), and sends the code form at the 6th digit.
const JS = `
document.querySelectorAll('form').forEach(f=>f.addEventListener('submit',e=>{const b=e.submitter||f.querySelector('.btn');
if(f.dataset.sent){e.preventDefault();return}f.dataset.sent='1';if(b&&b.classList.contains('btn')){b.disabled=true;b.textContent=b.dataset.busy||'…'}
if(e.submitter&&e.submitter.name){const h=document.createElement('input');h.type='hidden';h.name=e.submitter.name;h.value=e.submitter.value;f.appendChild(h)}}));
const c=document.getElementById('code');if(c){c.addEventListener('input',()=>{c.value=c.value.replace(/\\D/g,'').slice(0,6);
if(c.value.length===6)c.form.requestSubmit()});c.focus()}
`;

function shell(title: string, body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark"><meta name="robots" content="noindex">
<title>${esc(title)}</title><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Space+Grotesk:wght@600&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body><main class="card">
<img class="logo logo-light" src="/brand/lockup-ink.svg" alt="Velaro Events">
<img class="logo logo-dark" src="/brand/lockup-reversed.svg" alt="Velaro Events">
${body}
<p class="foot">Velaro Events. The app gets the same access you have in Velaro Events, for your own events only. You can disconnect it any time in the app's settings.</p>
</main><script>${JS}</script></body></html>`;
}

export function signInPage(m: PageModel): string {
  const app = esc(m.clientName);
  const who = `<div class="who"><strong>${app}</strong> wants to use your Velaro Events account.<br>
${m.clientDomain ? `Published by <strong>${esc(m.clientDomain)}</strong>. ` : 'This app named itself; the name is not verified. '}Access goes to <strong>${esc(m.redirectHost)}</strong>.</div>
${m.redirectIsLoopback ? '<p class="warn">This sends access to an app on your own computer. Continue only if you just started connecting from it.</p>' : ''}`;
  const hidden = `<input type="hidden" name="handle" value="${esc(m.handle)}">`;
  const err = (on: boolean) => (on && m.error ? `<p class="err" id="err" role="alert">${esc(m.error)}</p>` : '');
  const invalid = m.error ? ' aria-invalid="true" aria-describedby="err"' : '';
  const deny = `<form method="post" class="row">${hidden}<button class="link" name="decision" value="deny">Cancel, don't connect</button></form>`;

  let form: string;
  if (m.step === 'code') {
    form = `<form method="post" autocomplete="off">${hidden}<input type="hidden" name="step" value="verify"><input type="hidden" name="phone" value="${esc(m.phone ?? '')}">
${m.notice ? `<p class="ok" role="status">${esc(m.notice)}</p>` : ''}
<label for="code">6-digit code sent to ${esc(m.phone ?? '')}</label>
<input id="code" class="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="\\d{6}" maxlength="6" required${invalid}>
${err(true)}<button class="btn" data-busy="Checking…">Allow and connect</button></form>
<div class="row"><form method="post">${hidden}<input type="hidden" name="step" value="send"><input type="hidden" name="phone" value="${esc(m.phone ?? '')}"><button class="link">Send a new code</button></form>
<form method="post">${hidden}<input type="hidden" name="step" value="phone"><button class="link">Use another number</button></form></div>`;
  } else if (m.step === 'email') {
    form = `<form method="post">${hidden}<input type="hidden" name="step" value="password">
<label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" value="${esc(m.email ?? '')}" required autofocus${invalid}>
<label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required>
${err(true)}<button class="btn" data-busy="Signing in…">Allow and connect</button></form>
<form method="post">${hidden}<input type="hidden" name="step" value="phone"><button class="link">Use my phone number instead</button></form>`;
  } else {
    form = `<form method="post">${hidden}<input type="hidden" name="step" value="send">
<label for="phone">Mobile number</label><input id="phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="0754 123 456" value="${esc(m.phone ?? '')}" required autofocus${invalid}>
${err(true)}<button class="btn" data-busy="Sending…">Text me a code</button></form>
<form method="post">${hidden}<input type="hidden" name="step" value="email"><button class="link">Use email instead</button></form>`;
  }
  return shell(`Connect ${m.clientName} to Velaro Events`, `<h1>Sign in to connect</h1>${who}${form}${deny}`);
}

export function messagePage(title: string, text: string): string {
  return shell(title, `<h1>${esc(title)}</h1><p>${esc(text)}</p><p class="muted">Go back to the app and start connecting again.</p>`);
}
