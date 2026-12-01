const path = require('path');
const root = path.resolve(__dirname, '..');
require(path.join(root, 'js/rebar-data.js'));
require(path.join(root, 'js/rebar-calc.js'));
require(path.join(root, 'js/rebar-nest.js'));
const Engine = require(path.join(root, 'js/rebar-engine.js'));

const plan = Engine.computePlan(Engine.SAMPLE_DATA);
console.log('SUMMARY', JSON.stringify(plan.summary, null, 2));
console.log('\nCHECKS');
for (const c of plan.checks) console.log(`[${c.level}] ${c.title} :: ${c.message}`);
console.log('\nCALCS');
for (const c of plan.calcs) {
  console.log(c.id, 'd' + c.d, 'n' + c.count, c.label, 'L=' + c.length, 'needSplice=' + c.needsSplice,
    c.anchor ? `laE=${c.anchor.laE}` : '', 'groups=' + plan.splicePlans[c.id].groups.map(g => `x${g.x}×${g.count}[${g.segmentLengths.join('/')}]`).join(' | '));
}
console.log('\nCLUSTERS');
for (const cl of plan.connection.clusters) {
  console.log(cl.id, cl.beamCode, 'd' + cl.d, cl.role, `x=${cl.xMin}-${cl.xMax}`, `joints=${cl.jointCount}/${cl.totalLong}`, (cl.ratio * 100).toFixed(0) + '%', 'allowed=' + cl.allAllowed, 'pass=' + cl.passRatio);
}
console.log('\nNESTING');
for (const r of plan.nesting.byDiameter) {
  console.log(`Φ${r.d}: items=${r.itemCount} demand=${r.demandLength} stock=${r.totalStockLength} bins=${r.stockCount} (9m×${r.stock9Count},12m×${r.stock12Count}) remnant=${r.totalRemnant} rate=${(r.remnantRate * 100).toFixed(1)}%`);
  for (const b of r.bins) {
    console.log('  ', b.binId, `load=${b.load} rem=${b.remnant}`, b.items.map(i => `${i.barId}:${i.length}`).join(', '));
  }
}

const failures = plan.checks.filter(c => c.level === 'fail');
if (failures.length) {
  console.error('\nTEST FAILURES', failures.length);
  process.exit(1);
}
const assert = require('assert');
assert.ok(plan.summary.stockCount > 0);
assert.ok(plan.connection.clusters.every(c => c.passRatio && c.allAllowed));
assert.ok(plan.nesting.byDiameter.every(r => r.bins.every(b => b.load <= 12000)));
console.log('\nENGINE TESTS PASSED');
