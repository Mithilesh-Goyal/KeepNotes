// App shell: state, routing, sidebar, views, note cards, note actions, reminders and shortcuts.
(function () {
  const KN = window.KN;
  const h = KN.h;

  const VIEWS = {
    dashboard: { title: 'Dashboard', path: '/notes/dashboard', icon: 'home' },
    notes: { title: 'Notes', path: '/', icon: 'note' },
    reminders: { title: 'Reminders', path: '/notes/reminders', icon: 'bell' },
    archived: { title: 'Archived', path: '/notes/archived', icon: 'archive' },
    trash: { title: 'Trash', path: '/notes/bin', icon: 'trash' }
  };
  const SORTS = [['updated', 'Recently updated'], ['created', 'Newest first'], ['oldest', 'Oldest first'], ['alpha', 'A → Z']];
  const EMPTY = {
    notes: ['note', 'No notes yet', 'Capture a thought, a checklist or a voice note. It saves automatically.'],
    reminders: ['bell', 'No reminders', 'Open a note and tap the clock to be reminded at the right time.'],
    archived: ['archive', 'Nothing archived', 'Archive notes you want to keep but not see every day.'],
    trash: ['trash', 'Trash is empty', 'Deleted notes stay here so you can restore them.']
  };

  const root = document.getElementById('app');
  const state = KN.state = {
    view: root.dataset.view || 'notes',
    labelId: root.dataset.labelId ? parseInt(root.dataset.labelId, 10) : null,
    q: '', sort: 'updated',
    filters: { color: '', pinned: false, tag: '', from: '', to: '' },
    layout: KN.store.get('layout', 'grid'),
    notes: [], total: 0, hasMore: false, loading: true, loadingMore: false, error: null,
    labels: [], tags: [], stats: null, reqId: 0
  };
  KN.colors = JSON.parse(root.dataset.colors || '[]');

  // =====================================================================
  // Data
  // =====================================================================
  function hasFilters() {
    const f = state.filters;
    return !!(f.color || f.pinned || f.tag || f.from || f.to);
  }

  function listUrl(offset) {
    const p = new URLSearchParams();
    p.set('view', state.view === 'dashboard' ? 'notes' : state.view);
    if (state.q) p.set('q', state.q);
    if (state.labelId && state.view === 'notes') p.set('label_id', state.labelId);
    if (state.view === 'reminders') p.set('sort', 'reminder'); else p.set('sort', state.sort);
    const f = state.filters;
    if (f.color) p.set('color', f.color);
    if (f.pinned) p.set('pinned', '1');
    if (f.tag) p.set('tag', f.tag);
    if (f.from) p.set('from', new Date(f.from + 'T00:00:00').toISOString());
    if (f.to) p.set('to', new Date(f.to + 'T23:59:59').toISOString());
    if (offset) p.set('offset', offset);
    return '/notes.json?' + p.toString();
  }

  // quiet = refresh without showing the loading skeleton
  async function loadNotes(quiet, append) {
    if (state.view === 'dashboard') { state.loading = false; renderMain(); return; }
    const id = ++state.reqId;
    if (!quiet && !append) { state.loading = true; state.error = null; renderMain(); }
    if (append) { state.loadingMore = true; renderMain(); }
    try {
      const data = await KN.api('GET', listUrl(append ? state.notes.length : 0));
      if (id !== state.reqId) return;
      state.notes = append ? state.notes.concat(data.notes) : data.notes;
      state.total = data.total; state.hasMore = data.has_more; state.error = null;
    } catch (e) {
      if (id !== state.reqId) return;
      if (!quiet) state.error = e.message; else KN.error(e);
    } finally {
      if (id === state.reqId) { state.loading = false; state.loadingMore = false; renderMain(); }
    }
  }

  async function refreshStats() {
    try {
      const s = await KN.api('GET', '/notes/stats.json');
      state.stats = s; state.labels = s.labels; state.tags = s.tags;
      renderSidebar();
      if (state.view === 'dashboard') renderMain();
      checkDueReminders(s.upcoming);
      refreshBell();
    } catch (e) { /* counts are non-critical; the next poll retries */ }
  }
  const refreshStatsSoon = KN.debounce(refreshStats, 300);
  KN.refreshChrome = function () { renderSidebar(); refreshBell(); };

  function belongs(n) {
    if (state.view === 'archived') return n.archived && !n.trashed;
    if (state.view === 'trash') return n.trashed;
    if (state.view === 'reminders') return !!n.reminder && !n.trashed;
    if (n.trashed || n.archived) return false;
    if (state.labelId && !n.labels.some(function (l) { return l.id === state.labelId; })) return false;
    return true;
  }

  KN.noteChanged = function (note, meta) {
    const idx = state.notes.findIndex(function (n) { return n.id === note.id; });
    if (idx > -1) {
      if (belongs(note)) state.notes[idx] = note; else { state.notes.splice(idx, 1); state.total--; }
    } else if (meta && meta.created && belongs(note) && !state.q && !hasFilters()) {
      state.notes.unshift(note); state.total++;
    }
    renderMain();
    refreshStatsSoon();
  };
  KN.noteRemoved = function (id) {
    state.notes = state.notes.filter(function (n) { return n.id !== id; });
    state.total = Math.max(0, state.total - 1);
    renderMain(); refreshStatsSoon();
  };

  // =====================================================================
  // Note actions (shared by cards and the editor). Each returns true on success.
  // =====================================================================
  async function run(fn) {
    try { return await fn(); } catch (e) { KN.error(e); return false; }
  }
  const put = function (note, verb, method) { return KN.api(method || 'PUT', '/notes/' + note.id + '/' + verb + '.json'); };

  KN.actions = {
    pin: function (note) {
      return run(async function () { const r = await put(note, note.pinned ? 'unpinned' : 'pinned'); KN.noteChanged(r.note); loadNotes(true); return true; });
    },
    archive: function (note) {
      return run(async function () {
        const r = await put(note, 'archive'); KN.noteChanged(r.note);
        KN.toast('Note archived', { action: { label: 'Undo', run: function () { KN.actions.unarchive(note, true); } } });
        return true;
      });
    },
    unarchive: function (note, silent) {
      return run(async function () {
        const r = await put(note, 'notarchive'); KN.noteChanged(r.note); if (silent) loadNotes(true);
        if (!silent) KN.toast('Note unarchived'); return true;
      });
    },
    trash: function (note) {
      return run(async function () {
        const r = await put(note, 'soft_delete', 'PATCH'); KN.noteChanged(r.note);
        KN.toast('Note moved to trash', { action: { label: 'Undo', run: function () { KN.actions.restore(note, true); } } });
        return true;
      });
    },
    restore: function (note, silent) {
      return run(async function () {
        const r = await put(note, 'restore'); KN.noteChanged(r.note); if (silent) loadNotes(true);
        if (!silent) KN.toast('Note restored'); return true;
      });
    },
    duplicate: function (note) {
      return run(async function () {
        const r = await put(note, 'copy', 'POST'); loadNotes(true); refreshStatsSoon();
        KN.toast('Copy created', { action: { label: 'Open', run: function () { openNote(r.note); } } });
        return true;
      });
    },
    destroy: async function (note) {
      const ok = await KN.confirm({ title: 'Delete forever?', message: 'This note and its attachments will be permanently deleted. This cannot be undone.', confirmText: 'Delete forever', danger: true });
      if (!ok) return false;
      return run(async function () { await KN.api('DELETE', '/notes/' + note.id + '.json'); KN.noteRemoved(note.id); KN.toast('Note deleted permanently'); return true; });
    },
    color: function (note, color) {
      return run(async function () { const r = await KN.api('PATCH', '/notes/' + note.id + '.json', { note: { color: color } }); KN.noteChanged(r.note); return true; });
    },
    labels: function (note, ids) {
      return run(async function () { const r = await KN.api('PATCH', '/notes/' + note.id + '.json', { note: { label_ids: ids } }); KN.noteChanged(r.note); return true; });
    },
    toggleItem: function (note, itemId) {
      const items = note.checklist.map(function (i) { return i.id === itemId ? Object.assign({}, i, { done: !i.done }) : i; });
      return run(async function () { const r = await KN.api('PATCH', '/notes/' + note.id + '.json', { note: { checklist: items } }); KN.noteChanged(r.note); return true; });
    },
    reminderDone: function (note) {
      return run(async function () {
        const r = await KN.api('PATCH', '/notes/' + note.id + '.json', { note: { reminder_done: !note.reminder_done } }); KN.noteChanged(r.note); return true;
      });
    },
    emptyTrash: async function () {
      const ok = await KN.confirm({ title: 'Empty trash?', message: 'All ' + state.total + ' notes in the trash will be permanently deleted. This cannot be undone.', confirmText: 'Empty trash', danger: true });
      if (!ok) return;
      run(async function () { await KN.api('DELETE', '/notes/empty_trash.json'); state.notes = []; state.total = 0; renderMain(); refreshStatsSoon(); KN.toast('Trash emptied'); });
    }
  };

  function openNote(note, extra) {
    KN.openEditor(note, Object.assign({ onClose: function () { loadNotes(true); refreshStatsSoon(); } }, extra || {}));
  }
  function newNote(kind) {
    const extra = { kind: kind };
    if (state.view === 'notes' && state.labelId) extra.labelIds = [state.labelId];
    openNote(null, extra);
  }

  // =====================================================================
  // Routing
  // =====================================================================
  function pathFor() {
    if (state.view === 'notes' && state.labelId) return '/labels/' + state.labelId;
    return VIEWS[state.view].path;
  }
  function navigate(view, labelId, replace) {
    state.view = view; state.labelId = labelId || null;
    state.filters = { color: '', pinned: false, tag: '', from: '', to: '' };
    state.notes = []; state.total = 0; state.hasMore = false;
    history[replace ? 'replaceState' : 'pushState']({}, '', pathFor());
    closeSidebar();
    loadNotes(); renderSidebar();
    window.scrollTo(0, 0);
  }
  window.addEventListener('popstate', function () {
    const p = location.pathname;
    let m;
    state.filters = { color: '', pinned: false, tag: '', from: '', to: '' };
    if ((m = p.match(/^\/labels\/(\d+)/))) { state.view = 'notes'; state.labelId = parseInt(m[1], 10); }
    else {
      state.labelId = null;
      state.view = p.indexOf('archived') > -1 ? 'archived' : p.indexOf('/notes/bin') > -1 ? 'trash'
        : p.indexOf('reminders') > -1 ? 'reminders' : p.indexOf('dashboard') > -1 ? 'dashboard' : 'notes';
    }
    loadNotes(); renderSidebar();
  });

  // =====================================================================
  // Chrome: topbar and sidebar
  // =====================================================================
  const shell = h('div', { class: 'shell' + (state.layout === 'list' ? ' layout-list' : '') });
  const searchInput = h('input', { type: 'search', placeholder: 'Search notes', 'aria-label': 'Search notes', autocomplete: 'off', maxlength: 100 });
  const layoutBtn = h('button', { class: 'icon-btn', type: 'button', onclick: toggleLayout });
  const themeBtn = h('button', { class: 'icon-btn', type: 'button', onclick: toggleTheme });
  const bellBtn = h('button', { class: 'icon-btn', type: 'button', onclick: onBell });
  const sidebar = h('nav', { class: 'sidebar', 'aria-label': 'Main' });
  const overlay = h('div', { class: 'sidebar-overlay', onclick: closeSidebar });
  const main = h('main', { class: 'main', id: 'main' });

  searchInput.addEventListener('input', KN.debounce(function () {
    state.q = searchInput.value.trim();
    if (state.view === 'dashboard') return navigate('notes');
    loadNotes();
  }, 250));
  searchInput.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { searchInput.value = ''; state.q = ''; searchInput.blur(); loadNotes(); }
  });

  function buildChrome() {
    const topbar = h('header', { class: 'topbar' },
      h('button', { class: 'icon-btn menu-btn', type: 'button', 'aria-label': 'Open menu', onclick: function () { sidebar.classList.add('open'); overlay.classList.add('open'); } }, KN.icon('menu')),
      h('a', { class: 'brand', href: '/', onclick: function (e) { e.preventDefault(); navigate('notes'); } },
        h('span', { class: 'brand-mark' }, KN.icon('note')), h('span', { class: 'name' }, 'KeepNotes')),
      h('label', { class: 'search' }, KN.icon('search'), searchInput, h('kbd', null, '/')),
      h('div', { class: 'topbar-actions' }, layoutBtn, themeBtn, bellBtn,
        h('button', { class: 'icon-btn hide-sm', type: 'button', title: 'Keyboard shortcuts (?)', 'aria-label': 'Keyboard shortcuts', onclick: showShortcuts }, KN.icon('keyboard'))));
    shell.appendChild(topbar);
    shell.appendChild(h('div', { class: 'layout' }, sidebar, main));
    shell.appendChild(overlay);
    root.innerHTML = '';
    root.appendChild(shell);
    drawLayoutBtn(); drawThemeBtn(); refreshBell();
  }
  function closeSidebar() { sidebar.classList.remove('open'); overlay.classList.remove('open'); }

  function toggleLayout() {
    state.layout = state.layout === 'grid' ? 'list' : 'grid';
    KN.store.set('layout', state.layout);
    shell.classList.toggle('layout-list', state.layout === 'list');
    drawLayoutBtn();
  }
  function drawLayoutBtn() {
    layoutBtn.innerHTML = '';
    layoutBtn.appendChild(KN.icon(state.layout === 'grid' ? 'rows' : 'grid'));
    layoutBtn.title = layoutBtn.ariaLabel = state.layout === 'grid' ? 'List view' : 'Grid view';
    layoutBtn.setAttribute('aria-label', layoutBtn.title);
  }
  function toggleTheme() {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    KN.store.set('theme', next);
    try { localStorage.setItem('kn-theme', next); } catch (e) {}
    drawThemeBtn();
  }
  function drawThemeBtn() {
    const dark = document.documentElement.getAttribute('data-theme') === 'dark';
    themeBtn.innerHTML = '';
    themeBtn.appendChild(KN.icon(dark ? 'sun' : 'moon'));
    themeBtn.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
    themeBtn.setAttribute('aria-label', themeBtn.title);
  }
  function refreshBell() {
    const s = KN.notifyState();
    bellBtn.innerHTML = '';
    bellBtn.appendChild(KN.icon('bell'));
    bellBtn.classList.toggle('active', s === 'granted');
    bellBtn.title = s === 'granted' ? 'Reminder notifications are on' : s === 'denied' ? 'Notifications are blocked'
      : s === 'unsupported' ? 'Notifications are not supported' : 'Turn on reminder notifications';
    bellBtn.setAttribute('aria-label', bellBtn.title);
    if (state.view === 'reminders' || state.view === 'dashboard') renderBanner();
  }
  function onBell() {
    const s = KN.notifyState();
    if (s === 'default') KN.requestNotifications();
    else if (s === 'granted') KN.toast('Notifications are on. Reminders alert you while KeepNotes is open.');
    else if (s === 'denied') KN.toast('Notifications are blocked. Allow them for this site in your browser settings.', { type: 'error' });
    else KN.toast("This browser doesn't support notifications. Reminders still appear inside KeepNotes.");
  }

  function renderSidebar() {
    const s = state.stats || {};
    const counts = { notes: s.total, reminders: s.reminders, archived: s.archived, trash: s.trash };
    sidebar.innerHTML = '';
    Object.keys(VIEWS).forEach(function (key) {
      const active = state.view === key && !(key === 'notes' && state.labelId);
      sidebar.appendChild(h('a', { class: 'nav-item' + (active ? ' active' : ''), href: VIEWS[key].path, 'aria-current': active ? 'page' : null,
        onclick: function (e) { e.preventDefault(); navigate(key); } },
        KN.icon(VIEWS[key].icon), VIEWS[key].title,
        counts[key] ? h('span', { class: 'count' }, counts[key]) : null));
    });
    sidebar.appendChild(h('div', { class: 'nav-title' }, 'Labels'));
    state.labels.forEach(function (l) {
      const active = state.view === 'notes' && state.labelId === l.id;
      sidebar.appendChild(h('a', { class: 'nav-item' + (active ? ' active' : ''), href: '/labels/' + l.id, onclick: function (e) { e.preventDefault(); navigate('notes', l.id); } },
        KN.icon('tag'), h('span', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, l.name),
        l.count ? h('span', { class: 'count' }, l.count) : null));
    });
    sidebar.appendChild(h('button', { class: 'nav-item', type: 'button', onclick: manageLabels }, KN.icon('edit'), state.labels.length ? 'Edit labels' : 'Create a label'));
    document.title = (state.labelId ? (labelName(state.labelId) || 'Label') : VIEWS[state.view].title) + ' · KeepNotes';
  }
  function labelName(id) {
    const l = state.labels.filter(function (x) { return x.id === id; })[0];
    return l && l.name;
  }

  // =====================================================================
  // Main views
  // =====================================================================
  function renderMain() {
    const scrollY = window.scrollY;
    main.innerHTML = '';
    main.appendChild(h('div', { id: 'banner' }));
    if (state.view === 'dashboard') renderDashboard(); else renderNotesView();
    renderBanner();
    window.scrollTo(0, scrollY);
    renderSidebar();
  }

  function renderBanner() {
    const box = document.getElementById('banner');
    if (!box) return;
    box.innerHTML = '';
    if (state.error) {
      box.appendChild(h('div', { class: 'banner error', role: 'alert' }, state.error, h('span', { class: 'spacer' }),
        h('button', { class: 'btn sm', type: 'button', onclick: function () { loadNotes(); } }, 'Retry')));
    } else if ((state.view === 'reminders' || state.view === 'dashboard') && KN.notifyState() === 'default') {
      box.appendChild(h('div', { class: 'banner' }, KN.icon('bell'), 'Turn on notifications to be alerted when a reminder is due.', h('span', { class: 'spacer' }),
        h('button', { class: 'btn sm primary', type: 'button', onclick: function () { KN.requestNotifications(); } }, 'Enable')));
    } else if ((state.view === 'reminders' || state.view === 'dashboard') && KN.notifyState() === 'denied') {
      box.appendChild(h('div', { class: 'banner' }, KN.icon('bell'), 'Notifications are blocked in this browser. Reminders will still appear inside KeepNotes while it is open.'));
    }
  }

  function composer() {
    return h('div', { class: 'composer' },
      h('button', { class: 'fake', type: 'button', onclick: function () { newNote('text'); } }, 'Take a note…'),
      h('button', { class: 'icon-btn', type: 'button', title: 'New list (L)', 'aria-label': 'New list', onclick: function () { newNote('list'); } }, KN.icon('checklist')),
      h('button', { class: 'icon-btn', type: 'button', title: 'New note (N)', 'aria-label': 'New note', onclick: function () { newNote('text'); } }, KN.icon('plus')));
  }

  function renderNotesView() {
    const isLabel = state.view === 'notes' && state.labelId;
    const title = isLabel ? (labelName(state.labelId) || 'Label') : VIEWS[state.view].title;
    main.appendChild(h('div', { class: 'view-header' },
      h('h1', null, title),
      !state.loading && !state.error ? h('span', { class: 'sub' }, state.total + (state.total === 1 ? ' note' : ' notes') + (state.q ? ' matching "' + state.q + '"' : '')) : null,
      h('span', { class: 'spacer' }),
      state.view === 'trash' && state.total ? h('button', { class: 'btn danger sm', type: 'button', onclick: KN.actions.emptyTrash }, KN.icon('trash', 'sm'), 'Empty trash') : null));
    if (state.view === 'trash') main.appendChild(h('div', { class: 'banner' }, KN.icon('trash'), 'Deleted notes stay here. Restore them, or delete them forever.'));
    if (state.view === 'notes') main.appendChild(composer());
    if (state.view !== 'trash') main.appendChild(filterBar());

    if (state.loading) {
      main.appendChild(h('div', { class: 'skeletons', 'aria-busy': 'true', 'aria-label': 'Loading notes' }, [1, 2, 3, 4, 5, 6].map(function () { return h('div', { class: 'skeleton' }); })));
      return;
    }
    if (state.error) return;
    if (!state.notes.length) return main.appendChild(emptyState());

    if (state.view === 'reminders') {
      const now = Date.now();
      const groups = [
        ['Overdue', state.notes.filter(function (n) { return !n.reminder_done && new Date(n.reminder) <= now; })],
        ['Upcoming', state.notes.filter(function (n) { return !n.reminder_done && new Date(n.reminder) > now; })],
        ['Completed', state.notes.filter(function (n) { return n.reminder_done; })]
      ];
      groups.forEach(function (g) { if (g[1].length) { main.appendChild(h('div', { class: 'section-title' }, g[0])); main.appendChild(grid(g[1])); } });
    } else if (state.view === 'notes' && state.notes.some(function (n) { return n.pinned; }) && state.notes.some(function (n) { return !n.pinned; })) {
      main.appendChild(h('div', { class: 'section-title' }, 'Pinned'));
      main.appendChild(grid(state.notes.filter(function (n) { return n.pinned; })));
      main.appendChild(h('div', { class: 'section-title' }, 'Others'));
      main.appendChild(grid(state.notes.filter(function (n) { return !n.pinned; })));
    } else {
      if (state.view === 'notes' && state.notes[0].pinned) main.appendChild(h('div', { class: 'section-title' }, 'Pinned'));
      main.appendChild(grid(state.notes));
    }
    if (state.hasMore) {
      main.appendChild(h('div', { class: 'load-more' }, h('button', { class: 'btn', type: 'button', disabled: state.loadingMore, onclick: function () { loadNotes(true, true); } },
        state.loadingMore ? 'Loading…' : 'Load more notes')));
    }
  }

  function emptyState() {
    const searching = state.q || hasFilters();
    const e = searching ? ['search', 'No matching notes', 'Try a different search or clear the filters.'] : EMPTY[state.view] || EMPTY.notes;
    const isLabel = state.view === 'notes' && state.labelId;
    if (isLabel && !searching) { e[1] = 'No notes with this label'; e[2] = 'Add this label to a note from its editor or card.'; }
    return h('div', { class: 'empty' }, h('div', { class: 'art' }, KN.icon(e[0])), h('h2', null, e[1]), h('p', null, e[2]),
      searching ? h('button', { class: 'btn', type: 'button', onclick: function () { searchInput.value = ''; state.q = ''; state.filters = { color: '', pinned: false, tag: '', from: '', to: '' }; loadNotes(); } }, 'Clear search and filters')
        : state.view === 'notes' ? h('button', { class: 'btn primary', type: 'button', onclick: function () { newNote('text'); } }, KN.icon('plus', 'sm'), 'New note') : null);
  }

  function filterBar() {
    const f = state.filters;
    const bar = h('div', { class: 'filterbar', role: 'group', 'aria-label': 'Filter and sort' });
    const refetch = function () { loadNotes(); };
    if (state.view !== 'reminders') {
      bar.appendChild(h('label', null, 'Sort',
        h('select', { class: 'field', 'aria-label': 'Sort notes', onchange: function (e) { state.sort = e.target.value; refetch(); } },
          SORTS.map(function (s) { return h('option', { value: s[0], selected: state.sort === s[0] }, s[1]); }))));
    }
    const colorBtn = h('button', { class: 'toggle-chip' + (f.color ? ' on' : ''), type: 'button', onclick: function (e) {
      KN.colorPicker(e.currentTarget, f.color, function (c) { f.color = f.color === c ? '' : c; refetch(); });
    } }, h('span', { class: 'swatch', 'data-color': f.color || 'White' }), f.color ? f.color : 'Colour');
    bar.appendChild(colorBtn);
    if (state.view === 'notes') {
      bar.appendChild(h('button', { class: 'toggle-chip' + (f.pinned ? ' on' : ''), type: 'button', 'aria-pressed': f.pinned ? 'true' : 'false',
        onclick: function () { f.pinned = !f.pinned; refetch(); } }, KN.icon('pin', 'sm'), 'Pinned'));
    }
    if (state.tags.length) {
      bar.appendChild(h('select', { class: 'field', 'aria-label': 'Filter by tag', onchange: function (e) { f.tag = e.target.value; refetch(); } },
        h('option', { value: '' }, 'All tags'), state.tags.map(function (t) { return h('option', { value: t, selected: f.tag === t }, '#' + t); })));
    }
    bar.appendChild(h('label', { class: 'hide-sm' }, 'Updated',
      h('input', { class: 'field', type: 'date', 'aria-label': 'Updated from', value: f.from, max: f.to || null, onchange: function (e) { f.from = e.target.value; refetch(); } }), 'to',
      h('input', { class: 'field', type: 'date', 'aria-label': 'Updated to', value: f.to, min: f.from || null, onchange: function (e) { f.to = e.target.value; refetch(); } })));
    if (hasFilters()) {
      bar.appendChild(h('button', { class: 'btn sm ghost', type: 'button', onclick: function () { state.filters = { color: '', pinned: false, tag: '', from: '', to: '' }; refetch(); } }, KN.icon('x', 'sm'), 'Clear filters'));
    }
    return bar;
  }

  function grid(list) {
    return h('div', { class: 'notes' }, list.map(noteCard));
  }

  // =====================================================================
  // Note card
  // =====================================================================
  function noteCard(note) {
    const trashed = note.trashed;
    const cover = note.attachments.filter(function (a) { return a.kind === 'image'; })[0];
    const others = note.attachments.filter(function (a) { return a !== cover; });
    const body = h('div', { class: 'note-body' });
    let hasBody = false;
    if (note.kind === 'list' && note.checklist.length) {
      hasBody = true;
      const shown = note.checklist.slice(0, 8);
      body.appendChild(h('ul', { class: 'check-list' }, shown.map(function (item) {
        return h('li', { class: item.done ? 'done' : '' },
          h('input', { type: 'checkbox', checked: item.done, disabled: trashed, 'aria-label': item.text,
            onclick: function (e) { e.stopPropagation(); }, onchange: function (e) { e.preventDefault(); KN.actions.toggleItem(note, item.id); } }),
          h('span', null, item.text));
      })));
      if (note.checklist.length > shown.length) body.appendChild(h('div', { class: 'more-note' }, '+ ' + (note.checklist.length - shown.length) + ' more items'));
    } else if (note.content) {
      hasBody = true;
      body.innerHTML = note.content;
      Array.from(body.querySelectorAll('a')).forEach(function (a) { a.target = '_blank'; a.rel = 'noopener noreferrer'; });
    }
    const card = h('div', { class: 'note-card', role: 'button', tabindex: '0', 'data-color': note.color, 'data-id': note.id, 'aria-label': 'Open note ' + (note.title || '') },
      cover ? h('img', { class: 'cover', src: cover.url, alt: '', loading: 'lazy' }) : null,
      !trashed ? h('button', { class: 'icon-btn sm pin' + (note.pinned ? ' on' : ''), type: 'button', title: note.pinned ? 'Unpin' : 'Pin', 'aria-label': note.pinned ? 'Unpin note' : 'Pin note',
        onclick: function (e) { e.stopPropagation(); KN.actions.pin(note); } }, note.pinned ? KN.iconFilled('pin') : KN.icon('pin', 'sm')) : null,
      note.title ? h('h3', null, note.title) : null,
      hasBody ? body : (!note.title && !others.length ? h('div', { class: 'meta' }, 'Empty note') : null),
      chipsFor(note, others),
      h('div', { class: 'meta' }, (trashed ? 'Deleted ' + KN.relative(note.trashed_at || note.updated_at) : 'Edited ' + KN.relative(note.updated_at))),
      h('div', { class: 'card-actions' }, cardActions(note)));
    if (hasBody) requestAnimationFrame(function () { body.classList.toggle('fade', body.scrollHeight > body.clientHeight + 2); });
    const open = function () { openNote(note); };
    card.addEventListener('click', function (e) { if (!e.target.closest('button, input, a, audio')) open(); });
    card.addEventListener('keydown', function (e) { if (e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(); } });
    return card;
  }

  function chipsFor(note, others) {
    const chips = h('div', { class: 'chips' });
    if (note.reminder) {
      const overdue = !note.reminder_done && new Date(note.reminder) <= new Date();
      chips.appendChild(h('span', { class: 'chip reminder' + (note.reminder_done ? ' done' : overdue ? ' overdue' : '') }, KN.icon('clock', 'sm'), KN.formatReminder(note.reminder)));
    }
    note.labels.forEach(function (l) { chips.appendChild(h('span', { class: 'chip' }, l.name)); });
    note.tags.forEach(function (t) { chips.appendChild(h('span', { class: 'chip' }, '#' + t)); });
    if (others.length) {
      const audio = others.filter(function (a) { return a.kind === 'audio'; }).length;
      chips.appendChild(h('span', { class: 'chip' }, KN.icon(audio === others.length ? 'mic' : 'clip', 'sm'), others.length + (others.length === 1 ? (audio ? ' voice note' : ' file') : ' attachments')));
    }
    return chips.childNodes.length ? chips : null;
  }

  function cardActions(note) {
    const btn = function (icon, label, fn) {
      return h('button', { class: 'icon-btn sm', type: 'button', title: label, 'aria-label': label, onclick: function (e) { e.stopPropagation(); fn(e); } }, KN.icon(icon, 'sm'));
    };
    if (note.trashed) return [btn('restore', 'Restore', function () { KN.actions.restore(note); }), btn('x', 'Delete forever', function () { KN.actions.destroy(note); })];
    const list = [
      btn('drop', 'Change colour', function (e) { KN.colorPicker(e.currentTarget, note.color, function (c) { KN.actions.color(note, c); }); }),
      btn('tag', 'Labels', function (e) { KN.labelPicker(e.currentTarget, note.labels.map(function (l) { return l.id; }), function (ids) { KN.actions.labels(note, ids); }); }),
      note.archived ? btn('archive', 'Unarchive', function () { KN.actions.unarchive(note); }) : btn('archive', 'Archive', function () { KN.actions.archive(note); }),
      btn('copy', 'Make a copy', function () { KN.actions.duplicate(note); }),
      h('span', { class: 'spacer' }),
      btn('trash', 'Move to trash', function () { KN.actions.trash(note); })
    ];
    if (note.reminder) list.splice(2, 0, btn('check', note.reminder_done ? 'Mark reminder not done' : 'Mark reminder done', function () { KN.actions.reminderDone(note); }));
    return list;
  }

  // =====================================================================
  // Dashboard
  // =====================================================================
  function renderDashboard() {
    const s = state.stats;
    const hour = new Date().getHours();
    const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    main.appendChild(h('div', { class: 'view-header' }, h('h1', null, greeting), h('span', { class: 'sub' }, "Here's what's happening with your notes.")));
    main.appendChild(composer());
    if (!s) {
      main.appendChild(h('div', { class: 'skeletons' }, [1, 2, 3, 4].map(function () { return h('div', { class: 'skeleton', style: 'height:80px' }); })));
      return;
    }
    const card = function (icon, num, label, view, warn) {
      return h('button', { class: 'stat-card' + (warn ? ' warn' : ''), type: 'button', onclick: function () { navigate(view); } },
        h('span', { class: 'ico' }, KN.icon(icon)), h('span', null, h('div', { class: 'num' }, num), h('div', { class: 'lbl' }, label)));
    };
    main.appendChild(h('div', { class: 'stat-grid' },
      card('note', s.total, 'Total notes', 'notes'),
      h('button', { class: 'stat-card', type: 'button', onclick: function () { state.filters.pinned = true; navigate('notes'); state.filters.pinned = true; loadNotes(); } },
        h('span', { class: 'ico' }, KN.icon('pin')), h('span', null, h('div', { class: 'num' }, s.pinned), h('div', { class: 'lbl' }, 'Pinned notes'))),
      card('bell', s.reminders, s.overdue ? 'Reminders · ' + s.overdue + ' overdue' : 'Reminders', 'reminders', s.overdue > 0),
      card('archive', s.archived, 'Archived notes', 'archived'),
      card('trash', s.trash, 'In trash', 'trash')));

    const recent = h('div', { class: 'panel' }, h('h2', null, 'Recently updated'),
      s.recent.length ? grid(s.recent) : h('div', { class: 'empty', style: 'padding:24px' }, h('p', null, 'No notes yet. Use the box above to write your first one.')));
    const upcoming = h('div', { class: 'panel' }, h('h2', null, 'Upcoming reminders'),
      s.upcoming.length ? s.upcoming.slice(0, 8).map(reminderRow) : h('p', { class: 'sub', style: 'color:var(--muted);margin:0' }, 'Nothing scheduled. Add a reminder from any note.'));
    main.appendChild(h('div', { class: 'dash-grid' }, recent, upcoming));
  }

  function reminderRow(note) {
    const overdue = new Date(note.reminder) <= new Date();
    return h('div', { class: 'reminder-row' + (overdue ? ' overdue' : '') },
      h('input', { type: 'checkbox', 'aria-label': 'Mark reminder done', onchange: function () { KN.actions.reminderDone(note); } }),
      h('button', { class: 'txt', type: 'button', onclick: function () { openNote(note); } },
        h('div', { class: 't' }, note.title || KN.plainText(note.content).slice(0, 50) || 'Untitled note'),
        h('div', { class: 'w' }, (overdue ? 'Overdue · ' : '') + KN.formatReminder(note.reminder))));
  }

  // =====================================================================
  // Labels manager and shortcuts help
  // =====================================================================
  function manageLabels() {
    const list = h('div', { class: 'list' });
    const err = h('div', { class: 'form-error', role: 'alert' });
    const newInput = h('input', { class: 'field', placeholder: 'Create a new label', maxlength: 40, 'aria-label': 'New label name', style: 'flex:1' });
    const draw = function () {
      list.innerHTML = '';
      if (!state.labels.length) list.appendChild(h('p', null, 'No labels yet.'));
      state.labels.forEach(function (l) {
        const input = h('input', { class: 'field', value: l.name, maxlength: 40, 'aria-label': 'Label name' });
        const save = async function () {
          const name = input.value.trim();
          if (name === l.name) return;
          if (!name) { input.value = l.name; return; }
          try {
            const r = await KN.api('PUT', '/labels/' + l.id + '.json', { label: { label_name: name } });
            l.name = r.label.name; err.textContent = ''; refreshStats(); loadNotes(true);
          } catch (e) { err.textContent = e.message; input.value = l.name; }
        };
        input.addEventListener('blur', save);
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
        list.appendChild(h('div', { class: 'label-row' }, KN.icon('tag', 'sm'), input,
          h('button', { class: 'icon-btn sm', type: 'button', title: 'Delete label', 'aria-label': 'Delete label ' + l.name, onclick: async function () {
            const ok = await KN.confirm({ title: 'Delete label "' + l.name + '"?', message: 'The label is removed from ' + (l.count || 0) + ' note(s). The notes themselves are kept.', confirmText: 'Delete label', danger: true });
            if (!ok) return;
            try {
              await KN.api('DELETE', '/labels/' + l.id + '.json');
              state.labels = state.labels.filter(function (x) { return x.id !== l.id; });
              if (state.labelId === l.id) navigate('notes');
              draw(); refreshStats(); loadNotes(true);
            } catch (e) { err.textContent = e.message; }
          } }, KN.icon('trash', 'sm'))));
      });
    };
    const add = async function () {
      const name = newInput.value.trim();
      if (!name) return;
      try {
        const r = await KN.api('POST', '/labels.json', { label: { label_name: name } });
        state.labels.push(Object.assign({ count: 0 }, r.label));
        state.labels.sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; });
        newInput.value = ''; err.textContent = ''; draw(); renderSidebar();
      } catch (e) { err.textContent = e.message; }
    };
    newInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    const dlg = KN.dialog('label-manager', [h('h2', null, 'Edit labels'),
      h('div', { class: 'label-row' }, KN.icon('plus', 'sm'), newInput, h('button', { class: 'btn sm primary', type: 'button', onclick: add }, 'Add')),
      list, err, h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: function () { dlg.close(); } }, 'Done'))]);
    draw();
  }

  function showShortcuts() {
    const rows = [['N', 'New note'], ['L', 'New checklist'], ['/', 'Search'], ['G then D / N / R / A / T', 'Go to Dashboard / Notes / Reminders / Archived / Trash'],
      ['V', 'Toggle grid and list view'], ['Ctrl/⌘ + Enter', 'Save and close the editor'], ['Esc', 'Close the editor or a menu'],
      ['Ctrl/⌘ + B / I / U', 'Bold, italic, underline'], ['?', 'Show this help']];
    const list = h('div', { class: 'shortcut-list' });
    rows.forEach(function (r) { list.appendChild(h('kbd', null, r[0])); list.appendChild(h('span', null, r[1])); });
    const dlg = KN.dialog('shortcuts', [h('h2', null, 'Keyboard shortcuts'), list, h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: function () { dlg.close(); } }, 'Close'))]);
  }

  // =====================================================================
  // Keyboard shortcuts
  // =====================================================================
  let chord = null;
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const k = e.key.toLowerCase();
    if (chord) {
      chord = null;
      const map = { d: 'dashboard', n: 'notes', r: 'reminders', a: 'archived', t: 'trash' };
      if (map[k]) { e.preventDefault(); navigate(map[k]); }
      return;
    }
    if (k === 'g') { chord = true; setTimeout(function () { chord = null; }, 1200); }
    else if (k === 'n') { e.preventDefault(); newNote('text'); }
    else if (k === 'l') { e.preventDefault(); newNote('list'); }
    else if (k === '/') { e.preventDefault(); searchInput.focus(); searchInput.select(); }
    else if (k === 'v') { toggleLayout(); }
    else if (e.key === '?') { showShortcuts(); }
  });

  // =====================================================================
  // Reminder alerts
  // =====================================================================
  function notifiedSet() {
    try { return JSON.parse(KN.store.get('notified', '[]')); } catch (e) { return []; }
  }
  function checkDueReminders(upcoming) {
    const seen = notifiedSet();
    const due = (upcoming || []).filter(function (n) { return new Date(n.reminder) <= new Date() && seen.indexOf(n.id + '@' + n.reminder) === -1; });
    if (!due.length) return;
    due.forEach(function (n) {
      seen.push(n.id + '@' + n.reminder);
      const title = n.title || KN.plainText(n.content).slice(0, 60) || 'Reminder';
      if (KN.notifyState() === 'granted') {
        try {
          const popup = new Notification('Reminder: ' + title, { body: 'Due ' + KN.formatReminder(n.reminder), tag: 'kn-' + n.id });
          popup.onclick = function () { window.focus(); openNote(n); popup.close(); };
        } catch (e) { /* some browsers only allow notifications from a service worker */ }
      }
      KN.toast('Reminder: ' + title, { timeout: 12000, action: { label: 'Open', run: function () { openNote(n); } } });
    });
    KN.store.set('notified', JSON.stringify(seen.slice(-200)));
  }

  // =====================================================================
  // Boot
  // =====================================================================
  buildChrome();
  renderSidebar();
  loadNotes();
  refreshStats();
  setInterval(refreshStats, 30000);

  (async function handleDeepLinks() {
    const params = new URLSearchParams(location.search);
    if (root.dataset.compose) { history.replaceState({}, '', pathFor()); newNote('text'); }
    else if (root.dataset.openNote) {
      history.replaceState({}, '', pathFor());
      try { const r = await KN.api('GET', '/notes/' + root.dataset.openNote + '.json'); openNote(r.note); } catch (e) { KN.error(e); }
    }
    void params;
  })();
})();
