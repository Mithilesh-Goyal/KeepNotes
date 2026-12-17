// Core helpers: DOM builder, icons, API client, storage, toasts, dialogs, popovers.
(function () {
  const KN = window.KN = window.KN || {};

  // ---------- DOM ----------
  // h('div', {class: 'x', onclick: fn, dataset: {id: 1}}, child, [children], 'text')
  KN.h = function (tag, props) {
    const el = document.createElement(tag);
    Object.keys(props || {}).forEach(function (key) {
      const val = props[key];
      if (val === null || val === undefined || val === false) return;
      if (key === 'class') el.className = val;
      else if (key === 'dataset') Object.keys(val).forEach(function (k) { el.dataset[k] = val[k]; });
      else if (key === 'html') el.innerHTML = val;
      else if (key.indexOf('on') === 0) el.addEventListener(key.slice(2), val);
      else if (val === true) el.setAttribute(key, '');
      else el.setAttribute(key, val);
    });
    const add = function (child) {
      if (child === null || child === undefined || child === false) return;
      if (Array.isArray(child)) child.forEach(add);
      else el.appendChild(child.nodeType ? child : document.createTextNode(String(child)));
    };
    for (let i = 2; i < arguments.length; i++) add(arguments[i]);
    return el;
  };
  const h = KN.h;

  const ICONS = {
    menu: '<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>',
    search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    rows: '<rect x="3" y="4" width="18" height="6" rx="1"/><rect x="3" y="14" width="18" height="6" rx="1"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    pin: '<line x1="12" y1="17" x2="12" y2="22"/><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24z"/>',
    archive: '<polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5" rx="1"/><line x1="10" y1="12" x2="14" y2="12"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
    restore: '<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>',
    drop: '<path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/>',
    tag: '<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    clip: '<path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
    mic: '<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    checklist: '<polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
    note: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
    home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    keyboard: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10"/>',
    bold: '<path d="M6 4h8a4 4 0 0 1 0 8H6z"/><path d="M6 12h9a4 4 0 0 1 0 8H6z"/>',
    italic: '<line x1="19" y1="4" x2="10" y2="4"/><line x1="14" y1="20" x2="5" y2="20"/><line x1="15" y1="4" x2="9" y2="20"/>',
    underline: '<path d="M6 3v7a6 6 0 0 0 12 0V3"/><line x1="4" y1="21" x2="20" y2="21"/>',
    strike: '<path d="M17.3 4.9c-1-1-2.3-1.4-3.8-1.4-2.6 0-4.5 1.3-4.5 3.2 0 1.5 1 2.5 3 3.2"/><line x1="4" y1="12" x2="20" y2="12"/><path d="M8 18.5c1 1 2.4 1.5 4 1.5 2.7 0 4.5-1.4 4.5-3.3 0-1.1-.5-1.9-1.5-2.5"/>',
    ul: '<line x1="9" y1="6" x2="21" y2="6"/><line x1="9" y1="12" x2="21" y2="12"/><line x1="9" y1="18" x2="21" y2="18"/><line x1="4" y1="6" x2="4.01" y2="6"/><line x1="4" y1="12" x2="4.01" y2="12"/><line x1="4" y1="18" x2="4.01" y2="18"/>',
    ol: '<line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><path d="M4 6h1v4"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
    filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
    undo: '<polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>'
  };
  KN.icon = function (name, cls) {
    const span = document.createElement('span');
    span.style.display = 'inline-grid';
    span.innerHTML = '<svg class="icon ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
    return span.firstChild;
  };
  // Icon as a filled shape (used for the "pinned" state).
  KN.iconFilled = function (name) { return KN.icon(name, 'filled'); };

  // ---------- Storage (safe when blocked) ----------
  KN.store = {
    get: function (key, fallback) {
      try { const v = localStorage.getItem('kn-' + key); return v === null ? fallback : v; } catch (e) { return fallback; }
    },
    set: function (key, value) { try { localStorage.setItem('kn-' + key, value); } catch (e) {} }
  };

  // ---------- API ----------
  function ApiError(message, errors, status) {
    this.name = 'ApiError';
    this.message = message;
    this.errors = errors || [message];
    this.status = status;
  }
  ApiError.prototype = Object.create(Error.prototype);
  KN.ApiError = ApiError;

  KN.api = async function (method, url, body) {
    const meta = document.querySelector('meta[name="csrf-token"]');
    const opts = {
      method: method,
      credentials: 'same-origin',
      headers: { 'Accept': 'application/json', 'X-CSRF-Token': meta ? meta.content : '', 'X-Requested-With': 'XMLHttpRequest' }
    };
    if (body instanceof FormData) {
      opts.body = body;
    } else if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(url, opts);
    } catch (e) {
      throw new ApiError("Can't reach the server. Check your connection and try again.", [], 0);
    }
    if (res.status === 204) return null;
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) {
      let errors = data && data.errors;
      if (!errors) {
        errors = [res.status === 422 ? 'Your session expired. Reload the page and try again.' : 'Something went wrong (' + res.status + '). Please try again.'];
      }
      throw new ApiError(errors.join(' '), errors, res.status);
    }
    return data;
  };

  // ---------- Utilities ----------
  KN.debounce = function (fn, wait) {
    let t;
    const wrapped = function () {
      const args = arguments, ctx = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(ctx, args); }, wait);
    };
    wrapped.cancel = function () { clearTimeout(t); };
    return wrapped;
  };

  KN.uid = function () { return Math.random().toString(16).slice(2, 10) + Date.now().toString(16).slice(-4); };

  KN.formatDate = function (iso) {
    return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  };

  KN.formatReminder = function (iso) {
    const d = new Date(iso), now = new Date();
    const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    const startOf = function (x) { return new Date(x.getFullYear(), x.getMonth(), x.getDate()); };
    const days = Math.round((startOf(d) - startOf(now)) / 86400000);
    if (days === 0) return 'Today, ' + time;
    if (days === 1) return 'Tomorrow, ' + time;
    if (days === -1) return 'Yesterday, ' + time;
    const opts = { month: 'short', day: 'numeric' };
    if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
    return d.toLocaleDateString(undefined, opts) + ', ' + time;
  };

  KN.relative = function (iso) {
    const secs = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
    if (secs < 45) return 'just now';
    const mins = Math.round(secs / 60);
    if (mins < 60) return mins + ' min ago';
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return hrs + ' hr ago';
    const days = Math.round(hrs / 24);
    return days < 30 ? days + (days === 1 ? ' day ago' : ' days ago') : KN.formatDate(iso);
  };

  KN.bytes = function (n) {
    if (n < 1024) return n + ' B';
    if (n < 1048576) return Math.round(n / 1024) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  };

  KN.plainText = function (html) {
    const div = document.createElement('div');
    div.innerHTML = html || '';
    return div.textContent || '';
  };

  // Where overlays must live: inside the open modal dialog, otherwise they'd render behind it.
  function overlayHost() { return document.querySelector('dialog[open]') || document.body; }

  // ---------- Toasts ----------
  KN.toast = function (message, opts) {
    opts = opts || {};
    let box = document.getElementById('toasts');
    if (!box) { box = h('div', { id: 'toasts', class: 'toasts', role: 'status', 'aria-live': 'polite' }); }
    const host = overlayHost();
    if (box.parentNode !== host) host.appendChild(box);
    const remove = function () {
      toast.classList.add('out');
      setTimeout(function () { if (toast.parentNode) toast.parentNode.removeChild(toast); }, 260);
    };
    const toast = h('div', { class: 'toast' + (opts.type === 'error' ? ' error' : '') },
      h('span', null, message),
      opts.action ? h('button', { type: 'button', onclick: function () { remove(); opts.action.run(); } }, opts.action.label) : null
    );
    box.appendChild(toast);
    setTimeout(remove, opts.timeout || (opts.action ? 6500 : opts.type === 'error' ? 6000 : 3200));
    return remove;
  };
  KN.error = function (err) {
    KN.toast(err && err.message ? err.message : String(err), { type: 'error' });
  };

  // ---------- Dialogs ----------
  // Runs fn once when the dialog closes. Also hooks close() itself, because browsers don't
  // always dispatch the 'close' event (for example while the tab is in the background).
  KN.watchClose = function (dlg, fn) {
    let done = false;
    const run = function () { if (done) return; done = true; fn(); };
    dlg.addEventListener('close', run);
    const nativeClose = dlg.close.bind(dlg);
    dlg.close = function (value) { nativeClose(value); run(); };
  };

  KN.dialog = function (className, content) {
    const dlg = h('dialog', { class: className || '' }, h('div', { class: 'dlg ' + (className || '') }, content));
    KN.watchClose(dlg, function () { if (dlg.parentNode) dlg.parentNode.removeChild(dlg); });
    document.body.appendChild(dlg);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    dlg.showModal();
    return dlg;
  };

  KN.confirm = function (opts) {
    return new Promise(function (resolve) {
      let result = false;
      const dlg = KN.dialog('confirm', [
        h('h2', null, opts.title),
        h('p', null, opts.message),
        h('div', { class: 'row' },
          h('button', { class: 'btn', type: 'button', onclick: function () { dlg.close(); } }, opts.cancelText || 'Cancel'),
          h('button', { class: 'btn ' + (opts.danger ? 'danger' : 'primary'), type: 'button',
            onclick: function () { result = true; dlg.close(); } }, opts.confirmText || 'Confirm')
        )
      ]);
      KN.watchClose(dlg, function () { resolve(result); });
    });
  };

  // ---------- Popover ----------
  let openPopover = null;
  KN.closePopover = function () {
    if (!openPopover) return;
    const p = openPopover; openPopover = null;
    document.removeEventListener('mousedown', p.outside, true);
    document.removeEventListener('keydown', p.key, true);
    window.removeEventListener('resize', p.close);
    if (p.el.parentNode) p.el.parentNode.removeChild(p.el);
    if (p.onClose) p.onClose();
  };
  KN.popover = function (anchor, content, opts) {
    KN.closePopover();
    opts = opts || {};
    const el = h('div', { class: 'popover ' + (opts.class || ''), role: 'dialog' }, content);
    el.style.visibility = 'hidden';
    overlayHost().appendChild(el);
    const a = anchor.getBoundingClientRect(), r = el.getBoundingClientRect();
    let left = Math.min(Math.max(8, a.left), window.innerWidth - r.width - 8);
    let top = a.bottom + 6;
    if (top + r.height > window.innerHeight - 8) top = Math.max(8, a.top - r.height - 6);
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    el.style.visibility = '';
    const state = {
      el: el, onClose: opts.onClose, close: KN.closePopover,
      outside: function (e) { if (!el.contains(e.target) && !anchor.contains(e.target)) KN.closePopover(); },
      key: function (e) { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); KN.closePopover(); } }
    };
    openPopover = state;
    document.addEventListener('mousedown', state.outside, true);
    document.addEventListener('keydown', state.key, true);
    window.addEventListener('resize', state.close);
    return el;
  };

  // Colour swatch picker shared by cards and the editor.
  KN.colorPicker = function (anchor, current, onPick) {
    const colors = KN.colors || [];
    const grid = h('div', { class: 'swatches' }, colors.map(function (c) {
      return h('button', {
        type: 'button', class: 'swatch-btn', title: c, 'aria-label': c, 'aria-pressed': c === current ? 'true' : 'false',
        style: '--sw: var(--c-' + c + ')',
        onclick: function () { KN.closePopover(); onPick(c); }
      }, c === current ? KN.icon('check', 'sm') : null);
    }));
    KN.popover(anchor, grid);
  };

  // Label chooser: checkboxes plus inline creation. onChange receives the full set of label ids.
  KN.labelPicker = function (anchor, selectedIds, onChange) {
    const selected = new Set(selectedIds);
    const list = h('div');
    const input = h('input', { class: 'field', placeholder: 'Create a label', maxlength: 40, 'aria-label': 'New label name' });
    const err = h('div', { class: 'form-error' });
    const draw = function () {
      list.innerHTML = '';
      const labels = KN.state.labels;
      if (!labels.length) list.appendChild(h('div', { class: 'none' }, 'No labels yet. Create your first one below.'));
      labels.forEach(function (l) {
        list.appendChild(h('label', null,
          h('input', { type: 'checkbox', checked: selected.has(l.id), onchange: function (e) {
            if (e.target.checked) selected.add(l.id); else selected.delete(l.id);
            onChange(Array.from(selected));
          } }),
          h('span', null, l.name)));
      });
    };
    const create = async function () {
      const name = input.value.trim();
      if (!name) return;
      try {
        const res = await KN.api('POST', '/labels.json', { label: { label_name: name } });
        KN.state.labels.push(res.label);
        KN.state.labels.sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; });
        selected.add(res.label.id);
        input.value = ''; err.textContent = '';
        draw();
        onChange(Array.from(selected));
        if (KN.refreshChrome) KN.refreshChrome();
      } catch (e) { err.textContent = e.message; }
    };
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); create(); } });
    draw();
    const body = h('div', { class: 'label-pop' }, list,
      h('div', { class: 'create' }, input, h('button', { class: 'btn sm primary', type: 'button', onclick: create }, 'Add')), err);
    KN.popover(anchor, body);
  };

  // ---------- Reminder notifications ----------
  KN.notifySupported = function () { return 'Notification' in window; };
  KN.notifyState = function () { return KN.notifySupported() ? Notification.permission : 'unsupported'; };
  KN.requestNotifications = async function () {
    if (!KN.notifySupported()) {
      KN.toast("This browser doesn't support desktop notifications. Reminders will show inside KeepNotes.");
      return 'unsupported';
    }
    if (Notification.permission === 'denied') {
      KN.toast('Notifications are blocked for this site. Allow them in your browser settings to get alerts.', { type: 'error' });
      return 'denied';
    }
    let result = Notification.permission;
    try { result = await Notification.requestPermission(); } catch (e) {}
    if (result === 'granted') KN.toast('Notifications are on. You will be alerted when a reminder is due.');
    else KN.toast("Notifications weren't enabled. Reminders will still show inside KeepNotes.");
    if (KN.refreshChrome) KN.refreshChrome();
    return result;
  };
})();
