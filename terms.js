// Lists only the terms that have a result for the chosen session and class.
let allTermOptions = null;
function showAvailableTerms(results) {
  const sel = document.getElementById('selTerm');
  const sess = document.getElementById('selSession').value;
  const cls = document.getElementById('selClass').value;
  if (!allTermOptions) allTermOptions = [...sel.options].map(o => ({ value: o.value, label: o.text }));
  const have = new Set(results.filter(r => r.session === sess && r.className === cls).map(r => r.term));
  const list = allTermOptions.filter(o => have.has(o.value));
  const keep = sel.dataset.filtered ? sel.value : "";
  sel.dataset.filtered = "1";
  sel.innerHTML = '';
  list.forEach(o => sel.add(new Option(o.label, o.value)));
  if (!list.length) sel.add(new Option('No results', ''));
  else sel.value = have.has(keep) ? keep : list[list.length - 1].value;
}
