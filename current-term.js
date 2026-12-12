// The head teacher sets the school's current session and term. Admin pages start on it.
(function () {
  const TERMS = ['Term 1', 'Term 2', 'Term 3'];
  const byId = id => document.getElementById(id);
  const setVal = (id, v) => { const el = byId(id); if (el) el.value = v; };
  let current = null;

  // Ask before going on when the chosen term or session is not the current one.
  function allowed(term, session) {
    if (!current) return true;
    const s = session && (typeof normaliseSession === 'function' ? normaliseSession(session.trim()) || session.trim() : session.trim());
    if ((!term || term === current.term) && (!s || s === current.session)) return true;
    return confirm(`You chose ${term || ''} ${s || ''}.\nThe school's current term is ${current.term} ${current.session}.\n\nContinue anyway?`);
  }

  function wrap(name, make) {
    const original = window[name];
    if (typeof original === 'function') window[name] = make(original);
  }

  function apply() {
    window.getCurrentSession = () => current.session;
    ['termPickerSession', 'resultSession', 'bulkSession', 'reviewSession', 'cbSession'].forEach(id => setVal(id, current.session));
    ['reviewTerm', 'schemeTerm'].forEach(id => setVal(id, current.term));
    const label = byId('sessionLabel');
    if (label) label.textContent = `${current.session}, ${current.term}`;
    document.querySelectorAll('.term-pick-btn').forEach(b => {
      const on = (b.getAttribute('onclick') || '').includes(current.term);
      b.style.outline = on ? '3px solid var(--accent)' : '';
    });
  }

  function hook() {
    wrap('selectResultTerm', f => term => { if (allowed(term, byId('termPickerSession').value)) f(term); });
    ['saveLowerResult', 'saveUpperResult'].forEach(n => wrap(n, f => (...a) => {
      if (allowed(byId('resultTerm').value, byId('resultSession').value)) return f(...a);
    }));
    wrap('saveBulkResults', f => (...a) => { if (allowed(byId('bulkTerm').value, byId('bulkSession').value)) return f(...a); });
    wrap('saveScheme', f => (...a) => { if (allowed(byId('schemeTerm').value)) return f(...a); });
    wrap('initReviewTab', f => async (...a) => {
      await f(...a);
      if (current) { setVal('reviewSession', current.session); setVal('reviewTerm', current.term); if (typeof loadReview === 'function') loadReview(); }
    });
    wrap('openNew', f => (...a) => { f(...a); if (current) setVal('noteTerm', current.term); });
  }

  function headPanel() {
    const bar = document.querySelector('.admin-topbar');
    if (!bar) return;
    const box = document.createElement('div');
    box.className = 'card';
    box.style.cssText = 'padding:14px 16px;margin-bottom:18px';
    const year = Number((current ? current.session : getCurrentSession()).slice(0, 4));
    const sessions = [year - 1, year, year + 1].map(y => `${y}/${y + 1}`);
    const options = (list, chosen) => list.map(v => `<option${v === chosen ? ' selected' : ''}>${v}</option>`).join('');
    box.innerHTML = '<strong>Current session and term</strong>' +
      `<div id="ctStatus" style="margin:4px 0 10px;color:var(--text-muted)">${current ? 'Teachers start on this.' : 'Not set yet. Choose and save.'}</div>` +
      '<div style="display:flex;flex-wrap:wrap;gap:8px">' +
      `<select class="form-control" style="width:auto" aria-label="Current session">${options(sessions, current ? current.session : getCurrentSession())}</select>` +
      `<select class="form-control" style="width:auto" aria-label="Current term">${options(TERMS, current && current.term)}</select>` +
      '<button type="button" class="btn btn-primary btn-sm">Save</button></div>';
    bar.after(box);
    const [session, term] = box.querySelectorAll('select');
    box.querySelector('button').onclick = async () => {
      const next = { session: session.value, term: term.value };
      try {
        await db.collection('settings').doc('current').set(next);
        current = next; apply();
        box.querySelector('#ctStatus').textContent = `Saved: ${next.term} ${next.session}.`;
      } catch (e) {
        box.querySelector('#ctStatus').textContent = 'Could not save. Check your connection and try again.';
      }
    };
  }

  // Wait for the page to work out who is signed in.
  const timer = setInterval(async () => {
    const admin = !!byId('tab-students');
    if (admin ? (typeof currentRole === 'undefined' || !currentRole) : !(auth && auth.currentUser)) return;
    clearInterval(timer);
    try {
      const snap = await db.collection('settings').doc('current').get();
      if (snap.exists) current = snap.data();
    } catch (e) { console.error(e); }
    hook();
    if (current) apply();
    if (admin && currentRole === 'headteacher') headPanel();
  }, 500);
})();
