// Ideas board: quick-add ideas, sort them into lists, give them a brand, platforms and a date,
// then send them to the post queue. All server text goes in with textContent.
const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k !== null && k !== undefined && k !== false)); return e; };
const PLATFORMS = [['facebook', 'FB'], ['instagram', 'IG'], ['tiktok', 'TikTok'], ['youtube', 'YouTube'], ['x', 'X'], ['threads', 'Threads']];
const QUEUEABLE = ['facebook', 'instagram'];
const BRAND_NAMES = {'iowa-music-awards': 'Iowa Music Awards', 't1-entertainment': 'T1 Entertainment', 'tone-da-boss': 'Tone Da Boss', 'dj-tone-da-boss': 'DJ Tone Da Boss', 'iowa-summer-jam': 'Iowa Summer Jam', 'big-bang': 'Big Bang Foundation'};
const STATUS = {idea: 'Idea', queued: 'In queue', done: 'Done', dropped: 'Dropped'};
const fmtDate = (d, t) => d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC'}) + (t ? ' · ' + new Date(`2000-01-01T${t}:00`).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'}) : '') : '';

let ideas = [], lists = [], showClosed = false, editing = null;

async function api(method, body) {
  const r = await fetch('/api/ideas', {method, cache: 'no-store', headers: body ? {'Content-Type': 'application/json'} : {}, body: body ? JSON.stringify(body) : undefined});
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error || `Request failed (${r.status})`);
  return out;
}
const say = t => { $('#ideaStatus').textContent = t; };

export async function loadIdeas() {
  try {
    ({ideas, lists} = await api('GET'));
    render();
    window.t1Ideas = ideas;
    document.dispatchEvent(new CustomEvent('t1:ideas', {detail: ideas}));
  } catch (e) { say(e.message); }
}

function listOptions() {
  $('#ideaLists').replaceChildren(...lists.map(l => el('option', {value: l})));
}

function card(i) {
  const queueable = i.kind === 'post' && i.platforms.some(p => QUEUEABLE.includes(p));
  const manual = i.platforms.filter(p => !QUEUEABLE.includes(p)).map(p => PLATFORMS.find(x => x[0] === p)[1]);
  const when = i.effective_date ? fmtDate(i.effective_date, i.effective_time) : '';
  const chips = el('div', {className: 'idea-chips'},
    el('span', {className: 'pill st-' + (i.status === 'queued' ? 'approved' : i.status === 'dropped' ? 'canceled' : i.status === 'done' ? 'published' : 'draft'), textContent: i.kind === 'task' ? (i.status === 'done' ? 'Done' : 'Task') : STATUS[i.status]}),
    i.brand_id ? el('span', {className: 'chip', textContent: BRAND_NAMES[i.brand_id] || i.brand_id}) : el('span', {className: 'chip warn', textContent: 'No brand'}),
    ...i.platforms.map(p => el('span', {className: 'chip plat-chip' + (QUEUEABLE.includes(p) ? '' : ' manual'), title: QUEUEABLE.includes(p) ? 'App posts this' : 'Post by hand for now', textContent: PLATFORMS.find(x => x[0] === p)[1]})),
    when ? el('span', {className: 'chip date', textContent: '📅 ' + when + (i.same_day_as && !i.due_date ? ' (same day as ' + i.same_day_title + ')' : '')})
      : i.same_day_as ? el('span', {className: 'chip warn', textContent: 'Same day as "' + i.same_day_title + '" — no date yet'})
      : i.kind === 'post' ? el('span', {className: 'chip warn', textContent: 'No date yet'}) : null,
    i.tags ? el('span', {className: 'chip', textContent: '🏷 ' + i.tags}) : null);
  const btn = (label, fn, cls = 'ghost') => { const b = el('button', {type: 'button', className: cls, textContent: label}); b.addEventListener('click', fn); return b; };
  const actions = el('div', {className: 'row-actions'},
    btn('Edit', () => { editing = i.id; render(); }),
    i.kind === 'post' && i.status === 'idea' ? btn('Send to queue', () => toQueue(i), '') : null,
    i.status === 'idea' ? btn(i.kind === 'task' ? 'Mark done' : 'Mark posted', () => patch(i, {status: 'done'})) : null,
    i.status !== 'dropped' && i.status !== 'done' ? btn('Drop', () => patch(i, {status: 'dropped'})) : btn('Restore', () => patch(i, {status: 'idea'})));
  const box = el('article', {className: 'idea' + (i.status === 'dropped' || i.status === 'done' ? ' closed' : '')},
    el('h3', {textContent: i.title}), chips,
    i.notes ? el('p', {className: 'idea-notes', textContent: i.notes}) : null,
    manual.length && i.kind === 'post' && i.status === 'idea' && queueable ? el('p', {className: 'muted', textContent: `Send to queue makes Facebook/Instagram drafts. Post to ${manual.join(', ')} by hand for now.`}) : null,
    manual.length && !queueable && i.kind === 'post' ? el('p', {className: 'muted', textContent: `The app can't post to ${manual.join(', ')} yet — post by hand, then mark it posted.`}) : null,
    actions);
  return box;
}

function editor(i) {
  const f = el('form', {className: 'idea idea-edit'});
  const input = (name, props = {}) => el('input', {name, ...props});
  const brand = el('select', {name: 'brandId'}, el('option', {value: '', textContent: 'No brand yet'}), ...Object.entries(BRAND_NAMES).map(([v, t]) => el('option', {value: v, textContent: t})));
  brand.value = i.brand_id || '';
  const kind = el('select', {name: 'kind'}, el('option', {value: 'post', textContent: 'Post'}), el('option', {value: 'task', textContent: 'Task (not a post)'}));
  kind.value = i.kind;
  const same = el('select', {name: 'sameDayAs'}, el('option', {value: '', textContent: 'Its own date'}),
    ...ideas.filter(x => x.id !== i.id && !x.same_day_as).map(x => el('option', {value: x.id, textContent: 'Same day as: ' + x.title})));
  same.value = i.same_day_as || '';
  const plats = el('div', {className: 'brand-checks'}, ...PLATFORMS.map(([v, t]) => el('label', {className: 'check'}, el('input', {type: 'checkbox', name: 'platforms', value: v, checked: i.platforms.includes(v)}), ' ' + t)));
  f.append(
    el('label', {}, 'Idea', input('title', {value: i.title, required: true, maxLength: 200})),
    el('div', {className: 'grid'},
      el('label', {}, 'List', (() => { const l = input('listName', {value: i.list_name, placeholder: 'Unsorted'}); l.setAttribute('list', 'ideaLists'); return l; })()),
      el('label', {}, 'Brand', brand), el('label', {}, 'Type', kind)),
    el('div', {}, el('b', {textContent: 'Platforms'}), plats),
    el('div', {className: 'grid'},
      el('label', {}, 'Date', input('dueDate', {type: 'date', value: i.due_date || ''})),
      el('label', {}, 'Time (Central)', input('dueTime', {type: 'time', value: i.due_time || ''})),
      el('label', {}, 'Or', same)),
    el('label', {}, 'Caption', el('textarea', {name: 'caption', value: i.caption, placeholder: 'Leave blank to write it later in the queue'})),
    el('label', {}, 'Tag (handles)', input('tags', {value: i.tags, placeholder: '@stevie… @azonte…'})),
    el('label', {}, 'Picture / video links (one per line, https://)', el('textarea', {name: 'mediaUrls', value: (i.media_urls || []).join('\n'), className: 'short'})),
    el('label', {}, 'Notes', el('textarea', {name: 'notes', value: i.notes, className: 'short'})));
  const save = el('button', {textContent: 'Save'});
  const cancel = el('button', {type: 'button', className: 'ghost', textContent: 'Cancel'});
  const del = el('button', {type: 'button', className: 'ghost', textContent: 'Delete idea'});
  cancel.addEventListener('click', () => { editing = null; render(); });
  del.addEventListener('click', async () => {
    if (!confirm(`Delete "${i.title}"? This can't be undone.`)) return;
    try { await api('DELETE', {id: i.id}); editing = null; say('Deleted.'); await loadIdeas(); } catch (e) { say(e.message); }
  });
  f.append(el('div', {}, save, cancel, del));
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const d = new FormData(f);
    const fields = {title: d.get('title'), listName: d.get('listName'), brandId: d.get('brandId'), kind: d.get('kind'), platforms: d.getAll('platforms'),
      dueDate: d.get('dueDate'), dueTime: d.get('dueTime'), sameDayAs: d.get('sameDayAs'), caption: d.get('caption'), tags: d.get('tags'), mediaUrls: d.get('mediaUrls'), notes: d.get('notes')};
    if (fields.sameDayAs) { fields.dueDate = ''; fields.dueTime = fields.dueTime || ''; }
    try { await api('PATCH', {id: i.id, fields}); editing = null; say('Saved.'); await loadIdeas(); } catch (err) { say(err.message); }
  });
  return f;
}

async function patch(i, fields) {
  try { await api('PATCH', {id: i.id, fields}); say(''); await loadIdeas(); } catch (e) { say(e.message); }
}

async function toQueue(i) {
  try {
    const r = await api('POST', {action: 'to_queue', id: i.id});
    say(`"${i.title}": ${r.created} draft${r.created === 1 ? '' : 's'} added to the queue for approval.${r.manual.length ? ` Post to ${r.manual.join(', ')} by hand for now.` : ''}`);
    await loadIdeas();
    document.dispatchEvent(new CustomEvent('t1:queue-stale'));
  } catch (e) { say(e.message); }
}

function render() {
  listOptions();
  const shown = ideas.filter(i => showClosed || (i.status !== 'dropped' && i.status !== 'done'));
  const groups = new Map();
  for (const i of shown) { const k = i.list_name || ''; (groups.get(k) || groups.set(k, []).get(k)).push(i); }
  const order = [...groups.keys()].sort((a, b) => (a === '') - (b === '') || a.localeCompare(b));
  $('#ideaBoard').replaceChildren(...(order.length ? order.map(k => el('section', {className: 'panel idea-list'},
    el('div', {className: 'panel-head'}, el('h2', {textContent: k || 'Unsorted'}), el('span', {className: 'muted', textContent: `${groups.get(k).length} idea${groups.get(k).length === 1 ? '' : 's'}`})),
    ...groups.get(k).map(i => i.id === editing ? editor(i) : card(i)))) : [el('p', {className: 'empty', textContent: 'No ideas yet. Add one above.'})]));
}

$('#ideaAdd').addEventListener('submit', async e => {
  e.preventDefault();
  const d = new FormData(e.target);
  try {
    const r = await api('POST', {title: d.get('title'), listName: d.get('listName'), brandId: d.get('brandId') || null});
    e.target.elements.title.value = '';
    say(`Added "${r.idea.title}".`);
    await loadIdeas();
  } catch (err) { say(err.message); }
});
$('#ideaClosed').addEventListener('change', e => { showClosed = e.target.checked; render(); });
document.addEventListener('t1:signedin', loadIdeas);
