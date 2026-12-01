/* 总装引擎：示例数据 -> 长度计算 -> 接头规划 -> 同径套裁 -> 合规检查。 */
(function (global) {
  'use strict';
  const D = (typeof window !== 'undefined' ? window : globalThis).RebarData;
  const C = (typeof window !== 'undefined' ? window : globalThis).RebarCalc;
  const N = (typeof window !== 'undefined' ? window : globalThis).RebarNest;

  function normalizeProject(input) {
    const p = Object.assign({}, D.SAMPLE_DATA.project, input || {});
    p.stockLengths = Array.isArray(p.stockLengths) && p.stockLengths.length ? p.stockLengths : D.STOCK_LENGTHS.slice();
    p.maxJointRatio = Number(p.maxJointRatio == null ? D.DEFAULT_MAX_JOINT_RATIO : p.maxJointRatio);
    p.mechanicalZoneD = Number(p.mechanicalZoneD || 35);
    p.lapSeismicFactor = Number(p.lapSeismicFactor || 1.4);
    p.lapZoneFactor = Number(p.lapZoneFactor || 1.3);
    p.cover = Number(p.cover || 20);
    return p;
  }

  function computePlan(input) {
    const data = input || D.SAMPLE_DATA;
    const project = normalizeProject(data.project);
    const beams = data.beams || [];
    const bars = data.bars || [];
    const beamById = new Map(beams.map((b) => [b.id, b]));
    const layouts = new Map();
    beams.forEach((b) => layouts.set(b.id, C.beamLayout(b, project)));

    const calcs = bars.map((bar) => {
      const beam = beamById.get(bar.beamId);
      return C.calculateBar(bar, beam, project);
    });
    const calcById = new Map(calcs.map((c) => [c.id, c]));

    const splicePlans = {};
    const itemsByD = {};
    const allJoints = [];
    const longCountByKey = {};

    calcs.forEach((calc) => {
      const bar = bars.find((b) => b.id === calc.id);
      const layout = layouts.get(calc.beamId) || { allowedRanges: [], protectedRanges: [], total: calc.axisLength };
      const plan = C.planBarSplices(calc, bar, layout, project);
      splicePlans[calc.id] = plan;

      if (calc.needsSplice) {
        const key = `${calc.beamId}|${calc.d}|${calc.role}`;
        longCountByKey[key] = (longCountByKey[key] || 0) + calc.count;
        allJoints.push(...plan.joints);
        plan.segments.forEach((seg) => {
          if (!itemsByD[seg.d]) itemsByD[seg.d] = [];
          itemsByD[seg.d].push(seg);
        });
      } else {
        for (let i = 0; i < calc.count; i++) {
          const item = {
            itemId: `${calc.id}-B${i + 1}`,
            barId: calc.id,
            barMark: calc.mark,
            barName: calc.name,
            beamId: calc.beamId,
            beamCode: calc.beamCode,
            d: calc.d,
            role: calc.role,
            segmentIndex: 1,
            length: calc.length,
            spliceX: null
          };
          if (!itemsByD[calc.d]) itemsByD[calc.d] = [];
          itemsByD[calc.d].push(item);
        }
      }
    });

    const connection = C.clusterConnections(allJoints, longCountByKey, project);
    const nesting = N.optimizeNesting(itemsByD, project);
    const anchorTable = D.buildAnchorTable();

    const checks = [];
    calcs.forEach((calc) => {
      if (calc.length > D.MAX_STOCK && (!splicePlans[calc.id].groups || !splicePlans[calc.id].groups.length)) {
        checks.push({ level: 'fail', type: 'splice-missing', title: `${calc.beamCode} ${calc.mark} ${calc.name}`, message: '下料长度超过12m定尺，但未生成接头方案。' });
      }
      const plan = splicePlans[calc.id];
      if (plan && plan.segments.length) {
        plan.segments.forEach((seg) => {
          if (seg.length > D.MAX_STOCK + 1) {
            checks.push({ level: 'fail', type: 'segment-length', title: `${calc.beamCode} ${calc.mark} 分段超长`, message: `段 ${seg.segmentIndex} 长 ${seg.length}mm，超过12000mm。` });
          }
        });
        plan.groups.forEach((g) => {
          if (!g.inAllowed) checks.push({ level: 'fail', type: 'zone', title: `${calc.beamCode} ${calc.mark} 接头越界`, message: `接头 x=${g.x}mm 不在跨中非加密区段。` });
        });
      }
    });
    connection.checks.forEach((chk) => checks.push(chk));

    // 汇总级合规提示。
    const failCount = checks.filter((c) => c.level === 'fail').length;
    const warnCount = checks.filter((c) => c.level === 'warn').length;
    if (!failCount) {
      checks.unshift({
        level: 'pass', type: 'summary',
        title: '约束校验通过',
        message: `共 ${calcs.length} 种钢筋标记、${nesting.summary.itemCount} 个下料段；长筋均已设接头，错开比例与加密区避让检查通过。`
      });
    }

    return {
      project,
      data,
      beams,
      bars,
      beamById: Object.fromEntries(beamById),
      layouts: Object.fromEntries(layouts),
      calcs,
      calcById: Object.fromEntries(calcById),
      splicePlans,
      itemsByD,
      nesting,
      connection,
      checks,
      anchorTable,
      summary: {
        barKinds: calcs.length,
        physicalBars: calcs.reduce((s, c) => s + c.count, 0),
        segmentCount: nesting.summary.itemCount,
        jointGroups: Object.values(splicePlans).reduce((s, p) => s + p.groups.length, 0),
        jointCount: allJoints.length,
        ...nesting.summary,
        failCount,
        warnCount
      }
    };
  }

  function exportCuttingCsv(plan) {
    const rows = [['梁编号', '梁名称', '钢筋编号', '钢筋名称', '形状', '直径mm', '根数', '抗震', '混凝土', 'laE/mm', '下料长度mm', '下料长度m', '接头批数', '备注']];
    plan.calcs.forEach((c) => {
      const sp = plan.splicePlans[c.id];
      rows.push([
        c.beamCode, c.beamName, c.mark, c.name, c.label, c.d, c.count,
        `${c.seismic}级`, c.concrete, c.anchor ? c.anchor.laE : '',
        c.length, D.fmtM(c.length, 3),
        sp.groups.length,
        c.needsSplice ? `超12m，设${sp.groups.length}批错开接头` : ''
      ]);
    });
    return toCsv(rows);
  }

  function exportNestingCsv(plan) {
    const rows = [['直径mm', '原材规格', '原材编号', '原材长度mm', '装入段数', '装入长度mm', '余料mm', '利用率', '装入钢筋段']];
    plan.nesting.byDiameter.forEach((r) => {
      r.bins.forEach((b) => {
        rows.push([
          r.d, b.stockType, b.binId, b.stockLength, b.items.length, b.load, b.remnant,
          (b.utilization * 100).toFixed(1) + '%',
          b.items.map((it) => `${it.barMark || it.barId}#${it.segmentIndex || 1}×${it.length}`).join('；')
        ]);
      });
    });
    return toCsv(rows);
  }

  function exportSpliceCsv(plan) {
    const rows = [['簇编号', '梁编号', '直径mm', '部位', '接头x起点m', '接头x终点m', '区段长度mm', '接头根数', '同径同层长筋数', '接头比例', '限值', '是否避开加密区', '结论']];
    plan.connection.clusters.forEach((cl) => {
      rows.push([
        cl.id, cl.beamCode, cl.d, C.roleLabel(cl.role),
        D.fmtM(cl.xMin, 2), D.fmtM(cl.xMax, 2), cl.zoneLength,
        cl.jointCount, cl.totalLong, (cl.ratio * 100).toFixed(0) + '%',
        (plan.project.maxJointRatio * 100).toFixed(0) + '%',
        cl.allAllowed ? '是' : '否',
        cl.passRatio && cl.allAllowed ? '合格' : '不合格'
      ]);
    });
    return toCsv(rows);
  }

  function toCsv(rows) {
    return rows.map((row) => row.map((v) => {
      const s = String(v == null ? '' : v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(',')).join('\n');
  }

  function downloadText(filename, text, mime) {
    const blob = new Blob(['﻿' + text], { type: mime || 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const RebarEngine = {
    computePlan, exportCuttingCsv, exportNestingCsv, exportSpliceCsv, downloadText, toCsv,
    SAMPLE_DATA: D.SAMPLE_DATA
  };
  global.RebarEngine = RebarEngine;
  if (typeof module !== 'undefined' && module.exports) module.exports = RebarEngine;
})(typeof window !== 'undefined' ? window : globalThis);
