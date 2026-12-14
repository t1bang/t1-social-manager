// Dashboard, calendar, brand filter and view switching for the dashboard look.
// Everything shown comes from the post queue (/api/posts) and account settings; no sample numbers.
const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k !== null && k !== undefined && k !== false)); return e; };

const ZONE = 'America/Chicago';
const IMA_SHOW = '2027-03-07';          // docs/PROJECT_SPEC.md: IMA daily campaign through March 7, 2027
const IMA_VOTING_CLOSES = '2026-12-31'; // fan voting / submissions deadline
const IMA_NOMINEES = '2027-01-07';      // nominees announcement (planned)
export const BRANDS = {
  'iowa-music-awards': {name: 'Iowa Music Awards', short: 'IMA', color: 'var(--b-ima)'},
  't1-entertainment': {name: 'T1 Entertainment', short: 'T1', color: 'var(--b-t1)'},
  'tone-da-boss': {name: 'Tone Da Boss', short: 'TDB', color: 'var(--b-tdb)'},
  'dj-tone-da-boss': {name: 'DJ Tone Da Boss', short: 'DJ', color: 'var(--b-dj)'},
  'iowa-summer-jam': {name: 'Iowa Summer Jam', short: 'ISJ', color: 'var(--b-isj)'},
  'big-bang': {name: 'Big Bang Foundation', short: 'BBF', color: 'var(--b-bb)'}
};
// docs/PROJECT_SPEC.md "Weekly programming"
const WEEK = [
  ['Mon', 'New Music Monday', 'New or catalog song · WWE Raw reactions'],
  ['Tue', 'Talking Top Tier Tuesday', 'Podcast clip · guest · Q&A'],
  ['Wed', 'Whiskey Wednesday', 'Whiskey of the week · song stories'],
  ['Thu', 'Throwback Thursday', 'Past performance · classic song'],
  ['Fri', 'Waterfree Friday', 'Funny and relatable content'],
  ['Sat', 'Saturdays Night Main Event', 'Wrestling · sports · performance'],
  ['Sun', 'Story Time Sunday', 'Song meaning · Tone Chronicles']
];
const STATUS = {draft: 'Draft', approved: 'Approved', publishing: 'Publishing', processing: 'Processing', published: 'Published', failed: 'Failed', needs_check: 'Needs check', canceled: 'Canceled'};
const OPEN = ['draft', 'approved', 'publishing', 'processing'];

const ymd = d => new Intl.DateTimeFormat('en-CA', {timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(d));
const todayYmd = () => ymd(new Date());
const dayNum = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 86400000;
const daysUntil = s => dayNum(s) - dayNum(todayYmd());
const fmtTime = d => new Intl.DateTimeFormat('en-US', {timeZone: ZONE, hour: 'numeric', minute: '2-digit'}).format(new Date(d));
const fmtDay = d => new Intl.DateTimeFormat('en-US', {timeZone: ZONE, weekday: 'short', month: 'short', day: 'numeric'}).format(new Date(d));
const monthName = (y, m) => new Date(Date.UTC(y, m, 1)).toLocaleString('en-US', {month: 'long', year: 'numeric', timeZone: 'UTC'});
const svg = path => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.innerHTML = path; return s; };
const ICON = {
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  draft: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  send: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>',
  alert: '<path d="M12 3l10 18H2zM12 10v4M12 18h.01"/>',
  link: '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>'
};

let posts = [];
let ideas = [];
const openIdeas = () => ideas.filter(i => i.status === 'idea' && (!brand || i.brand_id === brand));
function ideaDays() {
  const m = new Map();
  for (const i of openIdeas()) if (i.effective_date) (m.get(i.effective_date) || m.set(i.effective_date, []).get(i.effective_date)).push(i);
  return m;
}
const ideaItem = i => { const li = el('li', {}, el('div', {className: 'thumb', textContent: '💡', style: 'background:#2a0c10'}), el('div', {className: 'meta'}, el('b', {textContent: i.title}), el('small', {textContent: (i.list_name || 'Unsorted') + (i.kind === 'task' ? ' · task' : '')})), el('div', {className: 'when'}, el('div', {textContent: i.effective_date ? fmtDay(i.effective_date + 'T18:00:00Z') : 'No date'}), i.effective_time ? el('div', {textContent: new Date('2000-01-01T' + i.effective_time + ':00').toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'})}) : null, el('span', {className: 'pill st-draft', textContent: 'Idea'}))); li.style.cursor = 'pointer'; li.addEventListener('click', () => { location.hash = '#ideas'; }); return li; };
let brand = '';
let calMonth = null; // [year, monthIndex]
let selDay = null;

const visible = () => posts.filter(p => !brand || p.brand_id === brand);

// ---------- views ----------
const VIEWS = ['dashboard', 'calendar', 'create', 'ideas', 'queue', 'accounts'];
function route() {
  let v = location.hash.slice(1) || 'dashboard';
  if (v === 'planner') v = 'create';
  if (!VIEWS.includes(v)) v = 'dashboard';
  document.querySelectorAll('.view').forEach(s => s.classList.toggle('on', s.dataset.view === v));
  document.querySelectorAll('.nav a').forEach(a => a.classList.toggle('active', a.dataset.view === v));
  window.scrollTo(0, 0);
}
addEventListener('hashchange', route);

// ---------- brand filter ----------
$('#brandBar').addEventListener('click', e => {
  const tile = e.target.closest('.brand-tile');
  if (!tile) return;
  brand = tile.dataset.brand;
  document.querySelectorAll('.brand-tile').forEach(t => t.setAttribute('aria-pressed', String(t === tile)));
  const qb = $('#qBrand');
  if (qb && [...qb.options].some(o => o.value === brand)) { qb.value = brand; qb.dispatchEvent(new Event('change')); }
  const planBrand = document.querySelector('#planner select[name=brand]');
  if (brand && planBrand) { const name = BRANDS[brand]?.name; if ([...planBrand.options].some(o => o.value === name)) planBrand.value = name; }
  render();
});

// ---------- data ----------
let loading = null;
async function load() {
  if (loading) return loading;
  const from = new Date(Date.now() - 45 * 86400000).toISOString();
  loading = fetch('/api/posts?' + new URLSearchParams({from, limit: '1000'}), {cache: 'no-store'})
    .then(r => r.ok ? r.json() : {posts: []}).then(r => { posts = r.posts || []; render(); })
    .catch(() => {}).finally(() => { loading = null; });
  return loading;
}
let timer;
document.addEventListener('t1:changed', () => { clearTimeout(timer); timer = setTimeout(load, 300); });
document.addEventListener('t1:signedin', () => { route(); load(); });
document.addEventListener('t1:ideas', e => { ideas = e.detail || []; render(); });

// ---------- pieces ----------
const brandDot = id => el('i', {className: 'bdot', style: `background:${BRANDS[id]?.color || '#888'}`});
function legend(target) {
  target.replaceChildren(...Object.entries(BRANDS).map(([id, b]) => el('span', {}, brandDot(id), b.name)));
}
function postItem(p, {showStatus = true} = {}) {
  const b = BRANDS[p.brand_id] || {short: '?', color: '#888'};
  const thumb = el('div', {className: 'thumb', textContent: b.short, style: `background:${b.color}`});
  const plat = el('span', {className: 'plat' + (p.platform === 'instagram' ? ' ig' : ''), textContent: p.platform === 'instagram' ? 'IG' : 'FB'});
  const title = p.source?.category || p.caption.split('\n')[0] || 'Post';
  const meta = el('div', {className: 'meta'}, el('b', {textContent: title}), el('small', {}, plat, (b.name || '') + ' · ' + (p.caption.split('\n').find(l => l.trim() && l.trim() !== title.toUpperCase() + ' 🏆') || '').slice(0, 80)));
  const when = el('div', {className: 'when'}, el('div', {textContent: fmtDay(p.scheduled_at)}), el('div', {textContent: fmtTime(p.scheduled_at)}),
    showStatus ? el('span', {className: 'pill st-' + p.status, textContent: STATUS[p.status] || p.status}) : null);
  const li = el('li', {}, thumb, meta, when);
  li.style.cursor = 'pointer';
  li.addEventListener('click', () => { location.hash = '#queue'; });
  return li;
}
const empty = text => el('li', {className: 'empty', textContent: text});

function renderStats(list) {
  const now = Date.now();
  const n = (f) => list.filter(f).length;
  const acc = window.t1Accounts;
  const connected = acc ? acc.accounts.filter(a => !brand || (a.brand_ids || []).includes(brand)).length : 0;
  const cards = [
    {icon: 'cal', value: n(p => p.status === 'approved' && new Date(p.scheduled_at) >= now), label: 'Approved & scheduled', href: '#queue'},
    {icon: 'draft', value: n(p => p.status === 'draft'), label: 'Drafts to review', href: '#queue'},
    {icon: 'send', value: n(p => p.status === 'published' && now - new Date(p.published_at || p.scheduled_at) < 7 * 86400000), label: 'Published (7 days)', href: '#queue'},
    {icon: 'alert', value: n(p => p.status === 'failed' || p.status === 'needs_check'), label: 'Need attention', href: '#queue', alert: true},
    {icon: 'link', value: connected, label: connected === 1 ? 'Account connected' : 'Accounts connected', href: '#accounts'}
  ];
  $('#stats').replaceChildren(...cards.map(c => el('a', {className: 'stat' + (c.alert && c.value ? ' alert' : ''), href: c.href},
    el('div', {className: 'ico'}, svg(ICON[c.icon])), el('div', {}, el('b', {textContent: String(c.value)}), el('span', {textContent: c.label})))));
}

function renderCountdown() {
  const d = daysUntil(IMA_SHOW), v = daysUntil(IMA_VOTING_CLOSES), nom = daysUntil(IMA_NOMINEES);
  const ima = posts.filter(p => p.brand_id === 'iowa-music-awards');
  const scheduled = ima.filter(p => p.status === 'approved' && new Date(p.scheduled_at) >= Date.now()).length;
  const drafts = ima.filter(p => p.status === 'draft').length;
  const chips = [];
  if (v >= 0) chips.push(el('span', {className: 'chip', textContent: v === 0 ? 'Fan voting & submissions close today' : `Fan voting & submissions close Dec 31 · ${v} day${v === 1 ? '' : 's'}`}));
  if (nom >= 0) chips.push(el('span', {className: 'chip', textContent: `Nominees planned Jan 7 · ${nom} days`}));
  chips.push(el('span', {className: 'chip' + (scheduled ? ' live' : ''), textContent: `${scheduled} IMA post${scheduled === 1 ? '' : 's'} scheduled · ${drafts} draft${drafts === 1 ? '' : 's'}`}));
  $('#countdown').replaceChildren(
    el('div', {}, el('div', {className: 'eyebrow', textContent: 'Iowa Music Awards · priority campaign'}),
      el('h2', {textContent: d > 0 ? 'Countdown to the Iowa Music Awards · March 7' : d === 0 ? 'It\'s Iowa Music Awards day' : 'Iowa Music Awards · March 7, 2027'}),
      el('div', {className: 'sub'}, ...chips),
      el('div', {className: 'sub'}, el('a', {className: 'btn gold', href: '#create', textContent: 'Build IMA posts'}), el('a', {className: 'btn ghost', href: '#calendar', textContent: 'View schedule'}))),
    d >= 0 ? el('div', {className: 'big'}, el('b', {textContent: String(d)}), el('span', {textContent: d === 1 ? 'day to go' : 'days to go'})) : null);
}

function monthCells(y, m) {
  const first = new Date(Date.UTC(y, m, 1));
  const start = new Date(first); start.setUTCDate(1 - first.getUTCDay());
  return Array.from({length: 42}, (_, i) => { const d = new Date(start); d.setUTCDate(start.getUTCDate() + i); return {key: d.toISOString().slice(0, 10), day: d.getUTCDate(), other: d.getUTCMonth() !== m}; });
}
function byDay(list) {
  const map = new Map();
  for (const p of list) { if (p.status === 'canceled') continue; const k = ymd(p.scheduled_at); (map.get(k) || map.set(k, []).get(k)).push(p); }
  return map;
}

function renderMiniCal(list) {
  const t = todayYmd(), y = +t.slice(0, 4), m = +t.slice(5, 7) - 1;
  const days = byDay(list);
  const table = el('table', {className: 'minical'});
  table.append(el('caption', {className: 'muted', textContent: monthName(y, m), style: 'text-align:left;padding-bottom:6px'}));
  table.append(el('thead', {}, el('tr', {}, ...['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => el('th', {textContent: d})))));
  const cells = monthCells(y, m); const body = el('tbody');
  for (let w = 0; w < 6; w++) {
    const tr = el('tr');
    for (const c of cells.slice(w * 7, w * 7 + 7)) {
      const ps = days.get(c.key) || [];
      const brands = [...new Set(ps.map(p => p.brand_id))].slice(0, 4);
      const b = el('button', {type: 'button', title: ps.length ? `${ps.length} post(s)` : ''}, String(c.day), el('div', {className: 'dots'}, ...brands.map(id => el('i', {style: `background:${BRANDS[id]?.color}`}))));
      b.addEventListener('click', () => { selDay = c.key; calMonth = [+c.key.slice(0, 4), +c.key.slice(5, 7) - 1]; location.hash = '#calendar'; renderCalendar(); });
      tr.append(el('td', {className: [c.other ? 'other' : '', c.key === t ? 'today' : '', c.key === IMA_SHOW ? 'ima' : ''].join(' ')}, b));
    }
    body.append(tr);
  }
  table.append(body);
  $('#miniCal').replaceChildren(table);
}

function renderWeek() {
  const t = todayYmd();
  const now = new Date(t + 'T12:00:00Z');
  const mondayOffset = (now.getUTCDay() + 6) % 7;
  $('#weekPlan').replaceChildren(...WEEK.map(([d, title, sub], i) => {
    const date = new Date(now); date.setUTCDate(now.getUTCDate() - mondayOffset + i);
    const key = date.toISOString().slice(0, 10);
    const count = visible().filter(p => p.status !== 'canceled' && ymd(p.scheduled_at) === key).length;
    return el('li', {className: key === t ? 'today' : ''}, el('div', {className: 'day', textContent: d}),
      el('div', {}, el('b', {textContent: title}), el('small', {textContent: sub + (count ? ` · ${count} post${count === 1 ? '' : 's'}` : '')})));
  }));
}

function renderLists(list) {
  const now = Date.now();
  const upcoming = list.filter(p => OPEN.includes(p.status) && new Date(p.scheduled_at) >= now - 3600000).sort((a, b) => new Date(a.scheduled_at) - new Date(b.scheduled_at));
  $('#nextPosts').replaceChildren(...(upcoming.length ? upcoming.slice(0, 5).map(p => postItem(p)) : [empty('Nothing scheduled yet. Create posts and save them to the queue.')]));
  const soon = now + 48 * 3600000;
  const attn = list.filter(p => p.status === 'failed' || p.status === 'needs_check' || (p.status === 'draft' && new Date(p.scheduled_at) < soon && new Date(p.scheduled_at) > now))
    .sort((a, b) => new Date(a.scheduled_at) - new Date(b.scheduled_at));
  $('#attention').replaceChildren(...(attn.length ? attn.slice(0, 6).map(p => postItem(p)) : [empty('All clear.')]));
}

function renderSetup() {
  const acc = window.t1Accounts;
  if (!acc) return;
  const st = acc.settings;
  const item = (ok, text) => el('li', {textContent: (ok ? '✅ ' : '⬜ ') + text});
  $('#setupMini').replaceChildren(item(true, 'Database'), item(st.tokenKey, 'Token encryption'), item(st.metaApp, 'Meta app'),
    item(acc.accounts.length > 0, 'Pages / Instagram connected'), item(st.cronSecret, 'Publisher timer'), item(st.livePosting, 'Live posting on'));
}

function renderCalendar() {
  if (!calMonth) { const t = todayYmd(); calMonth = [+t.slice(0, 4), +t.slice(5, 7) - 1]; }
  const [y, m] = calMonth, t = todayYmd();
  if (!selDay) selDay = t;
  $('#calTitle').textContent = monthName(y, m);
  const days = byDay(visible());
  const idays = ideaDays();
  const cells = monthCells(y, m);
  const grid = $('#bigCal');
  grid.replaceChildren(...['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => el('div', {className: 'dow', textContent: d})), ...cells.map(c => {
    const ps = (days.get(c.key) || []).sort((a, b) => new Date(a.scheduled_at) - new Date(b.scheduled_at));
    const ids = idays.get(c.key) || [];
    const cell = el('div', {className: ['cell', c.other ? 'other' : '', c.key === t ? 'today' : '', c.key === selDay ? 'sel' : ''].join(' '), tabIndex: 0, role: 'button', ariaLabel: `${c.key}, ${ps.length} posts`},
      el('div', {className: 'num', textContent: c.key === IMA_SHOW ? `${c.day} · IMA 🏆` : String(c.day)}),
      ...ps.slice(0, 3).map(p => el('span', {className: 'ev', style: `border-left-color:${BRANDS[p.brand_id]?.color}`, textContent: `${fmtTime(p.scheduled_at)} ${p.platform === 'instagram' ? 'IG' : 'FB'} ${p.source?.category || ''}`})),
      ...ids.slice(0, 2).map(i => el('span', {className: 'ev idea-ev', style: `border-left-color:${BRANDS[i.brand_id]?.color || '#888'}`, textContent: `💡 ${i.title}`})),
      ps.length > 3 || ids.length > 2 ? el('div', {className: 'more', textContent: `+${Math.max(0, ps.length - 3) + Math.max(0, ids.length - 2)} more`}) : null);
    const pick = () => { selDay = c.key; renderCalendar(); };
    cell.addEventListener('click', pick);
    cell.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    return cell;
  }));
  const ps = (days.get(selDay) || []).sort((a, b) => new Date(a.scheduled_at) - new Date(b.scheduled_at));
  $('#dayTitle').textContent = fmtDay(selDay + 'T18:00:00Z');
  const di = idays.get(selDay) || [];
  $('#dayPosts').replaceChildren(...(ps.length || di.length ? [...ps.map(p => postItem(p)), ...di.map(ideaItem)] : [empty('No posts or ideas this day.')]));
}
$('#calPrev').addEventListener('click', () => { let [y, m] = calMonth; m--; if (m < 0) { m = 11; y--; } calMonth = [y, m]; renderCalendar(); });
$('#calNext').addEventListener('click', () => { let [y, m] = calMonth; m++; if (m > 11) { m = 0; y++; } calMonth = [y, m]; renderCalendar(); });
$('#calToday').addEventListener('click', () => { calMonth = null; selDay = todayYmd(); renderCalendar(); });

function renderIdeas() {
  const open = openIdeas();
  const t = todayYmd();
  const dated = open.filter(i => i.effective_date && i.effective_date >= t).sort((a, b) => (a.effective_date + (a.effective_time || '')).localeCompare(b.effective_date + (b.effective_time || '')));
  const undated = open.filter(i => !i.effective_date).length;
  $('#ideasSoon').replaceChildren(...(dated.length ? dated.slice(0, 5).map(ideaItem) : [empty('No dated ideas coming up.')]));
  $('#ideasUndated').textContent = undated ? `${undated} idea${undated === 1 ? '' : 's'} still need a date.` : '';
}

function render() {
  const list = visible();
  $('#dashSub').textContent = brand ? `Showing ${BRANDS[brand]?.name}.` : 'Plan, approve and publish across all your brands.';
  renderStats(list); renderCountdown(); renderMiniCal(list); renderWeek(); renderLists(list); renderSetup(); renderIdeas(); renderCalendar();
}

legend($('#legend')); legend($('#legend2'));
route();
