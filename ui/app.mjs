// Sign-in, the post queue and connected accounts. Talks to /api/*; never shows tokens.
// All text from the server is inserted with textContent, never as HTML.
const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k !== null && k !== undefined)); return e; };
const STATUS_LABEL = {draft: 'Draft', approved: 'Approved', publishing: 'Publishing', processing: 'Instagram processing', published: 'Published', failed: 'Failed', needs_check: 'Needs check', canceled: 'Canceled'};
const central = new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
const centralParts = d => Object.fromEntries(new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).formatToParts(new Date(d)).map(p => [p.type, p.value]));

async function api(path, {method = 'GET', body} = {}) {
  const r = await fetch(path, {method, cache: 'no-store', headers: body ? {'Content-Type': 'application/json'} : {}, body: body ? JSON.stringify(body) : undefined});
  const out = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/api/auth/login') { showAuth(await api('/api/auth/session').catch(() => ({}))); }
  if (!r.ok) throw Object.assign(new Error(out.error || `Request failed (${r.status})`), {status: r.status, out});
  return out;
}

// ---------- sign-in ----------
let mode = 'login';
function showAuth(s) {
  $('#app').hidden = true; $('#authWrap').hidden = false; $('#auth').hidden = false;
  const form = $('#authForm');
  if (s && s.database === false) {
    $('#authTitle').textContent = 'Almost ready';
    $('#authNote').textContent = 'The database is not connected yet. In Vercel, open this project, go to Storage, and add a Neon Postgres database. Then reload this page.';
    form.hidden = true; return;
  }
  form.hidden = false;
  if (s?.setupNeeded) {
    mode = 'setup';
    $('#authTitle').textContent = 'Create the owner account';
    $('#authNote').textContent = s.setupAllowedHere ? 'Pick a username and a password of at least 12 characters. This only works once.' : 'Open t1-social-manager.vercel.app to create the owner account (it is protected by your Vercel sign-in).';
    form.hidden = !s.setupAllowedHere;
    form.elements.password.autocomplete = 'new-password';
    $('#authButton').textContent = 'Create account';
  } else {
    mode = 'login';
    $('#authTitle').textContent = 'Sign in';
    $('#authNote').textContent = '';
    form.elements.password.autocomplete = 'current-password';
    $('#authButton').textContent = 'Sign in';
  }
}

function showApp(s) {
  $('#auth').hidden = true; $('#authWrap').hidden = true; $('#app').hidden = false;
  $('#who').textContent = 'Signed in as ' + s.username;
  document.dispatchEvent(new CustomEvent('t1:signedin', {detail: s}));
  loadAccounts().then(loadQueue);
  if (new URLSearchParams(location.search).get('connected')) { $('#accStatus').textContent = 'Meta connected. Check each account is matched to the right brand.'; location.hash = '#accounts'; }
}

$('#authForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = new FormData(e.target);
  $('#authStatus').textContent = mode === 'setup' ? 'Creating…' : 'Signing in…';
  try {
    const s = await api(mode === 'setup' ? '/api/auth/setup' : '/api/auth/login', {method: 'POST', body: {username: f.get('username'), password: f.get('password')}});
    e.target.reset(); $('#authStatus').textContent = '';
    showApp(s);
  } catch (err) { $('#authStatus').textContent = err.message; }
});

for (const b of ['#signout', '#signout2']) $(b).addEventListener('click', async () => {
  await api('/api/auth/logout', {method: 'POST', body: {}}).catch(() => {});
  location.reload();
});

// ---------- save planner drafts ----------
$('#queueSave').addEventListener('click', async () => {
  const draft = window.t1Draft?.();
  const status = $('#status');
  if (!draft) { status.textContent = 'Preview a schedule or build the IMA posts first.'; return; }
  status.textContent = 'Saving to the queue…';
  try {
    const r = await api('/api/posts', {method: 'POST', body: draft});
    status.textContent = `${r.created} drafts saved to the queue${r.skipped ? `, ${r.skipped} already there` : ''}. Review and approve them below.`;
    await loadQueue();
  } catch (err) { status.textContent = err.message; }
});

// ---------- Winner Spotlight carousels (data/winner-spotlights.json, pictures in /media/winner-spotlights/) ----------
$('#spotlightsSave')?.addEventListener('click', async () => {
  const line = $('#qStatusLine');
  line.textContent = 'Adding Winner Spotlights…';
  try {
    const r = await fetch('/data/winner-spotlights.json', {cache: 'no-store'});
    if (!r.ok) throw new Error('Could not load the Winner Spotlight list.');
    const draft = await r.json();
    const saved = await api('/api/posts', {method: 'POST', body: draft});
    const msg = `Winner Spotlights: ${saved.created} added, ${saved.updated || 0} updated (back to draft)${saved.skipped ? `, ${saved.skipped} unchanged` : ''}. Review and approve them below.`;
    await loadQueue();
    line.textContent = msg;
  } catch (err) { line.textContent = err.message; }
});

// ---------- accounts ----------
let brands = [];
async function loadAccounts() {
  try {
    const r = await api('/api/accounts');
    loadAssistantKeys();
    brands = r.brands;
    const qb = $('#qBrand'), keep = qb.value;
    qb.replaceChildren(el('option', {value: '', textContent: 'All brands'}), ...brands.map(b => el('option', {value: b.id, textContent: b.name})));
    qb.value = keep;
    const st = r.settings;
    window.t1Accounts = r;
    const item = (ok, text) => el('li', {textContent: (ok ? '✅ ' : '⬜ ') + text});
    $('#setupList').replaceChildren(
      item(true, 'Database connected'),
      item(st.tokenKey, 'Token encryption key (TOKEN_KEY) set in Vercel'),
      item(st.metaApp, 'Meta app ID and secret set in Vercel'),
      item(r.accounts.length > 0, 'Facebook Pages / Instagram connected'),
      item(st.cronSecret, 'Publisher timer secret (CRON_SECRET) set'),
      item(st.livePosting, 'Live posting switched on (LIVE_POSTING=on)'));
    const body = $('#accBody');
    body.replaceChildren(...(r.accounts.length ? r.accounts.map(a => {
      const boxes = el('div', {className: 'brand-checks'});
      const save = async () => {
        const brandIds = [...boxes.querySelectorAll('input:checked')].map(i => i.value);
        try { await api('/api/accounts', {method: 'PATCH', body: {id: a.id, brandIds}}); $('#accStatus').textContent = 'Saved.'; a.brand_ids = brandIds; loadQueue(); }
        catch (err) { $('#accStatus').textContent = err.message; boxes.querySelectorAll('input').forEach(i => { i.checked = a.brand_ids.includes(i.value); }); }
      };
      for (const b of brands) {
        const box = el('input', {type: 'checkbox', value: b.id, checked: a.brand_ids.includes(b.id)});
        box.addEventListener('change', save);
        boxes.append(el('label', {className: 'check'}, box, ' ' + b.name));
      }
      return el('tr', {}, el('td', {textContent: a.platform === 'instagram' ? 'Instagram' : 'Facebook'}), el('td', {textContent: a.username ? `@${a.username} (${a.name})` : a.name}), el('td', {}, boxes));
    }) : [el('tr', {}, el('td', {colSpan: 3, textContent: 'No accounts connected yet.'}))]));
  } catch (err) { $('#accStatus').textContent = err.message; }
}

$('#runNow').addEventListener('click', async () => {
  $('#accStatus').textContent = 'Running…';
  try {
    const s = await api('/api/cron', {method: 'POST', body: {}});
    $('#accStatus').textContent = s.live ? `Published ${s.published}, processing ${s.processing}, retrying ${s.retrying}, failed ${s.failed}, needs check ${s.needs_check}.` : `Live posting is off. ${s.due} approved post(s) are due.`;
    loadQueue();
  } catch (err) { $('#accStatus').textContent = err.message; }
});

// ---------- queue ----------
let shown = [];
async function act(post, action, fields) {
  try { await api('/api/posts', {method: 'PATCH', body: {id: post.id, action, fields}}); $('#qStatusLine').textContent = ''; await loadQueue(); }
  catch (err) { $('#qStatusLine').textContent = `${post.source?.category || 'Post'} (${post.platform}): ${err.message}`; }
}

function editor(post, row) {
  const p = centralParts(post.scheduled_at);
  const caption = el('textarea', {value: post.caption});
  const carousel = post.media_type === 'carousel';
  const media = carousel
    ? el('textarea', {value: (post.media_urls || []).join('\n'), rows: 4})
    : el('input', {type: 'url', value: post.media_url, placeholder: 'https://… picture or video'});
  const date = el('input', {type: 'date', value: `${p.year}-${p.month}-${p.day}`});
  const time = el('input', {type: 'time', value: `${p.hour}:${p.minute}`});
  const fam = el('input', {type: 'checkbox', checked: post.contains_family});
  const people = el('textarea', {rows: 2, placeholder: 'Entre Luché | el_officialmusic | 1234567890',
    value: (post.people || []).map(x => [x.name, x.instagram, x.facebookPageId].join(' | ')).join('\n')});
  const peopleList = () => people.value.split('\n').map(l => l.split('|').map(v => v.trim())).filter(v => v[0] || v[1])
    .map(([name, instagram, facebookPageId]) => ({name, instagram, facebookPageId, collaborator: true}));
  const save = el('button', {type: 'button', textContent: 'Save (back to draft)'});
  const mediaFields = () => carousel ? {mediaUrls: media.value.split(/\s+/).filter(Boolean)} : {mediaUrl: media.value};
  save.addEventListener('click', () => act(post, 'edit', {caption: caption.value, ...mediaFields(), people: peopleList(), date: date.value, time: time.value, containsFamily: fam.checked}));
  const cancel = el('button', {type: 'button', textContent: 'Close'});
  cancel.addEventListener('click', () => loadQueue());
  const cell = el('td', {colSpan: 5, className: 'row-edit'}, el('label', {}, 'Caption', caption), el('label', {}, carousel ? 'Carousel picture links (one per line, in order)' : 'Picture or video link', media),
    el('label', {}, 'Artists to tag and invite as collaborators — one per line: Name | Instagram username | Facebook Page ID (optional)', people),
    el('div', {className: 'grid'}, el('label', {}, 'Date (Central)', date), el('label', {}, 'Time (Central)', time)),
    el('label', {}, fam, ' Shows family (never goes on Instagram)'), save, cancel);
  row.replaceChildren(cell);
}

function peopleLine(post) {
  const people = post.people || [];
  if (!people.length) return null;
  const text = post.platform === 'instagram'
    ? 'Collab invite + tag: ' + people.map(p => p.instagram ? '@' + p.instagram : `${p.name} (no Instagram username yet)`).join(', ')
    : 'Mentions: ' + people.map(p => p.facebookPageId ? `${p.name} (Page linked)` : `${p.name} (name only — add their Facebook Page ID to link it)`).join(', ');
  return el('div', {className: 'muted', textContent: text});
}

function songLine(post) {
  const song = post.source?.song;
  if (!song?.work) return null;
  const text = post.platform === 'instagram' && post.media_type !== 'video'
    ? `Song: “${song.work}” by ${song.name}. Instagram's API can't add music to pictures or carousels; to have it play, post this one from the Instagram app and pick their sound.`
    : `Song: “${song.work}” by ${song.name}.`;
  return el('div', {className: 'muted', textContent: text});
}

function row(post) {
  const tr = el('tr');
  const btn = (label, action, confirmText) => { const b = el('button', {type: 'button', textContent: label}); b.addEventListener('click', () => { if (!confirmText || confirm(confirmText)) act(post, action); }); return b; };
  const actions = [];
  if (['draft', 'approved', 'failed'].includes(post.status)) { const e = el('button', {type: 'button', textContent: 'Edit'}); e.addEventListener('click', () => editor(post, tr)); actions.push(e); }
  if (post.status === 'draft') actions.push(btn('Approve', 'approve'));
  if (post.status === 'approved') actions.push(btn('Back to draft', 'unapprove'));
  if (post.status === 'failed') actions.push(btn('Retry', 'retry'));
  if (post.status === 'needs_check') actions.push(btn('It posted', 'confirm_published', 'Confirm you can see this post on the account?'), btn('It did not post', 'confirm_not_published'));
  if (['draft', 'approved', 'failed'].includes(post.status)) actions.push(btn('Cancel', 'cancel', 'Cancel this post?'));
  const status = el('td', {}, el('span', {className: 'pill st-' + post.status, textContent: STATUS_LABEL[post.status] || post.status}));
  if (post.status === 'approved' && !post.account_ready) status.append(el('div', {className: 'muted', textContent: 'Waiting: no account connected for this brand'}));
  if (post.last_error) status.append(el('div', {className: 'bad', textContent: post.last_error}));
  const slides = post.media_type === 'carousel' ? (post.media_urls || []) : [];
  const media = slides.length ? el('div', {className: 'carousel-strip'}, el('span', {className: 'muted', textContent: `Carousel · ${slides.length} pictures`}),
      ...slides.map((u, i) => el('a', {href: u, target: '_blank', rel: 'noopener noreferrer', title: `Slide ${i + 1}`}, el('img', {src: u, alt: `Slide ${i + 1}`, loading: 'lazy'}))))
    : /^https:\/\//.test(post.media_url) ? el('a', {href: post.media_url, target: '_blank', rel: 'noopener noreferrer', textContent: post.media_type === 'video' ? 'Video' : 'Picture'}) : el('span', {className: 'bad', textContent: post.media_url ? 'Media link must start with https://' : 'No media yet'});
  tr.append(el('td', {textContent: central.format(new Date(post.scheduled_at))}),
    el('td', {textContent: `${post.brand}\n${post.platform === 'instagram' ? 'Instagram' : 'Facebook'}\n${post.source?.category || ''}`}),
    el('td', {}, el('div', {textContent: post.caption.length > 220 ? post.caption.slice(0, 220) + '…' : post.caption}), media, peopleLine(post), songLine(post)),
    status, el('td', {className: 'row-actions'}, ...actions));
  return tr;
}

async function loadQueue() {
  const q = new URLSearchParams();
  if ($('#qBrand').value) q.set('brand', $('#qBrand').value);
  if ($('#qStatus').value) q.set('status', $('#qStatus').value);
  try {
    shown = (await api('/api/posts?' + q)).posts;
    $('#qBody').replaceChildren(...(shown.length ? shown.map(row) : [el('tr', {}, el('td', {colSpan: 5, textContent: 'Nothing here yet.'}))]));
    const counts = shown.reduce((m, p) => (m[p.status] = (m[p.status] || 0) + 1, m), {});
    $('#qStatusLine').textContent = shown.length ? Object.entries(counts).map(([k, v]) => `${v} ${STATUS_LABEL[k].toLowerCase()}`).join(', ') : '';
    document.dispatchEvent(new CustomEvent('t1:changed'));
  } catch (err) { $('#qStatusLine').textContent = err.message; }
}
$('#qBrand').addEventListener('change', loadQueue);
document.addEventListener('t1:queue-stale', () => loadQueue());
$('#qStatus').addEventListener('change', loadQueue);
$('#qRefresh').addEventListener('click', () => { loadAccounts(); loadQueue(); });
$('#qApproveAll').addEventListener('click', async () => {
  const drafts = shown.filter(p => p.status === 'draft');
  if (!drafts.length) { $('#qStatusLine').textContent = 'No drafts shown.'; return; }
  if (!confirm(`Approve ${drafts.length} draft(s)? Posts with problems are skipped and listed.`)) return;
  let ok = 0; const problems = [];
  for (const p of drafts) {
    try { await api('/api/posts', {method: 'PATCH', body: {id: p.id, action: 'approve'}}); ok++; }
    catch (err) { problems.push(`${p.source?.category || 'Post'} (${p.platform}): ${err.message}`); }
  }
  await loadQueue();
  $('#qStatusLine').textContent = `${ok} approved.` + (problems.length ? ` ${problems.length} need work — ${problems.slice(0, 3).join(' | ')}${problems.length > 3 ? ' …' : ''}` : '');
});

// ---------- start ----------
api('/api/auth/session').then(s => s.signedIn ? showApp(s) : showAuth(s)).catch(() => showAuth({database: false}));


// Owner-only, one-time assistant connection keys. Never written to localStorage or logs.
const assistantPath='/api/accounts?assistantKeys=1';
function clearAssistantKey(){const field=$('#assistantKey');if(field)field.value='';const panel=$('#assistantReveal');if(panel)panel.hidden=true;}
$('#assistantHide')?.addEventListener('click',clearAssistantKey);
window.addEventListener('pagehide',clearAssistantKey);
$('#assistantCopy')?.addEventListener('click',async()=>{
  try {await navigator.clipboard.writeText($('#assistantKey').value);$('#assistantStatus').textContent='Copied. Paste in secure connector settings.';}
  catch {$('#assistantStatus').textContent='Copy failed. Generate a fresh key or try copying again.';}
});
function renderAssistantKeys(keys){
  const holder=$('#assistantRows');if(!holder)return;
  holder.replaceChildren(...keys.map(k=>{
    const issue=el('button',{type:'button',textContent:k.active?'Rotate key':'Generate key'});
    const revoke=el('button',{type:'button',textContent:'Revoke',disabled:!k.active});
    const change=async action=>{
      if((action==='revoke'||k.active)&&!confirm(action==='revoke'?'Disconnect '+k.name+'?':'Replace the old '+k.name+' key?'))return;
      clearAssistantKey();holder.querySelectorAll('button').forEach(b=>b.disabled=true);
      try{
        const r=await api(assistantPath,{method:'PATCH',body:{name:k.name,action}});
        renderAssistantKeys(r.keys);
        if(r.key){$('#assistantKey').value=r.key;$('#assistantReveal').hidden=false;$('#assistantStatus').textContent=k.name+' key generated. Copy it once.';}
        else $('#assistantStatus').textContent=k.name+' disconnected.';
      }catch(err){$('#assistantStatus').textContent=err.message;renderAssistantKeys(keys);}
    };
    issue.addEventListener('click',()=>change('issue'));revoke.addEventListener('click',()=>change('revoke'));
    return el('div',{},el('p',{textContent:k.name+' · '+(k.active?'Key issued':'Not connected')+(k.last_used_at?' · Last used '+central.format(new Date(k.last_used_at)):'')}),issue,' ',revoke);
  }));
}
async function loadAssistantKeys(){
  if(!$('#assistantRows'))return;
  try{renderAssistantKeys((await api(assistantPath)).keys);}catch(err){$('#assistantStatus').textContent=err.message;}
}
