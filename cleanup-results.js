// TEMPORARY head-teacher tool: find students with too many results, bin the wrong
// ones, and fix the class of the others. Adds one card to Admin Tools.
// To remove it: delete the line that loads cleanup-results.js at the bottom of admin.html.
// Uses the same helpers as the other Admin Tools (bin, relabel, undo log), so
// nothing is ever hard-deleted and class changes can be undone from "Recent changes".
(function () {
  let groups = [];   // [{ id, name, rows: [{ r, dup }] }]

  function build() {
    const logCard = _$('resultLogs') && _$('resultLogs').closest('.card');
    if (!logCard || _$('cuCard')) return;
    const box = document.createElement('div');
    box.className = 'card';
    box.id = 'cuCard';
    box.style.cssText = 'margin-bottom:18px;border-left:4px solid var(--danger);';
    box.innerHTML =
      '<div class="card-header"><h3>Students With Too Many Results (temporary)</h3></div>' +
      '<div class="card-body">' +
      '<p style="font-size:.88rem;color:var(--text-muted);margin-bottom:14px;">' +
      'Lists every student who has more than the number of results you enter. For each result you can tick <strong>Bin</strong> to remove it ' +
      '(it goes to the Bin and can be restored) or pick a different class to show it under (it then shows <em>(formerly ...)</em>, ' +
      'and keeps its scores, positions and grading scale). A result is never overwritten: if the new class, session and term already has a result, it is skipped.</p>' +
      '<div style="display:flex;gap:14px;align-items:flex-end;flex-wrap:wrap;margin-bottom:10px;">' +
      '<div class="form-group" style="margin:0;"><label class="form-label">More than this many results</label>' +
      '<input type="number" min="0" class="form-control" id="cuMax" value="2" style="width:120px;"/></div>' +
      '<label style="font-size:.85rem;padding-bottom:10px;"><input type="checkbox" id="cuDupOnly"/> Only students with the same session and term twice</label>' +
      '<button class="btn btn-accent" id="cuScanBtn" type="button">Scan</button></div>' +
      '<div id="cuBody" style="margin-top:8px;"></div>' +
      '<div id="cuActions" style="display:none;margin-top:14px;gap:12px;flex-wrap:wrap;align-items:center;">' +
      '<button class="btn btn-danger" id="cuApplyBtn" type="button">Apply ticked bins and class changes</button>' +
      '<label style="font-size:.82rem;"><input type="checkbox" id="cuRecalc" checked/> Recalculate class positions afterwards</label></div>' +
      '</div>';
    logCard.before(box);
    _$('cuScanBtn').onclick = scan;
    _$('cuApplyBtn').onclick = apply;
  }

  const nameOf = id => (allStudents.find(s => s.id === id) || {}).fullName || '';

  async function scan() {
    if (currentRole !== 'headteacher') return;
    const max = Math.max(0, parseInt(_$('cuMax').value, 10));
    if (isNaN(max)) return showToast('Enter a number.', 'error');
    const dupOnly = _$('cuDupOnly').checked;
    const body = _$('cuBody'), btn = _$('cuScanBtn');
    _$('cuActions').style.display = 'none';
    body.textContent = 'Loading every result…';
    btn.disabled = true;
    try {
      const snap = await db.collection('results').get();
      const by = new Map();
      snap.docs.forEach(d => {
        const r = { id: d.id, ...d.data() };
        if (!by.has(r.studentId)) by.set(r.studentId, []);
        by.get(r.studentId).push(r);
      });
      groups = [];
      by.forEach((list, id) => {
        if (list.length <= max) return;
        const seen = {};
        list.forEach(r => { const k = r.session + '|' + r.term; seen[k] = (seen[k] || 0) + 1; });
        const rows = list
          .sort((a, b) => (a.session || '').localeCompare(b.session || '') || (a.term || '').localeCompare(b.term || '') || (a.className || '').localeCompare(b.className || ''))
          .map(r => ({ r, dup: seen[r.session + '|' + r.term] > 1 }));
        const hasDup = rows.some(x => x.dup);
        if (dupOnly && !hasDup) return;
        groups.push({ id, name: nameOf(id), hasDup, rows });
      });
      groups.sort((a, b) => (b.hasDup - a.hasDup) || (a.name || a.id).localeCompare(b.name || b.id));
      render(snap.size, max);
    } catch (e) {
      console.error(e);
      body.innerHTML = '<span style="color:var(--danger);">Could not load: ' + escapeHtml(e.message) + '</span>';
    } finally { btn.disabled = false; }
  }

  function render(total, max) {
    const body = _$('cuBody');
    if (!groups.length) {
      body.innerHTML = `<p style="color:var(--text-muted);">No student has more than ${max} results (${total} results checked).</p>`;
      return;
    }
    const classOpts = '<option value="">- keep -</option>' + CLASSES.map(c => `<option>${escapeHtml(c)}</option>`).join('');
    const LIMIT = 150;
    body.innerHTML =
      `<p style="font-size:.85rem;margin-bottom:10px;"><strong>${groups.length}</strong> student(s) have more than ${max} results (${total} results checked). ` +
      `Rows in red share a session and term with another result of the same student.` +
      (groups.length > LIMIT ? ` Showing the first ${LIMIT}.` : '') + '</p>' +
      groups.slice(0, LIMIT).map((g, gi) =>
        `<div style="border:1px solid var(--border);border-radius:8px;margin-bottom:12px;overflow:hidden;">
          <div style="background:#e8eef6;padding:8px 14px;font-weight:600;">${escapeHtml(g.name || '(student not found)')}
            <span style="font-weight:400;font-size:.8rem;color:var(--text-muted);"> ${escapeHtml(g.id)} · ${g.rows.length} results</span></div>
          <div class="table-wrapper"><table>
            <thead><tr><th>Bin</th><th>Class</th><th>Session</th><th>Term</th><th>Average</th><th>Show under class</th></tr></thead>
            <tbody>${g.rows.map((x, ri) => {
              const r = x.r;
              return `<tr${x.dup ? ' style="background:#fdecea;"' : ''}>
                <td><input type="checkbox" class="cu-bin" data-g="${gi}" data-r="${ri}"/></td>
                <td>${escapeHtml(r.className)}${r.originalClassName ? ' <span style="color:var(--text-muted);font-size:.75rem;">(formerly ' + escapeHtml(r.originalClassName) + ')</span>' : ''}</td>
                <td>${escapeHtml(r.session)}</td><td>${escapeHtml(r.term)}</td><td>${r.average ?? '-'}%</td>
                <td><select class="form-control cu-cls" data-g="${gi}" data-r="${ri}" style="padding:6px 10px;min-width:140px;">${classOpts}</select></td></tr>`;
            }).join('')}</tbody></table></div></div>`).join('');
    // a binned row cannot also change class
    body.querySelectorAll('.cu-bin').forEach(c => c.addEventListener('change', () => {
      const sel = body.querySelector(`.cu-cls[data-g="${c.dataset.g}"][data-r="${c.dataset.r}"]`);
      if (c.checked) sel.value = '';
      sel.disabled = c.checked;
    }));
    _$('cuActions').style.display = 'flex';
  }

  function collect() {
    const bins = [], changes = [];
    groups.forEach((g, gi) => g.rows.forEach((x, ri) => {
      const bin = document.querySelector(`.cu-bin[data-g="${gi}"][data-r="${ri}"]`);
      const sel = document.querySelector(`.cu-cls[data-g="${gi}"][data-r="${ri}"]`);
      if (!bin || !sel) return;                       // student beyond the display limit
      if (bin.checked) bins.push({ r: x.r, name: g.name });
      else if (sel.value && sel.value !== x.r.className) changes.push({ r: x.r, name: g.name, to: sel.value });
    }));
    return { bins, changes };
  }

  async function apply() {
    if (currentRole !== 'headteacher') return;
    const { bins, changes } = collect();
    if (!bins.length && !changes.length) return showToast('Nothing ticked or changed.', 'error');
    const line = (r, name) => `${name || r.studentId} · ${r.className} · ${r.session} · ${r.term}`;
    const msg = (bins.length ? `MOVE TO THE BIN (${bins.length}):\n` + bins.map(b => line(b.r, b.name)).join('\n') + '\n\n' : '') +
      (changes.length ? `CHANGE CLASS (${changes.length}):\n` + changes.map(c => line(c.r, c.name) + ' → ' + c.to).join('\n') + '\n\n' : '') +
      'Bins can be restored from the Bin. Class changes can be undone from "Recent changes". Continue?';
    if (!confirm(msg)) return;

    const btn = _$('cuApplyBtn'); btn.disabled = true;
    const cohorts = [], problems = [];
    let binned = 0, moved = 0;
    try {
      // 1. Bin first, so a slot freed by a binned duplicate can be used by a class change.
      if (bins.length) {
        binned = await moveToBin(bins.map(b => resultBinItem(b.r, b.name)), { isHead: true, reason: 'duplicate results cleanup' });
        bins.forEach(b => cohorts.push({ className: b.r.className, session: b.r.session, term: b.r.term }));
      }
      // 2. Class changes (same relabel mechanism as Class Name Correction).
      if (changes.length) {
        const by = _adminEmail(), seen = new Set(), moves = [];
        for (const c of changes) {
          const toId = resultDocId(c.r.studentId, c.to, c.r.session, c.r.term);
          if (seen.has(toId)) { problems.push(`${line(c.r, c.name)}: two results were sent to the same class, session and term`); continue; }
          seen.add(toId);
          moves.push({ fromId: c.r.id, toId, data: relabelData(c.r, c.to, by), deleteOld: true,
            hadMeta: !!c.r.originalClassName, fromClass: c.r.className, toClass: c.to, label: line(c.r, c.name) });
        }
        const { ok, skipped } = await splitFreeTargets(moves);
        skipped.forEach(m => problems.push(`${m.label}: that class, session and term already has a result`));
        if (ok.length) {
          await commitResultMoves(ok);
          moved = ok.length;
          // one log per from→to pair, so each can be undone with the existing Undo button
          const logs = new Map();
          ok.forEach(m => { const k = m.fromClass + '>' + m.toClass; if (!logs.has(k)) logs.set(k, []); logs.get(k).push(m); });
          for (const list of logs.values()) {
            await db.collection('result_logs').add({
              kind: 'relabel', fromClass: list[0].fromClass, toClass: list[0].toClass, session: 'all',
              pairs: list.map(m => ({ from: m.fromId, to: m.toId, hadMeta: m.hadMeta })),
              count: list.length, by, at: _ts(), undone: false
            });
          }
          ok.forEach(m => { const r = changes.find(c => c.r.id === m.fromId).r; cohorts.push({ className: r.className, session: r.session, term: r.term }); });
        }
      }
      let extra = '';
      if (_$('cuRecalc').checked && cohorts.length) {
        const { done, frozen } = await recomputeCohorts(cohorts);
        extra = ` Positions recalculated for ${done.length} class-term(s).` + (frozen.length ? ` ${frozen.length} left alone (relabelled results keep their original figures).` : '');
      }
      showToast(`${binned} binned, ${moved} class change(s).` + extra, problems.length ? 'warning' : 'success');
      if (problems.length) alert('Not changed:\n\n' + problems.join('\n'));
      await scan();
      loadResultLogs();
    } catch (e) {
      console.error(e);
      showToast('Failed: ' + e.message, 'error');
    } finally { btn.disabled = false; }
  }

  build();
})();
