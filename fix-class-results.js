// TEMPORARY head-teacher tool: fix one class's students so each has at most two results:
//   current  = their class now,      current session,  current term   (e.g. Basic 4, 2026/2027, Term 1)
//   previous = the class below it,   previous session, previous term  (e.g. Basic 3, 2025/2026, Term 3)
// Any other result is corrected to fit one of those two slots (decided by its SESSION).
// Shows a preview first. Nothing changes until you click Apply. Every run can be undone
// from "Recent changes" (this tool's Undo list below uses the same log).
// To remove it: delete the line that loads fix-class-results.js at the bottom of admin.html.
(function () {
  let plan = [];       // [{ sid, name, items: [{ r, tClass, tTerm, state, note }] }]
  let lastCfg = null;

  function opts(list, chosen) { return list.map(v => `<option${v === chosen ? ' selected' : ''}>${escapeHtml(v)}</option>`).join(''); }

  function build() {
    const logCard = _$('resultLogs') && _$('resultLogs').closest('.card');
    if (!logCard || _$('fxCard')) return;
    const cur = getCurrentSession();
    const m = cur.match(/(\d{4})\/(\d{4})/);
    const prev = m ? `${+m[1] - 1}/${+m[2] - 1}` : '';
    const box = document.createElement('div');
    box.className = 'card';
    box.id = 'fxCard';
    box.style.cssText = 'margin-bottom:18px;border-left:4px solid #2d7a4f;';
    box.innerHTML =
      '<div class="card-header"><h3>Fix a Class\'s Results (temporary)</h3></div><div class="card-body">' +
      '<p style="font-size:.88rem;color:var(--text-muted);margin-bottom:14px;">' +
      'Pick a class. Each student in it should only have two results: the <strong>current</strong> one (this class, current session and term) ' +
      'and the <strong>previous</strong> one (the class below it, previous session and term). A result from the current session is corrected to the current slot and a result from the previous session ' +
      'to the previous slot. Anything else is listed for you to handle by hand. You see a preview first and nothing changes until you apply.</p>' +
      '<div class="two-col"><div class="form-group"><label class="form-label">Class</label>' +
      `<select class="form-control" id="fxClass"><option value="">- Select Class -</option>${opts(CLASSES)}</select></div><div></div></div>` +
      '<div class="two-col"><div class="form-group"><label class="form-label">Current session</label>' +
      `<input type="text" class="form-control" id="fxCurSession" value="${escapeHtml(cur)}"/></div>` +
      `<div class="form-group"><label class="form-label">Current term</label><select class="form-control" id="fxCurTerm">${opts(['Term 1', 'Term 2', 'Term 3'], 'Term 1')}</select></div></div>` +
      '<div class="two-col"><div class="form-group"><label class="form-label">Previous session</label>' +
      `<input type="text" class="form-control" id="fxPrevSession" value="${escapeHtml(prev)}"/></div>` +
      `<div class="form-group"><label class="form-label">Previous term</label><select class="form-control" id="fxPrevTerm">${opts(['Term 1', 'Term 2', 'Term 3'], 'Term 3')}</select></div></div>` +
      '<button class="btn btn-accent" id="fxPreviewBtn" type="button">Preview</button>' +
      '<div id="fxBody" style="margin-top:16px;"></div>' +
      '<div id="fxActions" style="display:none;margin-top:14px;gap:12px;flex-wrap:wrap;align-items:center;">' +
      '<button class="btn btn-danger" id="fxApplyBtn" type="button">Apply ticked corrections</button>' +
      '<label style="font-size:.82rem;"><input type="checkbox" id="fxRecalc" checked/> Recalculate class positions afterwards</label></div>' +
      '<p style="font-size:.78rem;color:var(--text-muted);margin-top:12px;">To go back, open the <strong>Recent changes</strong> tool in the menu above and press <strong>Undo</strong> on the matching line.</p>' +
      '</div>';
    logCard.before(box);
    _$('fxPreviewBtn').onclick = preview;
    _$('fxApplyBtn').onclick = apply;
    // use the saved current session and term when there is one
    db.collection('settings').doc('current').get().then(s => {
      if (!s.exists) return;
      const c = s.data();
      if (c.session) {
        _$('fxCurSession').value = c.session;
        const mm = c.session.match(/(\d{4})\/(\d{4})/);
        if (mm) _$('fxPrevSession').value = `${+mm[1] - 1}/${+mm[2] - 1}`;
      }
      if (c.term) _$('fxCurTerm').value = c.term;
    }).catch(() => {});
  }

  async function preview() {
    if (currentRole !== 'headteacher') return;
    const cls = _$('fxClass').value;
    const curS = normaliseSession(_$('fxCurSession').value.trim());
    const prevS = normaliseSession(_$('fxPrevSession').value.trim());
    const curT = _$('fxCurTerm').value, prevT = _$('fxPrevTerm').value;
    if (!cls) return showToast('Choose a class.', 'error');
    if (!curS || !prevS) return showToast('Enter both sessions.', 'error');
    if (curS === prevS) return showToast('The current and previous session must differ.', 'error');
    _$('fxCurSession').value = curS; _$('fxPrevSession').value = prevS;
    const idx = CLASSES.indexOf(cls);
    const prevCls = idx > 0 ? CLASSES[idx - 1] : null;
    lastCfg = { cls, prevCls, curS, prevS, curT, prevT };

    const body = _$('fxBody'), btn = _$('fxPreviewBtn');
    _$('fxActions').style.display = 'none';
    const students = allStudents.filter(s => s.currentClass === cls)
      .sort((a, b) => (a.fullName || '').localeCompare(b.fullName || ''));
    if (!students.length) { body.innerHTML = '<p style="color:var(--text-muted);">No students are currently in ' + escapeHtml(cls) + '.</p>'; return; }
    body.textContent = 'Loading results…'; btn.disabled = true;
    try {
      const snap = await db.collection('results').get();
      const byStudent = new Map(students.map(s => [s.id, []]));
      snap.docs.forEach(d => { const r = { id: d.id, ...d.data() }; if (byStudent.has(r.studentId)) byStudent.get(r.studentId).push(r); });

      plan = [];
      let okStudents = 0, noResults = 0;
      students.forEach(s => {
        const list = byStudent.get(s.id);
        if (!list.length) { noResults++; return; }
        const items = list.map(r => {
          let tClass = null, tTerm = null, note = '';
          if (r.session === curS) { tClass = cls; tTerm = curT; }
          else if (r.session === prevS) {
            if (prevCls) { tClass = prevCls; tTerm = prevT; }
            else note = `${cls} has no class below it`;
          } else note = `Session ${r.session} is neither ${curS} nor ${prevS}`;
          return { r, tClass, tTerm, state: tClass ? 'pending' : 'manual', note };
        });
        // two results wanting the same slot: do not guess
        const wanted = {};
        items.forEach(it => { if (it.tClass) { const k = it.tClass + '|' + it.r.session + '|' + it.tTerm; (wanted[k] = wanted[k] || []).push(it); } });
        Object.values(wanted).forEach(g => {
          if (g.length > 1) g.forEach(it => { it.state = 'conflict'; it.note = `${g.length} results want ${it.tClass} ${it.tTerm} ${it.r.session}. Bin the wrong one with the cleanup tool first`; });
        });
        items.forEach(it => {
          if (it.state !== 'pending') return;
          if (it.r.className === it.tClass && it.r.term === it.tTerm) it.state = 'ok';
          else {
            it.state = 'fix';
            if (scaleOfClass(it.r.className) !== scaleOfClass(it.tClass)) {
              it.note = `Grading scale changes (${scaleOfClass(it.r.className)} → ${scaleOfClass(it.tClass)}), so its grades may change`;
            }
          }
        });
        items.sort((a, b) => (b.r.session || '').localeCompare(a.r.session || '') || (a.r.term || '').localeCompare(b.r.term || ''));
        if (items.every(it => it.state === 'ok')) { okStudents++; return; }
        plan.push({ sid: s.id, name: s.fullName || s.id, items });
      });
      render(students.length, okStudents, noResults);
    } catch (e) {
      console.error(e);
      body.innerHTML = '<span style="color:var(--danger);">Could not load: ' + escapeHtml(e.message) + '</span>';
    } finally { btn.disabled = false; }
  }

  function render(total, okStudents, noResults) {
    const body = _$('fxBody'), c = lastCfg;
    const all = plan.flatMap(p => p.items);
    const nFix = all.filter(i => i.state === 'fix').length;
    const nHand = all.filter(i => i.state === 'conflict' || i.state === 'manual').length;
    let html = `<p style="font-size:.88rem;margin-bottom:10px;"><strong>${escapeHtml(c.cls)}</strong>: ${total} student(s). ` +
      `${okStudents} already correct, ${noResults} with no results yet, ${plan.length} need attention ` +
      `(${nFix} correction(s) ready, ${nHand} to handle by hand).</p>` +
      `<p style="font-size:.8rem;color:var(--text-muted);margin-bottom:10px;">Slots: <strong>${escapeHtml(c.cls)} · ${escapeHtml(c.curT)} · ${escapeHtml(c.curS)}</strong> and ` +
      (c.prevCls ? `<strong>${escapeHtml(c.prevCls)} · ${escapeHtml(c.prevT)} · ${escapeHtml(c.prevS)}</strong>` : '<em>no previous class</em>') +
      '. A corrected result keeps its scores and positions, but is displayed with the subjects of the class it moves to.</p>';
    if (!plan.length) { body.innerHTML = html + '<p style="color:#2d7a4f;font-weight:600;">Nothing to correct.</p>'; return; }
    html += plan.map((p, pi) =>
      `<div style="border:1px solid var(--border);border-radius:8px;margin-bottom:12px;overflow:hidden;">
        <div style="background:#e8eef6;padding:8px 14px;font-weight:600;display:flex;gap:10px;align-items:center;">
          <input type="checkbox" class="fx-stu" data-p="${pi}" checked title="Tick or untick all of this student's corrections"/>
          <span>${escapeHtml(p.name)} <span style="font-weight:400;font-size:.8rem;color:var(--text-muted);">${escapeHtml(p.sid)}</span></span></div>
        <div class="table-wrapper"><table><thead><tr><th></th><th>Result now</th><th>Will become</th><th>Note</th></tr></thead><tbody>
        ${p.items.map((it, ii) => {
          const r = it.r;
          const now = `${escapeHtml(r.className)}${r.originalClassName ? ' <span style="font-size:.75rem;color:var(--text-muted);">(formerly ' + escapeHtml(r.originalClassName) + ')</span>' : ''} · ${escapeHtml(r.term)} · ${escapeHtml(r.session)} · ${r.average ?? '-'}%`;
          const to = it.state === 'fix' ? `<strong>${escapeHtml(it.tClass)} · ${escapeHtml(it.tTerm)}</strong>`
            : it.state === 'ok' ? '<span style="color:#2d7a4f;">Correct</span>'
            : '<span style="color:var(--danger);font-weight:600;">' + (it.state === 'conflict' ? 'Conflict, left alone' : 'Needs manual fix') + '</span>';
          return `<tr${it.state === 'conflict' || it.state === 'manual' ? ' style="background:#fdecea;"' : ''}>
            <td>${it.state === 'fix' ? `<input type="checkbox" class="fx-row" data-p="${pi}" data-i="${ii}" checked/>` : ''}</td>
            <td>${now}</td><td>${to}</td><td style="font-size:.8rem;color:var(--text-muted);">${escapeHtml(it.note)}</td></tr>`;
        }).join('')}
        </tbody></table></div></div>`).join('');
    body.innerHTML = html;
    body.querySelectorAll('.fx-stu').forEach(c2 => c2.addEventListener('change', () => {
      body.querySelectorAll(`.fx-row[data-p="${c2.dataset.p}"]`).forEach(x => { x.checked = c2.checked; });
    }));
    _$('fxActions').style.display = nFix ? 'flex' : 'none';
  }

  async function apply() {
    if (currentRole !== 'headteacher' || !lastCfg) return;
    const picked = [...document.querySelectorAll('.fx-row:checked')].map(c => {
      const p = plan[+c.dataset.p]; return { p, it: p.items[+c.dataset.i] };
    });
    if (!picked.length) return showToast('Nothing ticked.', 'error');
    const line = ({ p, it }) => `${p.name}: ${it.r.className} ${it.r.term} ${it.r.session} → ${it.tClass} ${it.tTerm}`;
    const shown = picked.slice(0, 40).map(line).join('\n') + (picked.length > 40 ? `\n… and ${picked.length - 40} more` : '');
    if (!confirm(`Correct ${picked.length} result(s) of ${lastCfg.cls}?\n\n${shown}\n\nScores are not changed. You can undo this from "Recent changes".`)) return;

    const btn = _$('fxApplyBtn'); btn.disabled = true;
    try {
      const by = _adminEmail(), seen = new Set(), moves = [], problems = [];
      picked.forEach(x => {
        const r = x.it.r;
        const toId = resultDocId(r.studentId, x.it.tClass, r.session, x.it.tTerm);
        if (seen.has(toId)) { problems.push(line(x) + ': two results were sent to the same place'); return; }
        seen.add(toId);
        const d = stripId(r);
        d.className = x.it.tClass; d.term = x.it.tTerm;
        d.correctedFrom = { className: r.className, term: r.term };
        d.correctedAt = _ts(); d.correctedBy = by;
        moves.push({ fromId: r.id, toId, data: d, deleteOld: true, x, fromClass: r.className, fromTerm: r.term });
      });
      const { ok, skipped } = await splitFreeTargets(moves);
      skipped.forEach(m => problems.push(line(m.x) + ': that slot already has a result'));
      if (ok.length) {
        await commitResultMoves(ok);
        await db.collection('result_logs').add({
          kind: 'classfix', cls: lastCfg.cls,
          pairs: ok.map(m => ({ from: m.fromId, to: m.toId, fromClass: m.fromClass, fromTerm: m.fromTerm })),
          count: ok.length, by, at: _ts(), undone: false
        });
      }
      let extra = '';
      if (ok.length && _$('fxRecalc').checked) {
        const cohorts = [];
        ok.forEach(m => {
          const r = m.x.it.r;
          cohorts.push({ className: r.className, session: r.session, term: r.term });
          cohorts.push({ className: m.x.it.tClass, session: r.session, term: m.x.it.tTerm });
        });
        const { done, frozen } = await recomputeCohorts(cohorts);
        extra = ` Positions recalculated for ${done.length} class-term(s).` + (frozen.length ? ` ${frozen.length} left alone (relabelled results keep their original figures).` : '');
      }
      showToast(`${ok.length} result(s) corrected.` + extra, problems.length ? 'warning' : 'success');
      if (problems.length) alert('Not changed:\n\n' + problems.join('\n'));
      await preview();
      loadResultLogs();
    } catch (e) {
      console.error(e);
      showToast('Failed: ' + e.message, 'error');
    } finally { btn.disabled = false; }
  }

  build();
})();
