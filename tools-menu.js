// Admin Tools menu: a horizontally scrollable bar of buttons, one tool shown at a time.
// It builds itself from the cards found in the Admin Tools tab, so tools that are added
// or removed later (the temporary ones) simply appear in or vanish from the bar.
// To undo it: delete the line that loads tools-menu.js at the bottom of admin.html.
(function () {
  const tab = document.getElementById('tab-termfix');
  if (!tab || tab.dataset.menuBuilt) return;
  tab.dataset.menuBuilt = '1';

  // short names for the bar (the full title is kept as a tooltip)
  const SHORT = [
    [/^Promote/i, 'Promote'],
    [/^Term Correction/i, 'Term fix'],
    [/^Duplicate Students/i, 'Duplicates'],
    [/^Transfer Results/i, 'Transfer'],
    [/^Class Name Correction/i, 'Class names'],
    [/^One Student/i, 'One student'],
    [/^Remove a Term/i, 'Remove term'],
    [/^Students With Too Many/i, 'Too many results'],
    [/^Fix a Class/i, 'Fix a class'],
    [/^Recent changes/i, 'Recent changes']
  ];
  const labelOf = full => { const hit = SHORT.find(([re]) => re.test(full)); return hit ? hit[1] : (full.length > 22 ? full.slice(0, 21) + '…' : full); };

  // group the tab's children: every card starts a tool; the term-fix preview and "no results"
  // boxes (not cards of their own) stay with the tool before them
  const kids = [...tab.children].filter(el => !el.classList.contains('page-title'));
  const groups = [];
  kids.forEach(el => {
    const startsTool = el.classList.contains('card') && el.id !== 'tfPreviewCard';
    if (startsTool || !groups.length) groups.push([el]); else groups[groups.length - 1].push(el);
  });
  if (groups.length < 2) return;

  const panels = groups.map(els => {
    const h = els[0].querySelector('.card-header h3');
    const full = (h ? h.textContent : 'Tool').trim();
    const panel = document.createElement('div');
    panel.className = 'tool-panel';
    els[0].before(panel);
    els.forEach(e => panel.appendChild(e));   // moving keeps ids and event handlers
    return { panel, full, label: labelOf(full) };
  });

  const css = document.createElement('style');
  css.textContent =
    '.tools-bar{display:flex;align-items:center;gap:6px;margin:0 0 16px;border-bottom:1px solid var(--border);padding-bottom:10px}' +
    '.tools-menu{display:flex;gap:8px;flex:1;min-width:0;overflow-x:auto;position:relative;scrollbar-width:none;-webkit-overflow-scrolling:touch;padding:2px}' +
    '.tools-menu::-webkit-scrollbar{display:none}' +
    '.tools-menu .tab-pill{flex:0 0 auto;white-space:nowrap}' +
    '.tools-arrow{flex:0 0 auto;width:32px;height:32px;border-radius:50%;border:1.5px solid var(--border);background:var(--surface);color:var(--primary);font-size:1.2rem;line-height:1;cursor:pointer;padding:0}' +
    '.tools-arrow:hover{background:var(--primary);color:#fff;border-color:var(--primary)}' +
    '@media(max-width:768px){.tools-arrow{display:none}}';
  document.head.appendChild(css);

  const bar = document.createElement('div');
  bar.className = 'tools-bar';
  const left = document.createElement('button'); left.type = 'button'; left.className = 'tools-arrow'; left.textContent = '‹'; left.setAttribute('aria-label', 'Scroll tools left');
  const right = document.createElement('button'); right.type = 'button'; right.className = 'tools-arrow'; right.textContent = '›'; right.setAttribute('aria-label', 'Scroll tools right');
  const strip = document.createElement('div'); strip.className = 'tools-menu'; strip.setAttribute('role', 'tablist');
  bar.append(left, strip, right);
  tab.querySelector('.page-title').after(bar);

  const buttons = panels.map((p, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'tab-pill'; b.textContent = p.label; b.title = p.full;
    b.setAttribute('role', 'tab');
    b.onclick = () => select(i);
    strip.appendChild(b);
    return b;
  });

  function arrows() {
    const more = strip.scrollWidth > strip.clientWidth + 2;
    left.style.display = more && strip.scrollLeft > 2 ? '' : 'none';
    right.style.display = more && strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 2 ? '' : 'none';
  }

  function select(i, remember) {
    panels.forEach((p, k) => { p.panel.style.display = k === i ? '' : 'none'; buttons[k].classList.toggle('active', k === i); buttons[k].setAttribute('aria-selected', k === i); });
    const b = buttons[i];
    strip.scrollTo({ left: Math.max(0, b.offsetLeft - (strip.clientWidth - b.offsetWidth) / 2), behavior: remember === false ? 'auto' : 'smooth' });
    if (remember !== false) { try { sessionStorage.setItem('dgsToolPick', panels[i].full); } catch (e) {} }
    if (/^Recent changes/i.test(panels[i].full) && typeof loadResultLogs === 'function') loadResultLogs();
  }

  left.onclick = () => strip.scrollBy({ left: -240, behavior: 'smooth' });
  right.onclick = () => strip.scrollBy({ left: 240, behavior: 'smooth' });
  strip.addEventListener('scroll', arrows);
  window.addEventListener('resize', arrows);
  // mouse wheel over the bar scrolls it sideways
  strip.addEventListener('wheel', e => {
    if (strip.scrollWidth > strip.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { strip.scrollLeft += e.deltaY; e.preventDefault(); }
  }, { passive: false });

  let start = 0;
  try { const saved = sessionStorage.getItem('dgsToolPick'); const k = panels.findIndex(p => p.full === saved); if (k >= 0) start = k; } catch (e) {}
  select(start, false);
  setTimeout(arrows, 50);
})();
