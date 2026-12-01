/* 临时浏览器冒烟驱动：由生成的 .smoke.html 在 app.js 之后加载。 */
(function () {
  const result = { ok: false, checks: [], errors: [] };
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  function check(name, cond, extra) {
    result.checks.push({ name, pass: !!cond, extra: extra == null ? null : String(extra) });
    if (!cond) result.errors.push(name);
  }
  function fireChange(el) {
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function constraintText() {
    return [...document.querySelectorAll('.kpi .value')].map((e) => e.textContent.trim()).find((t) => t.includes('通过') || t.includes('不合格')) || '';
  }

  async function run() {
    await wait(150);
    const root = document.querySelector('#app');
    const app = root && root.__vue_app__;
    check('vue-mounted', !!app);
    check('no-unresolved-mustache', (root.innerHTML.match(/{{/g) || []).length === 0);
    check('initial-kpi', document.querySelectorAll('.kpi .value')[4] && document.querySelectorAll('.kpi .value')[4].textContent.includes('5.9'));
    check('all-tabs-rendered', document.querySelectorAll('.tab').length === 5);
    check('nest-sections', document.querySelectorAll('.nest-diameter').length === 7, document.querySelectorAll('.nest-diameter').length);
    check('nest-bins', document.querySelectorAll('.bin-row').length === 71, document.querySelectorAll('.bin-row').length);
    check('timeline-markers', document.querySelectorAll('.tl-marker').length === 10, document.querySelectorAll('.tl-marker').length);
    check('cluster-rows', document.querySelectorAll('table.data tbody tr').length >= 27, document.querySelectorAll('table.data tbody tr').length);

    document.querySelectorAll('.tab')[1].click();
    await wait(100);
    check('nest-tab-visible', getComputedStyle(document.querySelectorAll('.tabs-card > div')[1]).display !== 'none');
    check('zero-remnant-bins', [...document.querySelectorAll('.bin-meta .pill')].some((e) => e.textContent.includes('余料 0')));

    document.querySelectorAll('.tab')[2].click();
    await wait(100);
    check('splice-pass-pills', [...document.querySelectorAll('table.data .pill')].filter((e) => e.textContent.trim() === '合格').length >= 10);
    check('timeline-zones', document.querySelectorAll('.tl-zone').length > 20);
    check('no-bad-progress-initial', document.querySelectorAll('.progress.bad').length === 0);

    document.querySelectorAll('.tab')[3].click();
    await wait(100);
    check('rules-formula', document.querySelector('.formula-box').textContent.includes('弯曲调整值'));
    check('anchor-table-rows', document.querySelectorAll('.rule-table tbody tr').length >= 12);

    document.querySelectorAll('.tab')[4].click();
    await wait(100);
    check('json-tab-data', document.querySelector('.json-editor').value.includes('KL1-T1'));

    document.querySelectorAll('.tab')[0].click();
    await wait(100);
    document.querySelector('tr.bar-row').click();
    await wait(150);
    check('shape-svg-rendered', document.querySelectorAll('svg.shape-svg').length === 1, document.querySelectorAll('svg.shape-svg').length);
    check('formula-items', document.querySelectorAll('.formula-list li').length >= 3);

    // 通过真实表单事件切换绑扎搭接，验证响应式重算与更宽连接区段。
    const connSelect = document.querySelectorAll('aside select')[0];
    check('connection-select-found', !!connSelect && connSelect.value === 'mechanical', connSelect && connSelect.value);
    connSelect.value = 'lap';
    fireChange(connSelect);
    await wait(350);
    check('lap-switch-no-fail', constraintText().includes('全部通过'), constraintText());
    check('lap-no-bad-progress', document.querySelectorAll('.progress.bad').length === 0);
    connSelect.value = 'mechanical';
    fireChange(connSelect);
    await wait(350);
    check('mech-restore-no-fail', constraintText().includes('全部通过'), constraintText());

    // 修改 KL1 的抗震/混凝土，验证梁级查表联动。
    const beamSelects = document.querySelectorAll('.beam-param-table select');
    const seismicSelect = beamSelects[0];
    const concreteSelect = beamSelects[1];
    check('beam-selects-found', !!seismicSelect && !!concreteSelect);
    seismicSelect.value = '1';
    fireChange(seismicSelect);
    concreteSelect.value = 'C40';
    fireChange(concreteSelect);
    await wait(350);
    const firstLaCell = document.querySelector('tr.bar-row').querySelectorAll('td')[6].textContent;
    check('grade-change-recompute', firstLaCell.includes('667'), firstLaCell);

    seismicSelect.value = '2';
    fireChange(seismicSelect);
    concreteSelect.value = 'C30';
    fireChange(concreteSelect);
    await wait(350);
    const restoredLaCell = document.querySelector('tr.bar-row').querySelectorAll('td')[6].textContent;
    check('grade-restore', restoredLaCell.includes('805'), restoredLaCell);

    result.ok = result.errors.length === 0;
  }

  run().catch((err) => {
    result.fatal = String(err && err.stack || err);
    result.ok = false;
  }).finally(() => {
    const pre = document.createElement('pre');
    pre.id = 'smoke-result';
    pre.textContent = 'SMOKE_JSON ' + JSON.stringify(result);
    document.body.appendChild(pre);
    document.title = 'SMOKE_DONE';
  });
})();
