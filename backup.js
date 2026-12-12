// Head teacher backup. Reads only: nothing here writes to the database.
(function () {
  const CORE = ['students','results','subjects','schemes','announcements','lesson_notes'];
  const EXTRA = ['settings','student_keys','id_counters','trash','result_logs','promotion_logs'];
  const KEY = 'dgsLastBackup';
  const today = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`; };

  async function readAll(names) {
    const data = {}, missed = [];
    for (const n of names) {
      try {
        const snap = await db.collection(n).get({ source: 'server' });
        data[n] = snap.docs.map(d => ({ id: d.id, data: d.data() }));
      } catch (e) {
        if (CORE.includes(n)) throw new Error(`Could not read ${n}. No file was saved.`);
        missed.push(n);
      }
    }
    return { data, missed };
  }

  function save(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  function cell(v) {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }

  async function full() {
    const { data, missed } = await readAll([...CORE, ...EXTRA]);
    save(`dgs-backup-${today()}.json`, JSON.stringify({ school: 'Divine Grace School', madeAt: new Date().toISOString(), skipped: missed, collections: data }), 'application/json');
    try { localStorage.setItem(KEY, today()); } catch (e) {}
    return `Saved ${data.students.length} students and ${data.results.length} results.` + (missed.length ? ` Not included: ${missed.join(', ')}.` : '');
  }

  async function sheet() {
    const { data } = await readAll(['students','results']);
    const names = Object.fromEntries(data.students.map(s => [s.id, s.data.fullName]));
    const rows = [['Session','Term','Class','Student ID','Name','Subject','CA1','CA2','Exam','Total','Average','Status']];
    for (const { data: r } of data.results)
      for (const [subject, m] of Object.entries(r.scores || {}))
        rows.push([r.session, r.term, r.className, r.studentId, names[r.studentId], subject, m.ca1, m.ca2, m.exam, m.total, r.average, r.passFail]);
    save(`dgs-results-${today()}.csv`, '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
    return `Saved ${rows.length - 1} result rows.`;
  }

  function show() {
    const bar = document.querySelector('.admin-topbar');
    if (!bar) return;
    const box = document.createElement('div');
    box.className = 'card';
    box.style.cssText = 'padding:14px 16px;margin-bottom:18px';
    box.innerHTML = '<strong>Backup</strong><div id="bkStatus" style="margin:4px 0 10px;color:var(--text-muted)"></div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:8px"><button type="button" class="btn btn-primary btn-sm">Download backup</button>' +
      '<button type="button" class="btn btn-outline btn-sm">Results for Excel</button></div>';
    bar.after(box);
    const status = box.querySelector('#bkStatus'), buttons = box.querySelectorAll('button');
    let last = null; try { last = localStorage.getItem(KEY); } catch (e) {}
    status.textContent = last ? `Last backup on this device: ${last}` : 'No backup made on this device yet.';
    [full, sheet].forEach((job, i) => buttons[i].onclick = async () => {
      buttons.forEach(b => b.disabled = true);
      status.textContent = 'Preparing the file...';
      try { status.textContent = await job(); }
      catch (e) { status.textContent = e.message; }
      buttons.forEach(b => b.disabled = false);
    });
  }

  // Wait for admin.html to work out who is signed in.
  const timer = setInterval(() => {
    if (typeof currentRole === 'undefined' || !currentRole) return;
    clearInterval(timer);
    if (currentRole === 'headteacher') show();
  }, 500);
})();
