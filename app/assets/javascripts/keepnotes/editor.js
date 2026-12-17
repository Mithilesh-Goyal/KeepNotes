// Note editor: a modal with autosave, rich text, checklists, attachments, voice notes, reminders, tags and labels.
(function () {
  const KN = window.KN;
  const h = KN.h;
  const SAVE_DELAY = 800;
  let active = null; // only one editor is open at a time

  window.addEventListener('beforeunload', function (e) {
    if (active && (active.dirty || active.saving)) { e.preventDefault(); e.returnValue = ''; }
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && active && active.dirty) active.saveNow();
  });

  function toLocalInput(iso) {
    const d = new Date(iso), pad = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  // opts: { kind: 'text'|'list' (new notes), onSaved(note), onClose(note|null) }
  KN.openEditor = function (note, opts) {
    if (active) return;
    opts = opts || {};
    const ed = {
      note: note || null,
      version: 0, savedVersion: 0, dirty: false, saving: false, chain: Promise.resolve(),
      timer: null, closing: false, failed: null, recorder: null, uploading: 0,
      draft: note ? {
        title: note.title, content: note.content, kind: note.kind, color: note.color, pinned: note.pinned,
        checklist: note.checklist.map(function (i) { return Object.assign({}, i); }), tags: note.tags.slice(),
        labelIds: note.labels.map(function (l) { return l.id; }), reminder: note.reminder
      } : {
        title: '', content: '', kind: opts.kind || 'text', color: 'White', pinned: false,
        checklist: opts.kind === 'list' ? [{ id: KN.uid(), text: '', done: false }] : [], tags: [], labelIds: opts.labelIds ? opts.labelIds.slice() : [], reminder: null
      }
    };
    active = ed;
    const d = ed.draft;
    const readOnly = function () { return !!(ed.note && ed.note.trashed); };

    // ----- elements -----
    const titleInput = h('input', { class: 'editor-title', placeholder: 'Title', maxlength: 200, 'aria-label': 'Title', value: d.title,
      oninput: function () { d.title = titleInput.value; changed(); },
      onkeydown: function (e) {
        if (e.key === 'Enter') { e.preventDefault(); if (d.kind === 'text') rich.focus(); else focusItem(0); }
      } });
    const pinBtn = h('button', { class: 'icon-btn', type: 'button', title: 'Pin note', 'aria-label': 'Pin note', onclick: function () {
      d.pinned = !d.pinned; drawPin(); changed();
    } });
    const rich = h('div', { class: 'rich', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Note',
      'data-placeholder': 'Take a note…', spellcheck: 'true',
      oninput: function () { d.content = readRich(); changed(); },
      onpaste: function (e) {
        e.preventDefault();
        const text = (e.clipboardData || window.clipboardData).getData('text/plain');
        document.execCommand('insertText', false, text);
      } });
    rich.innerHTML = d.kind === 'text' ? d.content : '';
    const toolbar = h('div', { class: 'rich-toolbar', role: 'toolbar', 'aria-label': 'Formatting' });
    const listBox = h('div', { class: 'checklist' });
    const attachStrip = h('div', { class: 'attach-strip' });
    const metaRow = h('div', { class: 'meta-row' });
    const reminderBox = h('div');
    const errorBox = h('div', { class: 'editor-error hidden', role: 'alert' });
    const trashBox = h('div', { class: 'editor-trash hidden' }, 'This note is in the trash. Restore it to edit it.');
    const statusEl = h('span', { class: 'status', 'aria-live': 'polite' });
    const countsEl = h('span', { class: 'counts' });
    const fileInput = h('input', { type: 'file', multiple: true, class: 'hidden', onchange: function () {
      const files = Array.from(fileInput.files); fileInput.value = ''; upload(files);
    } });
    const scroll = h('div', { class: 'editor-scroll' }, toolbar, rich, listBox, attachStrip, reminderBox, metaRow);
    const colorBtn = footBtn('drop', 'Background colour', function (e) {
      KN.colorPicker(e.currentTarget, d.color, function (c) { d.color = c; dlg.dataset.color = c; changed(); });
    });
    const labelBtn = footBtn('tag', 'Labels', function (e) {
      KN.labelPicker(e.currentTarget, d.labelIds, function (ids) { d.labelIds = ids; drawMeta(); changed(); });
    });
    const remindBtn = footBtn('clock', 'Add reminder', function () { toggleReminderEditor(); });
    const attachBtn = footBtn('clip', 'Attach a file or image', function () { fileInput.click(); });
    const micBtn = footBtn('mic', 'Record a voice note', function () { toggleRecording(); });
    const convertBtn = footBtn('checklist', 'Show checkboxes', function () { convert(); });
    const archiveBtn = footBtn('archive', 'Archive', function () { act('archive'); });
    const copyBtn = footBtn('copy', 'Make a copy', function () { act('duplicate'); });
    const trashBtn = footBtn('trash', 'Move to trash', function () { act('trash'); });
    const restoreBtn = footBtn('restore', 'Restore', function () { act('restore'); });
    const deleteBtn = footBtn('x', 'Delete forever', function () { act('destroy'); });
    const closeBtn = h('button', { class: 'btn sm', type: 'button', onclick: function () { requestClose(); } }, 'Close');
    const foot = h('div', { class: 'editor-foot' }, colorBtn, labelBtn, remindBtn, attachBtn, micBtn, convertBtn,
      archiveBtn, copyBtn, trashBtn, restoreBtn, deleteBtn, statusEl, countsEl, closeBtn);
    const dlg = h('dialog', { class: 'editor', 'data-color': d.color, 'aria-label': 'Note editor' },
      h('div', { class: 'dlg' }, h('div', { class: 'editor-head' }, titleInput, pinBtn), errorBox, trashBox, scroll, fileInput, foot));
    document.body.appendChild(dlg);

    function footBtn(icon, label, handler) {
      return h('button', { class: 'icon-btn', type: 'button', title: label, 'aria-label': label, onclick: handler }, KN.icon(icon));
    }

    // ----- drawing -----
    function drawPin() {
      pinBtn.innerHTML = '';
      pinBtn.appendChild(d.pinned ? KN.iconFilled('pin') : KN.icon('pin'));
      pinBtn.classList.toggle('active', d.pinned);
      pinBtn.title = d.pinned ? 'Unpin note' : 'Pin note';
      pinBtn.setAttribute('aria-pressed', d.pinned ? 'true' : 'false');
    }

    function drawToolbar() {
      toolbar.innerHTML = '';
      const btn = function (content, label, run) {
        return h('button', { class: 'icon-btn', type: 'button', title: label, 'aria-label': label,
          onmousedown: function (e) { e.preventDefault(); }, onclick: function () { rich.focus(); run(); d.content = readRich(); changed(); } },
          typeof content === 'string' && content.length < 3 ? content : KN.icon(content, 'sm'));
      };
      const cmd = function (c, v) { return function () { document.execCommand(c, false, v || null); }; };
      toolbar.appendChild(btn('bold', 'Bold (Ctrl+B)', cmd('bold')));
      toolbar.appendChild(btn('italic', 'Italic (Ctrl+I)', cmd('italic')));
      toolbar.appendChild(btn('underline', 'Underline (Ctrl+U)', cmd('underline')));
      toolbar.appendChild(btn('strike', 'Strikethrough', cmd('strikeThrough')));
      toolbar.appendChild(h('span', { class: 'sep' }));
      toolbar.appendChild(btn('H1', 'Heading', toggleBlock('h2')));
      toolbar.appendChild(btn('H2', 'Subheading', toggleBlock('h3')));
      toolbar.appendChild(btn('ul', 'Bulleted list', cmd('insertUnorderedList')));
      toolbar.appendChild(btn('ol', 'Numbered list', cmd('insertOrderedList')));
      toolbar.appendChild(btn('”', 'Quote', toggleBlock('blockquote')));
      toolbar.appendChild(h('button', { class: 'icon-btn', type: 'button', title: 'Insert link', 'aria-label': 'Insert link',
        onmousedown: function (e) { e.preventDefault(); saveSelection(); }, onclick: function (e) { linkPopover(e.currentTarget); } }, KN.icon('link', 'sm')));
      toolbar.appendChild(h('span', { class: 'sep' }));
      toolbar.appendChild(btn('Tx', 'Clear formatting', function () {
        document.execCommand('removeFormat'); document.execCommand('formatBlock', false, 'p');
      }));
    }

    function toggleBlock(tag) {
      return function () {
        const current = (document.queryCommandValue('formatBlock') || '').toLowerCase();
        document.execCommand('formatBlock', false, current === tag ? 'p' : tag);
      };
    }

    let savedRange = null;
    function saveSelection() {
      const sel = window.getSelection();
      savedRange = sel.rangeCount && rich.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    }
    function linkPopover(anchor) {
      const input = h('input', { class: 'field', placeholder: 'https://example.com', 'aria-label': 'Link address', type: 'url' });
      const err = h('div', { class: 'form-error' });
      const apply = function () {
        let url = input.value.trim();
        if (!url) return;
        if (!/^(https?:|mailto:)/i.test(url)) url = 'https://' + url;
        try { new URL(url); } catch (e) { err.textContent = 'Enter a valid web address.'; return; }
        KN.closePopover();
        rich.focus();
        if (savedRange) { const s = window.getSelection(); s.removeAllRanges(); s.addRange(savedRange); }
        if (window.getSelection().isCollapsed) document.execCommand('insertHTML', false, '<a href="' + url.replace(/"/g, '%22') + '">' + url.replace(/</g, '&lt;') + '</a>');
        else document.execCommand('createLink', false, url);
        d.content = readRich(); changed();
      };
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
      KN.popover(anchor, h('div', { style: 'display:flex;flex-direction:column;gap:6px;min-width:240px' },
        h('div', { style: 'display:flex;gap:6px' }, input, h('button', { class: 'btn sm primary', type: 'button', onclick: apply }, 'Add')), err));
      input.focus();
    }

    function readRich() {
      const hasContent = rich.textContent.trim() !== '' || rich.querySelector('ul,ol,a');
      return hasContent ? rich.innerHTML : '';
    }

    function drawKind() {
      const isList = d.kind === 'list';
      toolbar.classList.toggle('hidden', isList);
      rich.classList.toggle('hidden', isList);
      listBox.classList.toggle('hidden', !isList);
      convertBtn.firstChild.replaceWith(KN.icon(isList ? 'note' : 'checklist'));
      convertBtn.title = convertBtn.ariaLabel = isList ? 'Convert to text note' : 'Show checkboxes';
      convertBtn.setAttribute('aria-label', convertBtn.title);
      if (isList) drawChecklist();
    }

    function drawChecklist(focusId) {
      listBox.innerHTML = '';
      const rows = d.checklist;
      rows.forEach(function (item, idx) {
        const input = h('input', { class: 'txt', value: item.text, placeholder: 'List item', maxlength: 500, 'data-id': item.id, 'aria-label': 'List item',
          disabled: readOnly(),
          oninput: function () { item.text = input.value; changed(); },
          onkeydown: function (e) {
            if (e.key === 'Enter') {
              e.preventDefault();
              const fresh = { id: KN.uid(), text: '', done: false };
              d.checklist.splice(idx + 1, 0, fresh); changed(); drawChecklist(fresh.id);
            } else if (e.key === 'Backspace' && input.value === '' && d.checklist.length > 1) {
              e.preventDefault();
              d.checklist.splice(idx, 1); changed();
              drawChecklist((d.checklist[Math.max(0, idx - 1)] || {}).id);
            } else if (e.key === 'ArrowDown' && idx < rows.length - 1) { focusItem(idx + 1); }
            else if (e.key === 'ArrowUp' && idx > 0) { focusItem(idx - 1); }
          } });
        listBox.appendChild(h('div', { class: 'check-row' + (item.done ? ' done' : '') },
          h('input', { type: 'checkbox', checked: item.done, 'aria-label': 'Done', disabled: readOnly(),
            onchange: function (e) { item.done = e.target.checked; changed(); drawChecklist(item.id); } }),
          input,
          h('button', { class: 'icon-btn sm del', type: 'button', title: 'Delete item', 'aria-label': 'Delete item', disabled: readOnly(),
            onclick: function () { d.checklist.splice(idx, 1); changed(); drawChecklist(); } }, KN.icon('x', 'sm'))));
      });
      const hasDone = rows.some(function (r) { return r.done; });
      listBox.appendChild(h('div', { class: 'check-tools' },
        h('button', { class: 'btn sm', type: 'button', disabled: readOnly(), onclick: function () {
          const fresh = { id: KN.uid(), text: '', done: false }; d.checklist.push(fresh); changed(); drawChecklist(fresh.id);
        } }, KN.icon('plus', 'sm'), 'Add item'),
        hasDone ? h('button', { class: 'btn sm ghost', type: 'button', disabled: readOnly(), onclick: function () {
          d.checklist = d.checklist.filter(function (r) { return !r.done; }); changed(); drawChecklist();
        } }, 'Delete completed') : null));
      if (focusId) focusItemById(focusId);
    }
    function focusItem(i) { if (d.checklist[i]) focusItemById(d.checklist[i].id); }
    function focusItemById(id) {
      const el = listBox.querySelector('input[data-id="' + id + '"]');
      if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    }

    function drawAttachments() {
      attachStrip.innerHTML = '';
      const list = ed.note ? ed.note.attachments : [];
      list.forEach(function (a) {
        const rm = h('button', { class: 'rm', type: 'button', title: 'Remove', 'aria-label': 'Remove ' + a.filename, disabled: readOnly(),
          onclick: function () { removeAttachment(a); } }, KN.icon('x', 'sm'));
        if (a.kind === 'image') {
          attachStrip.appendChild(h('div', { class: 'attach image' }, h('a', { href: a.url, target: '_blank', rel: 'noopener' }, h('img', { src: a.url, alt: a.filename, loading: 'lazy' })), rm));
        } else if (a.kind === 'audio') {
          attachStrip.appendChild(h('div', { class: 'attach audio' }, h('audio', { controls: true, src: a.url, preload: 'metadata' }), rm));
        } else {
          attachStrip.appendChild(h('div', { class: 'attach file' }, KN.icon('note', 'sm'),
            h('a', { href: a.download_url, title: a.filename }, a.filename + ' (' + KN.bytes(a.byte_size) + ')'), rm));
        }
      });
      for (let i = 0; i < ed.uploading; i++) attachStrip.appendChild(h('div', { class: 'attach file busy', style: 'min-width:120px;min-height:44px' }));
    }

    function drawMeta() {
      metaRow.innerHTML = '';
      d.labelIds.forEach(function (id) {
        const label = KN.state.labels.filter(function (l) { return l.id === id; })[0];
        if (!label) return;
        metaRow.appendChild(h('span', { class: 'chip' }, KN.icon('tag', 'sm'), label.name,
          h('button', { class: 'x', type: 'button', 'aria-label': 'Remove label ' + label.name, disabled: readOnly(), onclick: function () {
            d.labelIds = d.labelIds.filter(function (x) { return x !== id; }); drawMeta(); changed();
          } }, KN.icon('x', 'sm'))));
      });
      d.tags.forEach(function (t) {
        metaRow.appendChild(h('span', { class: 'chip' }, '#' + t,
          h('button', { class: 'x', type: 'button', 'aria-label': 'Remove tag ' + t, disabled: readOnly(), onclick: function () {
            d.tags = d.tags.filter(function (x) { return x !== t; }); drawMeta(); changed();
          } }, KN.icon('x', 'sm'))));
      });
      const listId = 'tag-suggestions';
      const tagInput = h('input', { class: 'tag-input', placeholder: d.tags.length ? 'Add tag' : '# Add tags (press Enter)', maxlength: 31,
        'aria-label': 'Add tag', list: listId, disabled: readOnly() });
      const addTag = function () {
        const v = tagInput.value.trim().replace(/^#+/, '').replace(/[,\s]+/g, '-');
        tagInput.value = '';
        if (!v) return;
        if (v.length > 30) return KN.toast('Tags can be at most 30 characters.', { type: 'error' });
        if (d.tags.length >= 20) return KN.toast('A note can have at most 20 tags.', { type: 'error' });
        if (d.tags.some(function (t) { return t.toLowerCase() === v.toLowerCase(); })) return;
        d.tags.push(v); changed(); drawMeta(); const next = metaRow.querySelector('.tag-input'); if (next) next.focus();
      };
      tagInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ',' || e.key === ' ') { if (tagInput.value.trim()) { e.preventDefault(); addTag(); } }
        else if (e.key === 'Backspace' && !tagInput.value && d.tags.length) { d.tags.pop(); changed(); drawMeta(); }
      });
      tagInput.addEventListener('blur', addTag);
      metaRow.appendChild(tagInput);
      metaRow.appendChild(h('datalist', { id: listId }, (KN.state.tags || []).map(function (t) { return h('option', { value: t }); })));
    }

    let reminderOpen = false;
    function toggleReminderEditor() { reminderOpen = !reminderOpen; drawReminder(); if (reminderOpen) { const i = reminderBox.querySelector('input'); if (i) i.focus(); } }
    function drawReminder() {
      reminderBox.innerHTML = '';
      const note = ed.note;
      if (d.reminder && !reminderOpen) {
        const overdue = new Date(d.reminder) <= new Date() && !(note && note.reminder_done);
        const done = note && note.reminder_done && note.reminder === d.reminder;
        reminderBox.appendChild(h('div', { class: 'meta-row' },
          h('span', { class: 'chip reminder' + (done ? ' done' : overdue ? ' overdue' : '') }, KN.icon('clock', 'sm'), KN.formatReminder(d.reminder),
            h('button', { class: 'x', type: 'button', title: 'Change reminder', 'aria-label': 'Change reminder', disabled: readOnly(), onclick: toggleReminderEditor }, KN.icon('edit', 'sm'))),
          note && note.reminder === d.reminder ? h('button', { class: 'btn sm', type: 'button', disabled: readOnly(), onclick: toggleDone }, done ? 'Mark not done' : 'Mark done') : null));
      }
      if (reminderOpen) {
        const input = h('input', { class: 'field', type: 'datetime-local', 'aria-label': 'Reminder date and time',
          min: toLocalInput(new Date().toISOString()), value: d.reminder ? toLocalInput(d.reminder) : '' });
        const err = h('div', { class: 'form-error', style: 'width:100%' });
        const set = function (date) { input.value = toLocalInput(date.toISOString()); };
        const preset = function (label, fn) { return h('button', { class: 'btn sm', type: 'button', onclick: function () { set(fn()); } }, label); };
        const at = function (days, hour) { const x = new Date(); x.setDate(x.getDate() + days); x.setHours(hour, 0, 0, 0); return x; };
        reminderBox.appendChild(h('div', { class: 'reminder-edit' }, input,
          preset('In 1 hour', function () { return new Date(Date.now() + 3600000); }),
          preset('Tomorrow 9 AM', function () { return at(1, 9); }),
          preset('Next week', function () { return at(7, 9); }),
          h('button', { class: 'btn sm primary', type: 'button', onclick: function () {
            if (!input.value) { err.textContent = 'Pick a date and time.'; return; }
            const when = new Date(input.value);
            if (isNaN(when) || when <= new Date()) { err.textContent = 'Choose a time in the future.'; return; }
            d.reminder = when.toISOString(); reminderOpen = false; changed(); drawReminder();
            if (KN.notifyState() === 'default') KN.requestNotifications();
          } }, 'Save reminder'),
          d.reminder ? h('button', { class: 'btn sm ghost', type: 'button', onclick: function () { d.reminder = null; reminderOpen = false; changed(); drawReminder(); } }, 'Remove') : null,
          h('button', { class: 'btn sm ghost', type: 'button', onclick: function () { reminderOpen = false; drawReminder(); } }, 'Cancel'),
          err));
      }
    }
    async function toggleDone() {
      try {
        await saveNow();
        const res = await KN.api('PATCH', '/notes/' + ed.note.id + '.json', { note: { reminder_done: !ed.note.reminder_done } });
        ed.note = res.note; drawReminder(); KN.noteChanged(res.note);
      } catch (e) { showError(e.message); }
    }

    function drawStatus() {
      statusEl.innerHTML = '';
      if (readOnly()) return;
      if (ed.failed) {
        statusEl.appendChild(h('span', { style: 'color:var(--danger)' }, "Couldn't save. "));
        statusEl.appendChild(h('button', { class: 'btn sm', type: 'button', onclick: function () { saveNow(); } }, 'Retry'));
      } else if (ed.saving) statusEl.textContent = 'Saving…';
      else if (ed.dirty) statusEl.textContent = 'Unsaved changes…';
      else if (ed.note) statusEl.textContent = 'Saved';
    }

    function drawCounts() {
      const text = (d.title + ' ' + (d.kind === 'list' ? d.checklist.map(function (i) { return i.text; }).join(' ') : rich.innerText)).trim();
      const words = text ? text.split(/\s+/).length : 0;
      countsEl.textContent = words + (words === 1 ? ' word' : ' words') + ' · ' + text.length + ' chars';
    }

    function drawChrome() {
      const n = ed.note, trashed = readOnly(), archived = !!(n && n.archived);
      trashBox.classList.toggle('hidden', !trashed);
      archiveBtn.title = archived ? 'Unarchive' : 'Archive';
      archiveBtn.setAttribute('aria-label', archiveBtn.title);
      archiveBtn.classList.toggle('hidden', trashed);
      copyBtn.classList.toggle('hidden', trashed);
      trashBtn.classList.toggle('hidden', trashed);
      restoreBtn.classList.toggle('hidden', !trashed);
      deleteBtn.classList.toggle('hidden', !trashed);
      [colorBtn, labelBtn, remindBtn, attachBtn, micBtn, convertBtn, pinBtn].forEach(function (b) { b.disabled = trashed; });
      rich.setAttribute('contenteditable', trashed ? 'false' : 'true');
      titleInput.disabled = trashed;
      toolbar.classList.toggle('hidden', trashed || d.kind === 'list');
      dlg.dataset.color = d.color;
    }

    function showError(msg) {
      errorBox.textContent = msg || '';
      errorBox.classList.toggle('hidden', !msg);
    }

    // ----- saving -----
    function isEmpty() {
      return !d.title.trim() && !d.content && !d.checklist.some(function (i) { return i.text.trim(); }) && !d.tags.length &&
        !d.labelIds.length && !d.reminder && !(ed.note && ed.note.attachments.length);
    }
    function payload() {
      return { note: {
        title: d.title, content: d.kind === 'text' ? d.content : '', kind: d.kind,
        checklist: d.kind === 'list' ? d.checklist.filter(function (i) { return i.text.trim() || d.checklist.length === 1; }) : [],
        color: d.color, pin: d.pinned, tags: d.tags, label_ids: d.labelIds, reminder: d.reminder
      } };
    }
    function changed() {
      if (readOnly()) return;
      ed.version++; ed.dirty = true; ed.failed = null;
      drawStatus(); drawCounts();
      clearTimeout(ed.timer);
      ed.timer = setTimeout(saveNow, SAVE_DELAY);
    }
    // Saves run one after another so a note is never created twice.
    function saveNow(force) {
      clearTimeout(ed.timer);
      ed.chain = ed.chain.then(function () { return doSave(force); });
      return ed.chain;
    }
    async function doSave(force) {
      if (!ed.dirty && !force) return;
      if (!ed.note && isEmpty() && !force) { ed.dirty = false; drawStatus(); return; }
      const version = ed.version;
      ed.saving = true; drawStatus();
      try {
        const res = ed.note
          ? await KN.api('PATCH', '/notes/' + ed.note.id + '.json', payload())
          : await KN.api('POST', '/notes.json', payload());
        const first = !ed.note;
        ed.note = res.note;
        ed.failed = null; showError('');
        if (ed.version === version) ed.dirty = false;
        if (first) { remindBtn.disabled = false; }
        drawChrome();
        KN.noteChanged(res.note, { created: first });
      } catch (e) {
        ed.failed = e; showError(e.message);
      } finally {
        ed.saving = false; drawStatus();
      }
    }

    // ----- attachments & voice -----
    async function ensureNote() {
      if (!ed.note) { await saveNow(true); }
      return ed.note;
    }
    async function upload(files) {
      if (!files.length) return;
      if (!(await ensureNote())) return;
      const total = ed.note.attachments.length + files.length;
      if (total > 10) return showError('A note can have at most 10 attachments.');
      ed.uploading += files.length; drawAttachments(); showError('');
      try {
        for (const file of files) {
          const form = new FormData();
          form.append('files[]', file, file.name);
          try {
            const res = await KN.api('POST', '/notes/' + ed.note.id + '/attachments', form);
            ed.note = res.note; KN.noteChanged(res.note);
          } catch (e) { showError(e.message); }
          ed.uploading--; drawAttachments();
        }
      } finally { ed.uploading = 0; drawAttachments(); }
    }
    async function removeAttachment(a) {
      try {
        const res = await KN.api('DELETE', '/notes/' + ed.note.id + '/attachments/' + a.id);
        ed.note = res.note; drawAttachments(); KN.noteChanged(res.note);
      } catch (e) { showError(e.message); }
    }

    let recTimer = null;
    async function toggleRecording() {
      if (ed.recorder) { ed.recorder.stop(); return; }
      if (!navigator.mediaDevices || !window.MediaRecorder) {
        return showError("Voice notes aren't supported in this browser.");
      }
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
      catch (e) {
        return showError(e && e.name === 'NotFoundError' ? 'No microphone was found.' : 'Microphone access was blocked. Allow it in your browser settings to record voice notes.');
      }
      const chunks = [], recorder = new MediaRecorder(stream), started = Date.now();
      ed.recorder = recorder;
      recorder.ondataavailable = function (e) { if (e.data.size) chunks.push(e.data); };
      recorder.onstop = function () {
        stream.getTracks().forEach(function (t) { t.stop(); });
        clearInterval(recTimer); ed.recorder = null;
        micBtn.innerHTML = ''; micBtn.appendChild(KN.icon('mic')); micBtn.classList.remove('active');
        const type = (recorder.mimeType || 'audio/webm').split(';')[0];
        const ext = type.indexOf('ogg') > -1 ? 'ogg' : type.indexOf('mp4') > -1 ? 'm4a' : 'webm';
        if (chunks.length) upload([new File(chunks, 'voice-note-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.' + ext, { type: type })]);
        drawStatus();
      };
      recorder.start();
      micBtn.innerHTML = ''; micBtn.appendChild(KN.icon('stop')); micBtn.classList.add('active'); micBtn.title = 'Stop recording';
      recTimer = setInterval(function () {
        const s = Math.round((Date.now() - started) / 1000);
        statusEl.innerHTML = ''; statusEl.appendChild(h('span', { class: 'recording' }, 'Recording ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')));
      }, 500);
    }

    // ----- conversion & actions -----
    function convert() {
      if (d.kind === 'text') {
        const lines = rich.innerText.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
        d.checklist = (lines.length ? lines : ['']).map(function (t) { return { id: KN.uid(), text: t.slice(0, 500), done: false }; });
        d.content = ''; rich.innerHTML = ''; d.kind = 'list';
      } else {
        const items = d.checklist.filter(function (i) { return i.text.trim(); });
        const esc = function (s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;'); };
        d.content = items.length ? '<ul>' + items.map(function (i) { return '<li>' + esc(i.text) + '</li>'; }).join('') + '</ul>' : '';
        rich.innerHTML = d.content; d.checklist = []; d.kind = 'text';
      }
      drawKind(); drawChrome(); changed();
    }

    async function act(name) {
      if (name === 'destroy') {
        if (!(await KN.actions.destroy(ed.note))) return;
        return finish();
      }
      if (!(await ensureNote()) && !ed.note) return;
      await saveNow();
      if (ed.failed) return;
      const result = await KN.actions[name](ed.note);
      if (result) finish();
    }

    // ----- closing -----
    async function requestClose() {
      if (ed.closing) return;
      ed.closing = true;
      if (ed.recorder) ed.recorder.stop();
      await saveNow();
      if (ed.failed || ed.dirty) {
        const discard = await KN.confirm({ title: "This note couldn't be saved", message: ed.failed ? ed.failed.message : 'Your latest changes are not saved yet.',
          confirmText: 'Discard changes', cancelText: 'Keep editing', danger: true });
        if (!discard) { ed.closing = false; return; }
      }
      finish();
    }
    function finish() {
      clearTimeout(ed.timer); clearInterval(recTimer);
      KN.closePopover();
      if (dlg.open) dlg.close();
    }
    dlg.addEventListener('cancel', function (e) { e.preventDefault(); requestClose(); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) requestClose(); });
    dlg.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); requestClose(); }
    });
    KN.watchClose(dlg, function () {
      active = null;
      if (dlg.parentNode) dlg.parentNode.removeChild(dlg);
      if (opts.onClose) opts.onClose(ed.note);
    });

    // ----- go -----
    drawToolbar(); drawPin(); drawKind(); drawAttachments(); drawMeta(); drawReminder(); drawChrome(); drawCounts(); drawStatus();
    dlg.showModal();
    if (!ed.note) { (d.kind === 'list' ? focusItem.bind(null, 0) : (note ? rich.focus.bind(rich) : titleInput.focus.bind(titleInput)))(); }
    else if (!readOnly()) { d.kind === 'list' ? null : rich.focus(); }
    return ed;
  };
})();
