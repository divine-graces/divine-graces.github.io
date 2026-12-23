// Head teacher Admin Tools: upload a class's scores from a spreadsheet (Basic 4-9).
// Load before tools-menu.js in admin.html. To remove, delete its <script> line.
(function () {
  const $ = id => document.getElementById(id);
  const esc = v => escapeHtml(String(v == null ? '' : v));
  const norm = v => String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9]/g, '');
  const nameKey = v => String(v || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).sort().join(' ');
  const stable = o => JSON.stringify(o, (k, v) => v && v.constructor === Object ? Object.fromEntries(Object.entries(v).sort()) : v);
  const EXTRA = { principalsname: 'principalName', principalsremark: 'principalRemark', teachersname: 'teacherName',
    teachersremark: 'teacherRemark', age: 'ageAtEndOfTerm', numberofschooldays: 'schoolDays', daysinattendance: 'daysAttended' };
  const NUMERIC = ['ageAtEndOfTerm', 'schoolDays', 'daysAttended'];
  let data = null, fileName = '';
  // Different spellings of the same subject. A class's own spelling is always the one saved.
  const SAME = [['maths', 'mathematics', 'math'], ['english', 'englishlanguage', 'englishstudies'],
    ['phe', 'physicalandhealtheducation', 'physicalhealtheducation'], ['ict', 'computer', 'computerstudies', 'computerscience'],
    ['crs', 'crk', 'christianreligiousstudies', 'christianreligiousknowledge'],
    ['cca', 'culturalandcreativearts', 'culturalandcreativeart', 'culturalcreativearts', 'culturalcreativeart'],
    ['basictech', 'basictechnology'], ['agric', 'agricscience', 'agriculturalscience'],
    ['homeeconomics', 'homeecons', 'homeec'], ['civic', 'civiceducation'], ['business', 'businessstudies'],
    ['literature', 'literatureinenglish'], ['spelling', 'spellings'], ['handwriting', 'handwritting'],
    ['vocationalstudies', 'vocationalaptitude', 'vocationalstudiesaptitude', 'vocationalaptitudevocationalstudies'],
    ['verbalreasoning', 'verbal'], ['quantitativereasoning', 'quantitative']];
  const ADD = '+add:';
  function matchSubject(name, list) {
    const exact = list.find(x => norm(x) === norm(name));
    if (exact) return exact;
    const group = SAME.find(g => g.includes(norm(name))) || [];
    const hits = list.filter(x => group.includes(norm(x)));
    return hits.length === 1 ? hits[0] : '';
  }

  // Reads rows (arrays) laid out as: subject names over CA 1 / CA 2 / Exam / Total.
  function parse(rows) {
    const h = rows.findIndex(r => r.some(c => norm(c) === 'ca1'));
    if (h < 1) throw new Error('No "CA 1" heading row found.');
    const top = rows[h - 1], sub = rows[h];
    let nameCol = -1, idCol = -1; const subjects = [], extras = [], assumed = [], unread = [];
    for (let c = 0; c < Math.max(top.length, sub.length); c++) {
      const t = norm(top[c]);
      if (t === 'studentname' || t === 'name') nameCol = c;
      else if (t === 'studentid' || t === 'id') idCol = c;
      else if (EXTRA[t]) extras.push({ col: c, field: EXTRA[t] });
      const name = String(top[c] || '').trim();
      // A subject heading over four empty sub-headings: read it as CA 1, CA 2, Exam, Total and say so.
      const bare = name && !EXTRA[t] && !['sn', 'studentname', 'name', 'studentid', 'id', 'average', 'total', 'position'].includes(t) &&
        [0, 1, 2, 3].every(k => !norm(sub[c + k])) && [1, 2, 3].every(k => !norm(top[c + k]));
      if (norm(sub[c]) === 'ca1') {
        if (norm(sub[c + 1]) !== 'ca2' || norm(sub[c + 2]) !== 'exam') throw new Error('Expected CA 1, CA 2, Exam under ' + name);
        subjects.push({ name, col: c });
      } else if (bare) {
        subjects.push({ name, col: c });
        assumed.push(name);
      } else if (name && !EXTRA[t] && !['sn', 'studentname', 'name', 'studentid', 'id', 'average', 'total', 'position'].includes(t)) {
        unread.push(name);
      }
    }
    if (nameCol < 0 && idCol < 0) throw new Error('No Student Name or Student ID column.');
    const students = rows.slice(h + 1).map(r => ({ r, name: String(r[nameCol] || '').trim(), id: String(r[idCol] || '').trim() }))
      .filter(s => s.name || s.id);
    return { subjects, extras, students, assumed, unread };
  }

  function card() {
    const tab = $('tab-termfix');
    if (!tab) return;
    const field = (label, html) => `<div class="form-group" style="margin:0"><label class="form-label">${label}</label>${html}</div>`;
    const classes = CLASSES.filter(c => !isNurseryOrLowerPrimary(c)).map(c => `<option>${c}</option>`).join('');
    const box = document.createElement('div');
    box.className = 'card';
    box.style.marginBottom = '18px';
    box.innerHTML = '<div class="card-header"><h3>Upload Scores</h3></div><div class="card-body">' +
      '<p>Preview first. Nothing is saved until you Apply.</p><div style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end">' +
      field('Class', `<select class="form-control" id="buClass">${classes}</select>`) +
      field('Session', '<input class="form-control" id="buSession">') +
      field('Term', '<select class="form-control" id="buTerm"><option>Term 1</option><option>Term 2</option><option>Term 3</option></select>') +
      field('Spreadsheet', '<input type="file" class="form-control" id="buFile" accept=".xlsx,.csv">') +
      '</div><div id="buBody" style="margin-top:14px"></div></div>';
    tab.appendChild(box);
    $('buSession').value = getCurrentSession();
    db.collection('settings').doc('current').get().then(s => {
      const c = s.data() || {};
      if (c.session) $('buSession').value = c.session;
      if (c.term) $('buTerm').value = c.term;
    }).catch(console.error);
    $('buClass').onchange = () => data && preview();
    $('buFile').onchange = read;
  }

  async function read(e) {
    const file = e.target.files[0];
    data = null; $('buBody').textContent = '';
    if (!file) return;
    try {
      if (!window.XLSX) await new Promise((ok, fail) => {
        const s = document.createElement('script');
        s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
        s.onload = ok; s.onerror = () => fail(new Error('Could not load the spreadsheet reader.'));
        document.head.appendChild(s);
      });
      const wb = XLSX.read(await file.arrayBuffer());
      data = parse(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' }));
      fileName = file.name;
      await preview();
    } catch (err) { console.error(err); $('buBody').textContent = err.message; }
  }

  async function preview() {
    const cls = $('buClass').value;
    invalidateSubjectsCache(cls);
    const list = await getSubjectsForClass(cls);
    const pupils = allStudents.filter(s => s.currentClass === cls);
    const options = (items, sel) => '<option value="">- skip -</option>' +
      items.map(([v, t]) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(t)}</option>`).join('');
    const subjectRows = data.subjects.map((s, i) => {
      const hit = matchSubject(s.name, list);
      const add = hit ? '' : `<option value="${esc(ADD + s.name)}">+ Add to ${esc(cls)}</option>`;
      return `<tr><td>${esc(s.name)}${hit ? '' : '<div style="color:var(--danger);font-size:.75rem">Not in this class\'s subjects</div>'}</td>` +
        `<td><select class="form-control" data-sub="${i}">${options(list.map(x => [x, x]), hit)}${add}</select></td></tr>`;
    }).join('');
    const studentRows = data.students.map((s, i) => {
      const hits = pupils.filter(p => s.id ? p.id === s.id : nameKey(p.fullName) === nameKey(s.name));
      const bad = [];
      data.subjects.forEach(sub => {
        const v = [0, 1, 2].map(k => s.r[sub.col + k]);
        if (v.every(x => x === '')) return;
        if (!valid(v)) bad.push(`${sub.name}: ${v.join('/')} not allowed, will be skipped`);
        else if (v.includes('')) bad.push(`${sub.name}: a blank counts as 0`);
      });
      return `<tr><td>${esc(s.name || s.id)}${bad.length ? `<div style="color:var(--danger);font-size:.75rem">${bad.map(esc).join('<br>')}</div>` : ''}</td>` +
        `<td><select class="form-control" data-stu="${i}">${options(pupils.map(p => [p.id, `${p.fullName} (${p.id})`]), hits.length === 1 ? hits[0].id : '')}</select></td></tr>`;
    }).join('');
    const table = (a, b, rows) => `<div class="table-wrapper"><table><thead><tr><th>${a}</th><th>${b}</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    const warn = (label, names) => names.length ? `<p style="color:var(--danger)">${label}: ${names.map(esc).join(', ')}</p>` : '';
    $('buBody').innerHTML = warn('No CA/Exam headings, so read as CA 1, CA 2, Exam in that order. Check these', data.assumed) +
      warn('Columns NOT read', data.unread) + '<h4>Subjects</h4>' + table('In sheet', 'In portal', subjectRows) +
      '<h4 style="margin-top:14px">Students</h4>' + table('In sheet', 'In portal', studentRows) +
      '<button type="button" class="btn btn-primary" id="buApply" style="margin-top:12px">Apply</button>';
    $('buApply').onclick = apply;
  }

  const valid = v => v.every((x, k) => { const n = Number(x || 0); return n >= 0 && n <= [20, 20, 60][k]; });

  async function apply() {
    const cls = $('buClass').value, term = $('buTerm').value;
    const session = normaliseSession($('buSession').value.trim());
    if (!/^\d{4}\/\d{4}$/.test(session)) return showToast('Enter the session e.g. 2026/2027.', 'error');
    const chosen = [...document.querySelectorAll('[data-sub]')].map(el => el.value);
    const used = chosen.filter(Boolean);
    const adding = used.filter(v => v.startsWith(ADD)).map(v => v.slice(ADD.length));
    const skipped = data.subjects.filter((s, i) => !chosen[i]).map(s => s.name);
    chosen.forEach((v, i) => { if (v.startsWith(ADD)) chosen[i] = v.slice(ADD.length); });
    if (new Set(used).size !== used.length) return showToast('Two sheet columns point to the same subject.', 'error');
    const picks = [...document.querySelectorAll('[data-stu]')].map((el, i) => [data.students[i], el.value]).filter(p => p[1]);
    if (new Set(picks.map(p => p[1])).size !== picks.length) return showToast('A student is picked twice.', 'error');
    if (!picks.length || !used.length) return showToast('Nothing to upload.', 'error');

    $('buApply').disabled = true;
    showLoading('loadingOverlay', true);
    try {
      const writes = [];
      for (const [s, studentId] of picks) {
        const scores = {};
        data.subjects.forEach((sub, i) => {
          const v = [0, 1, 2].map(k => s.r[sub.col + k]);
          if (!chosen[i] || v.every(x => x === '') || !valid(v)) return;
          const [ca1, ca2, exam] = v.map(x => Number(x || 0));
          scores[chosen[i]] = { ca1, ca2, exam, total: computeTotal(ca1, ca2, exam) };
        });
        if (!Object.keys(scores).length) continue;
        const id = resultDocId(studentId, cls, session, term);
        const snap = await db.collection('results').doc(id).get();
        const before = snap.exists ? snap.data() : null;
        const doc = { studentId, className: cls, term, session, scores };
        data.extras.forEach(x => {
          const raw = s.r[x.col];
          if (raw !== '') doc[x.field] = NUMERIC.includes(x.field) ? Number(raw) || 0 : String(raw).trim();
        });
        writes.push({ id, before, doc });
      }
      const over = writes.filter(w => w.before).length;
      const note = (adding.length ? `\nNew subjects for ${cls}: ${adding.join(', ')}.` : '') +
        (skipped.length ? `\nNOT uploading: ${skipped.join(', ')}.` : '');
      if (!writes.length || !confirm(`Save ${writes.length} result(s) for ${cls}, ${session} ${term}?\n${over} already exist and will be updated.${note}`)) return;

      const log = db.collection('result_logs').doc();
      const batch = db.batch();
      for (const w of writes) {
        if (w.before) await archiveBeforeOverwrite(w.id, { ...w.before, ...w.doc, scores: { ...w.before.scores, ...w.doc.scores } });
        batch.set(db.collection('results').doc(w.id), { ...w.doc, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
      }
      batch.set(log, {
        kind: 'bulkimport', at: firebase.firestore.FieldValue.serverTimestamp(), by: auth.currentUser.email || '',
        count: writes.length, mode: 'move', srcName: `Spreadsheet ${fileName}`, dstName: `${cls}, ${session} ${term}`,
        cls, term, session, pairs: [],
        items: writes.map(w => ({ id: w.id, before: w.before, written: w.doc }))
      });
      if (adding.length) {
        invalidateSubjectsCache(cls);
        const current = await getSubjectsForClass(cls);
        batch.set(db.collection('subjects').doc(cls), { subjects: [...new Set([...current, ...adding])].sort() }, { merge: true });
      }
      await batch.commit();
      invalidateSubjectsCache(cls);
      await recomputeClassStats(cls, term, session);
      showToast(`${writes.length} result(s) uploaded.`);
      data = null; $('buFile').value = '';
      $('buBody').textContent = 'Done. To undo, open Recent changes.';
    } catch (e) { console.error(e); showToast('Upload failed: ' + e.message, 'error'); }
    finally { showLoading('loadingOverlay', false); if ($('buApply')) $('buApply').disabled = false; }
  }

  function unmerge(current, before, written) {
    const next = { ...current, scores: { ...current.scores } };
    Object.keys(written.scores).forEach(k => {
      if (before?.scores?.[k]) next.scores[k] = before.scores[k]; else delete next.scores[k];
    });
    Object.values(EXTRA).forEach(f => {
      if (!(f in written) || stable(current[f]) !== stable(written[f])) return;
      if (before && f in before) next[f] = before[f]; else delete next[f];
    });
    const has = v => v && (typeof v === 'object' ? Object.keys(v).length > 0 : true);
    const empty = !has(next.scores) && ![...Object.values(EXTRA), 'traits', 'activities'].some(f => has(next[f]));
    return !before && empty ? null : next;
  }

  // Lets the existing "Recent changes" Undo button reverse an upload.
  const originalRevert = window.revertResultLog;
  window.revertResultLog = async function (log) {
    if (log.kind !== 'bulkimport') return originalRevert(log);
    let restored = 0, skipped = 0;
    for (const it of log.items) {
      const ref = db.collection('results').doc(it.id);
      const snap = await ref.get();
      const now = snap.exists ? snap.data().scores || {} : null;
      if (!now || Object.keys(it.written.scores).some(k => stable(now[k]) !== stable(it.written.scores[k]))) { skipped++; continue; }
      // Reverse only what the upload wrote, so anything entered afterwards stays.
      const next = unmerge(snap.data(), it.before, it.written);
      if (next) await ref.set(next); else await ref.delete();
      restored++;
    }
    await recomputeClassStats(log.cls, log.term, log.session);
    return { restored, skipped };
  };

  window._bulkParse = parse;
  window._bulkUnmerge = unmerge;
  window._bulkMatch = matchSubject;
  card();
})();

// Admin Tools: copyable list of names, IDs and PINs for one class.
(function () {
  const tab = document.getElementById('tab-termfix');
  if (!tab) return;
  const box = document.createElement('div');
  box.className = 'card';
  box.style.marginBottom = '18px';
  box.innerHTML = '<div class="card-header"><h3>Login Details</h3></div><div class="card-body">' +
    `<select class="form-control" id="ldClass"><option value="">Select class</option>${CLASSES.map(c => `<option>${c}</option>`).join('')}</select>` +
    '<textarea class="form-control" id="ldText" rows="12" readonly style="margin:10px 0"></textarea>' +
    '<button type="button" class="btn btn-primary" id="ldCopy">Copy all</button></div>';
  tab.appendChild(box);
  const select = box.querySelector('#ldClass'), text = box.querySelector('#ldText');
  select.onchange = () => {
    const list = allStudents.filter(s => s.currentClass === select.value)
      .sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
    text.value = list.map(s => `Name: ${s.fullName || ''} ID: ${s.id} PIN: ${s.pin || '-'}`).join('\n');
    if (select.value && !list.length) text.value = 'No students in this class.';
  };
  box.querySelector('#ldCopy').onclick = async () => {
    if (!text.value) return showToast('Select a class first.', 'error');
    try { await navigator.clipboard.writeText(text.value); showToast('Copied.'); }
    catch (e) { text.select(); showToast('Press and hold the list to copy.', 'error'); }
  };
})();
