// Head teacher Admin Tools: (1) fix a whole class's results, (2) sideways tool menu.
// Load LAST in admin.html. To remove, delete its <script> line.
(function () {
  const $ = id => document.getElementById(id);
  const TERMS = ['Term 1', 'Term 2', 'Term 3'];
  const esc = v => escapeHtml(String(v == null ? '' : v));
  const sess = s => normaliseSession(String(s || '').trim());
  const show = r => `${r.className} · ${r.session} · ${r.term}`;
  let plan = [];

  function buildCard() {
    const logCard = $('resultLogs') && $('resultLogs').closest('.card');
    if (!logCard) return;
    const opt = list => list.map(v => `<option>${v}</option>`).join('');
    const field = (label, html) => `<div class="form-group" style="margin:0"><label class="form-label">${label}</label>${html}</div>`;
    const box = document.createElement('div');
    box.className = 'card';
    box.style.marginBottom = '18px';
    box.innerHTML = '<div class="card-header"><h3>Fix a Class\'s Results</h3></div><div class="card-body">' +
      '<p>Each student keeps one current result and one previous-class result. Preview first; nothing changes until you Apply.</p>' +
      '<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end">' +
      field('Class', `<select class="form-control" id="fxClass">${opt(CLASSES)}</select>`) +
      field('Current session', '<input class="form-control" id="fxSession">') +
      field('Current term', `<select class="form-control" id="fxTerm">${opt(TERMS)}</select>`) +
      field('Previous session', '<input class="form-control" id="fxPrevSession">') +
      field('Previous term', `<select class="form-control" id="fxPrevTerm">${opt(TERMS)}</select>`) +
      '<button type="button" class="btn btn-accent" id="fxPreview">Preview</button></div>' +
      '<div id="fxBody" style="margin-top:14px"></div>' +
      '<div id="fxActions" style="display:none;margin-top:12px">' +
      '<label style="display:block;margin-bottom:8px"><input type="checkbox" id="fxRecalc"> Also recalculate class positions and averages</label>' +
      '<button type="button" class="btn btn-primary" id="fxApply">Apply ticked students</button></div>' +
      '<h4 style="margin:18px 0 6px">Undo a run</h4><div id="fxRuns"></div></div>';
    logCard.before(box);
    $('fxPreview').onclick = preview;
    $('fxApply').onclick = apply;
    // Any change to the settings makes the preview out of date.
    ['fxClass', 'fxSession', 'fxTerm', 'fxPrevSession', 'fxPrevTerm'].forEach(id => $(id).onchange = clear);
  }

  function clear() { plan = []; $('fxBody').innerHTML = ''; $('fxActions').style.display = 'none'; }

  async function defaults() {
    let cur = {};
    try { cur = (await db.collection('settings').doc('current').get()).data() || {}; } catch (e) { console.error(e); }
    const session = cur.session || getCurrentSession(), term = cur.term || 'Term 1';
    const y = Number(session.slice(0, 4)), i = TERMS.indexOf(term);
    $('fxSession').value = session;
    $('fxTerm').value = term;
    $('fxPrevSession').value = i > 0 ? session : `${y - 1}/${y}`;
    $('fxPrevTerm').value = i > 0 ? TERMS[i - 1] : 'Term 3';
  }

  async function preview() {
    clear();
    const cls = $('fxClass').value, idx = CLASSES.indexOf(cls);
    const now = { className: cls, session: sess($('fxSession').value), term: $('fxTerm').value };
    const prev = idx > 0 ? { className: CLASSES[idx - 1], session: sess($('fxPrevSession').value), term: $('fxPrevTerm').value } : null;
    const students = allStudents.filter(s => s.currentClass === cls);
    $('fxBody').textContent = 'Checking…';
    try {
      for (const s of students) {
        const snap = await db.collection('results').where('studentId', '==', s.id).get();
        const wanted = new Map([[now, []], [prev, []]]), taken = new Set(), rows = [];
        snap.docs.forEach(d => {
          const r = { id: d.id, ...d.data() };
          const same = t => t && r.className === t.className && sess(r.session) === t.session && r.term === t.term;
          if (same(now)) return taken.add(now);
          if (same(prev)) return taken.add(prev);
          const slot = [now, prev].find(t => t && sess(r.session) === t.session &&
            (!prev || now.session !== prev.session || r.term === t.term));
          if (slot) wanted.get(slot).push(r);
          else rows.push({ r, note: 'Needs manual fix' });
        });
        for (const [to, list] of wanted) for (const r of list) {
          const toId = resultDocId(s.id, to.className, to.session, to.term);
          let clash = taken.has(to) || list.length > 1;
          if (!clash && toId !== r.id) clash = (await db.collection('results').doc(toId).get()).exists;
          rows.push(clash ? { r, note: 'Conflict: that slot has another result' } : { r, to, toId });
        }
        if (rows.length) plan.push({ s, rows, cls });
      }
    } catch (e) { console.error(e); clear(); $('fxBody').textContent = 'Preview failed: ' + e.message; return; }

    const crosses = x => isNurseryOrLowerPrimary(x.r.className) !== isNurseryOrLowerPrimary(x.to.className);
    $('fxBody').innerHTML = !plan.length ? `Nothing to fix in ${esc(cls)}.` : plan.map((p, i) => {
      const can = p.rows.some(x => x.to);
      return `<div style="border-bottom:1px solid var(--border);padding:8px 0">
        <label><input type="checkbox" data-i="${i}" ${can ? 'checked' : 'disabled'}> <strong>${esc(p.s.fullName)}</strong></label>` +
        p.rows.map(x => `<div style="margin-left:22px;font-size:.88rem">${esc(show(x.r))} ${x.to
          ? '→ <strong>' + esc(show(x.to)) + '</strong>' + (crosses(x) ? ' <em style="color:var(--danger)">(grading scale changes)</em>' : '')
          : '<em style="color:var(--danger)">' + x.note + '</em>'}</div>`).join('') + '</div>';
    }).join('');
    $('fxActions').style.display = plan.some(p => p.rows.some(x => x.to)) ? 'block' : 'none';
  }

  async function recalc(cohorts) {
    const { frozen } = await recomputeCohorts(cohorts);
    if (frozen.length) alert('Positions not recalculated (relabelled results present):\n' + frozen.join('\n'));
  }

  async function apply() {
    const picked = [...$('fxBody').querySelectorAll('input:checked')].flatMap(c => plan[c.dataset.i].rows.filter(x => x.to));
    if (!picked.length) return showToast('Nothing ticked.', 'error');
    if (!confirm(`Correct ${picked.length} result(s)? You can undo this.`)) return;
    const cls = $('fxClass').value, runId = 'run' + Date.now(), recalculated = $('fxRecalc').checked, cohorts = [];
    $('fxApply').disabled = true;
    try {
      for (let i = 0; i < picked.length; i += 100) {
        const batch = db.batch();
        for (const { r, to, toId } of picked.slice(i, i + 100)) {
          const { id, ...before } = r;
          const after = { ...before, ...to, bulkFixRun: runId };
          ['originalClassName', 'gradeScale', 'relabelledAt', 'relabelledBy'].forEach(k => delete after[k]);
          batch.set(db.collection('results').doc(toId), after);
          if (toId !== id) batch.delete(db.collection('results').doc(id));
          // No "at" field on purpose, so "Recent changes" does not list these.
          batch.set(db.collection('result_logs').doc(), {
            kind: 'bulkfix', runId, label: cls,
            from: id, to: toId, before, recalculated, fixedAt: _ts(), by: _adminEmail(), undone: false
          });
          cohorts.push({ className: r.className, session: r.session, term: r.term }, { ...to });
        }
        await batch.commit();
      }
      if (recalculated) await recalc(cohorts);
      showToast(`${picked.length} result(s) corrected.`);
      clear();
    } catch (e) { console.error(e); showToast('Stopped: ' + e.message + '. Use Undo, then preview again.', 'error'); }
    $('fxApply').disabled = false;
    loadRuns();
  }

  async function loadRuns() {
    if (currentRole !== 'headteacher') return;
    const snap = await db.collection('result_logs').where('kind', '==', 'bulkfix').get();
    const runs = new Map();
    snap.docs.forEach(d => {
      const l = d.data();
      if (l.undone) return;
      if (!runs.has(l.runId)) runs.set(l.runId, []);
      runs.get(l.runId).push({ ref: d.ref, ...l });
    });
    const box = $('fxRuns');
    box.innerHTML = runs.size ? '' : 'No runs to undo.';
    [...runs].sort((a, b) => b[0].localeCompare(a[0])).forEach(([id, list]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-outline btn-sm';
      b.style.margin = '0 8px 8px 0';
      b.textContent = `Undo ${list[0].label}: ${list.length} result(s), ${new Date(Number(id.slice(3))).toLocaleString('en-GB')}`;
      b.onclick = () => undo(id, list, b);
      box.appendChild(b);
    });
  }

  async function undo(runId, list, btn) {
    if (!confirm('Put these results back exactly as they were? Any edited since will be left alone.')) return;
    btn.disabled = true;
    let done = 0, skipped = 0;
    const cohorts = [];
    try {
      for (const l of list) {
        const now = await db.collection('results').doc(l.to).get();
        const oldTaken = l.from !== l.to && (await db.collection('results').doc(l.from).get()).exists;
        if (!now.exists || now.data().bulkFixRun !== runId || oldTaken) { skipped++; continue; }
        const batch = db.batch();
        if (l.from !== l.to) batch.delete(now.ref);
        batch.set(db.collection('results').doc(l.from), l.before);
        batch.update(l.ref, { undone: true });
        await batch.commit();
        cohorts.push(l.before, now.data());
        done++;
      }
      if (list[0].recalculated && cohorts.length) await recalc(cohorts);
      showToast(`${done} restored, ${skipped} skipped.`);
    } catch (e) { console.error(e); showToast('Undo failed: ' + e.message, 'error'); }
    loadRuns();
  }

  // ── Sideways tool menu: one tool on screen at a time ──
  let chosen = 0;
  function buildMenu() {
    const panel = $('tab-termfix');
    const style = document.createElement('style');
    style.textContent = '.tt-hide{display:none!important}' +
      '#ttBar{display:flex;gap:8px;overflow-x:auto;padding-bottom:10px;margin-bottom:14px}' +
      '#ttBar button{flex:0 0 auto;white-space:nowrap}';
    document.head.appendChild(style);
    const bar = document.createElement('div');
    bar.id = 'ttBar';
    panel.querySelector('.page-title').after(bar);

    function draw() {
      const groups = [];
      [...panel.children].forEach(el => {
        if (el === bar || el.classList.contains('page-title')) return;
        const h = el.id !== 'tfPreviewCard' && el.classList.contains('card') && el.querySelector('h3');
        if (h) groups.push({ name: h.textContent.replace(/\(.*?\)/g, '').trim(), els: [el] });
        else if (groups.length) groups[groups.length - 1].els.push(el);
      });
      bar.innerHTML = '';
      groups.forEach((g, i) => {
        g.els.forEach(el => el.classList.toggle('tt-hide', i !== chosen));
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn-sm ' + (i === chosen ? 'btn-primary' : 'btn-outline');
        b.textContent = g.name;
        b.onclick = () => { const x = bar.scrollLeft; chosen = i; draw(); bar.scrollLeft = x; };
        bar.appendChild(b);
      });
    }
    draw();
    new MutationObserver(draw).observe(panel, { childList: true });
  }

  buildCard();
  buildMenu();
  // Load the defaults and past runs once the head teacher is signed in.
  const timer = setInterval(() => {
    if (typeof currentRole === 'undefined' || !currentRole) return;
    clearInterval(timer);
    if (currentRole === 'headteacher' && $('fxClass')) { defaults(); loadRuns().catch(console.error); }
  }, 500);
})();
