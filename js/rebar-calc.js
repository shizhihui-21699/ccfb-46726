/* 梁布置、形状下料长度与接头位置规划。 */
(function (global) {
  'use strict';
  const D = (typeof window !== 'undefined' ? window : globalThis).RebarData;

  const SHAPE_LABELS = {
    'long-90': '两端90°锚固纵筋',
    'straight-anchor': '两端直锚筋',
    straight: '直料（图示长度）',
    stirrup: '封闭箍筋（135°弯钩）',
    'tie-135': '135°拉筋',
    'bent45': '45°弯起筋'
  };

  function seismicOf(beam, project) {
    return Number((beam && beam.seismic) || (project && project.seismic) || 2);
  }
  function concreteOf(beam, project) {
    return (beam && beam.concrete) || (project && project.concrete) || 'C30';
  }

  // 按“支座宽 + 净跨 + 支座宽……”展开梁轴线坐标。
  function beamLayout(beam, project) {
    if (!beam || !Array.isArray(beam.clearSpans) || !Array.isArray(beam.supportWidths)) {
      return { total: Number(beam && beam.length) || 0, supports: [], spans: [], allowedRanges: [], protectedRanges: [], encLen: 0 };
    }
    const seismic = seismicOf(beam, project);
    const h = Number(beam.height || 600);
    const encLen = Math.max(500, (seismic === 1 ? 2 : 1.5) * h);
    let x = 0;
    const supports = [];
    const spans = [];
    const protectedRanges = [];
    const allowedRanges = [];

    beam.supportWidths.forEach((w, i) => {
      const width = Number(w || 0);
      const support = { index: i, start: x, end: x + width, width, kind: i === 0 || i === beam.clearSpans.length ? 'end' : 'interior' };
      supports.push(support);
      // 支座本身不得布置接头。
      protectedRanges.push({ start: support.start, end: support.end, reason: '支座/柱节点' });
      x = support.end;

      if (i < beam.clearSpans.length) {
        const clear = Number(beam.clearSpans[i] || 0);
        const span = { index: i, start: x, end: x + clear, clear };
        spans.push(span);
        // 每跨两端梁端加密区。
        protectedRanges.push({ start: span.start, end: Math.min(span.end, span.start + encLen), reason: `梁端加密区 ${encLen}mm` });
        protectedRanges.push({ start: Math.max(span.start, span.end - encLen), end: span.end, reason: `梁端加密区 ${encLen}mm` });
        const a = span.start + encLen;
        const b = span.end - encLen;
        if (b > a) allowedRanges.push({ start: a, end: b, spanIndex: i });
        x = span.end;
      }
    });

    return { total: x, supports, spans, protectedRanges, allowedRanges, encLen, seismic };
  }

  function stockCost(len) {
    return len <= D.STOCK_LENGTHS[0] ? D.STOCK_LENGTHS[0] : D.STOCK_LENGTHS[1];
  }

  function connectionZoneLength(d, project) {
    if (project.connection === 'lap') {
      const anchor = D.anchorageLength({ concrete: project.concrete, seismic: project.seismic, d });
      const lap = (project.lapSeismicFactor || 1.4) * anchor.laE;
      return Math.ceil((project.lapZoneFactor || 1.3) * lap);
    }
    return Math.max(500, Math.ceil((project.mechanicalZoneD || 35) * d));
  }

  function calculateBar(bar, beam, project) {
    const d = Number(bar.d || 12);
    const concrete = concreteOf(beam, project);
    const seismic = seismicOf(beam, project);
    const anchor = D.anchorageLength({ concrete, seismic, d });
    const shape = bar.shape || 'straight';
    const label = SHAPE_LABELS[shape] || shape;
    const formula = [];
    let gross = 0;
    let bendDeduction = 0;
    let hookAddition = 0;
    let axisLength = Number(bar.L || bar.length || 0);
    let leftEndNet = 0;
    let rightEndNet = 0;
    let geometry = {};

    if (shape === 'straight-anchor') {
      gross = Number(bar.L || 0) + 2 * anchor.laE;
      axisLength = Number(bar.L || 0);
      leftEndNet = anchor.laE;
      rightEndNet = anchor.laE;
      formula.push(`下料长 = 梁体计算长 ${D.fmtM(axisLength)}m + 2×laE(${anchor.laE}mm)`);
      formula.push(`laE 查表：${concrete} / ${seismic}级 / Φ${d} → ${anchor.laEd}d × ${d} = ${anchor.laE}mm`);
      geometry = { anchor };
    } else if (shape === 'long-90') {
      const L = Number(bar.L || 0);
      const hookLeg = Math.round((bar.hookLegD == null ? 15 : bar.hookLegD) * d);
      const bendPerEnd = D.ceilMm(D.BEND_ADJUST_D[90] * d);
      gross = L + 2 * anchor.laE;
      bendDeduction = 2 * bendPerEnd;
      hookAddition = 2 * hookLeg;
      const length = gross - bendDeduction + hookAddition;
      axisLength = L;
      leftEndNet = anchor.laE - bendPerEnd + hookLeg;
      rightEndNet = leftEndNet;
      formula.push(`外包直线段和 = 梁体 ${D.fmtM(L)}m + 2×锚固 ${anchor.laE}mm = ${gross}mm`);
      formula.push(`扣弯曲调整值 = 2×90°×${D.BEND_ADJUST_D[90]}d = -${bendDeduction}mm`);
      formula.push(`加90°弯钩增加 = 2×15d(${hookLeg}mm/端) = +${hookAddition}mm`);
      formula.push(`下料长度 = ${length}mm ≈ ${D.fmtM(length, 3)}m`);
      geometry = { anchor, hookLeg, bendPerEnd };
    } else if (shape === 'stirrup') {
      const b = Number(bar.width || (beam && beam.width) || 300);
      const h = Number(bar.height || (beam && beam.height) || 600);
      const c = Number(bar.cover != null ? bar.cover : (project.cover || 20));
      const sideW = b - 2 * c;
      const sideH = h - 2 * c;
      gross = 2 * (sideW + sideH);
      const bendEach = D.ceilMm(D.BEND_ADJUST_D[90] * d);
      bendDeduction = 4 * bendEach;
      const hookEach = D.ceilMm(D.HOOK_ADD_D['135'] * d);
      hookAddition = 2 * hookEach;
      const length = D.ceilMm(gross - bendDeduction + hookAddition);
      axisLength = length;
      formula.push(`箍筋外皮尺寸：(${b}-2×${c}) + (${h}-2×${c})，周长 ${gross}mm`);
      formula.push(`扣4个90°弯曲调整：4×${D.BEND_ADJUST_D[90]}d = -${bendDeduction}mm`);
      formula.push(`加2个135°抗震弯钩：2×${D.HOOK_ADD_D['135']}d = +${hookAddition}mm`);
      formula.push(`下料长度 = ${length}mm ≈ ${D.fmtM(length, 3)}m`);
      geometry = { b, h, c, sideW, sideH, bendEach, hookEach };
      return finishBar(bar, beam, project, {
        shape, label, d, concrete, seismic, anchor, gross, bendDeduction, hookAddition,
        length, axisLength, leftEndNet, rightEndNet, formula, geometry
      });
    } else if (shape === 'tie-135') {
      const b = Number(bar.width || (beam && beam.width) || 250);
      const c = Number(bar.cover != null ? bar.cover : (project.cover || 20));
      gross = b - 2 * c;
      const hookEach = D.ceilMm(D.HOOK_ADD_D['135'] * d);
      hookAddition = 2 * hookEach;
      const length = D.ceilMm(gross + hookAddition);
      axisLength = length;
      formula.push(`拉筋直段 = 梁宽 ${b} - 2×保护层 ${c} = ${gross}mm`);
      formula.push(`加2个135°弯钩增加：2×${D.HOOK_ADD_D['135']}d = +${hookAddition}mm`);
      formula.push(`下料长度 = ${length}mm ≈ ${D.fmtM(length, 3)}m`);
      geometry = { b, c, hookEach };
      return finishBar(bar, beam, project, {
        shape, label, d, concrete, seismic, anchor: null, gross, bendDeduction, hookAddition,
        length, axisLength, leftEndNet, rightEndNet, formula, geometry
      });
    } else if (shape === 'bent45') {
      const rise = Number(bar.rise || 0);
      const diagonal = rise / Math.sin(Math.PI / 4);
      gross = Number(bar.straightSum || 0) + diagonal;
      const bendEach = D.ceilMm(D.BEND_ADJUST_D[45] * d);
      bendDeduction = 2 * bendEach;
      const length = D.ceilMm(gross - bendDeduction);
      axisLength = length;
      formula.push(`45°斜段 = 高差 ${rise} / sin45° = ${D.round1(diagonal)}mm`);
      formula.push(`直线段合计 ${bar.straightSum || 0}mm，外包和 ${D.round1(gross)}mm`);
      formula.push(`扣2个45°弯曲调整：2×${D.BEND_ADJUST_D[45]}d = -${bendDeduction}mm`);
      formula.push(`下料长度 = ${length}mm ≈ ${D.fmtM(length, 3)}m`);
      geometry = { rise, diagonal: D.round1(diagonal), bendEach };
      return finishBar(bar, beam, project, {
        shape, label, d, concrete, seismic, anchor: null, gross, bendDeduction, hookAddition,
        length, axisLength, leftEndNet, rightEndNet, formula, geometry
      });
    } else {
      gross = Number(bar.length || 0);
      axisLength = gross;
      formula.push(`按图示直料长度：${gross}mm`);
      return finishBar(bar, beam, project, {
        shape: 'straight', label, d, concrete, seismic, anchor: null, gross, bendDeduction: 0,
        hookAddition: 0, length: gross, axisLength: gross, leftEndNet: 0, rightEndNet: 0,
        formula, geometry: {}
      });
    }

    const length = D.ceilMm(gross - bendDeduction + hookAddition);
    return finishBar(bar, beam, project, {
      shape, label, d, concrete, seismic, anchor, gross, bendDeduction, hookAddition,
      length, axisLength, leftEndNet, rightEndNet, formula, geometry
    });
  }

  function finishBar(bar, beam, project, calc) {
    calc.id = bar.id;
    calc.beamId = bar.beamId;
    calc.beamCode = beam ? beam.code : bar.beamId;
    calc.beamName = beam ? beam.name : bar.beamId;
    calc.mark = bar.mark || '';
    calc.name = bar.name || '';
    calc.role = bar.role || 'other';
    calc.count = Number(bar.count || 1);
    calc.needsSplice = calc.length > D.MAX_STOCK;
    calc.stockHint = calc.length <= D.STOCK_LENGTHS[0] ? 9000 : (calc.length <= D.MAX_STOCK ? 12000 : 0);
    return calc;
  }

  function inRanges(x, ranges, tol) {
    const t = tol == null ? 1 : tol;
    return ranges.some((r) => x >= r.start - t && x <= r.end + t);
  }

  // 为一根“钢筋标记”的 count 根相同钢筋生成错开接头组。
  function planBarSplices(calc, bar, layout, project) {
    const empty = { groups: [], segments: [], joints: [], zoneLength: 0, checks: [] };
    if (!calc.needsSplice) return empty;

    const C = calc.count;
    const maxRatio = Number(project.maxJointRatio || D.DEFAULT_MAX_JOINT_RATIO);
    const zoneLen = connectionZoneLength(calc.d, project);
    const zoneLength = zoneLen;
    const ranges = layout && layout.allowedRanges.length ? layout.allowedRanges : [{ start: 0, end: calc.axisLength, spanIndex: 0 }];
    const L = calc.axisLength;
    const nNet = calc.leftEndNet;
    const symmetric = Math.abs(calc.leftEndNet - calc.rightEndNet) < 0.001;

    // 每个连接区段最多 floor(C*ratio) 根；据此决定错开组数。
    const maxPerZone = Math.max(0, Math.floor(C * maxRatio + 1e-9));
    let groupCount = Math.max(1, Math.ceil(C / Math.max(1, maxPerZone)));
    if (C === 1) groupCount = 1;
    groupCount = Math.min(groupCount, C);

    const xLoLen = L + calc.rightEndNet - D.MAX_STOCK;
    const xHiLen = D.MAX_STOCK - calc.leftEndNet;
    const feasibleIntervals = [];
    ranges.forEach((r) => {
      const lo = Math.max(0, r.start, xLoLen);
      const hi = Math.min(L, r.end, xHiLen);
      if (hi >= lo - 1) feasibleIntervals.push({ start: Math.round(lo), end: Math.round(hi), range: r });
    });

    const candidates = [];
    const pushX = (x, range) => {
      x = Math.round(x);
      if (x < 0 || x > L) return;
      if (!feasibleIntervals.some((i) => x >= i.start - 1 && x <= i.end + 1)) return;
      const a = x + calc.leftEndNet;
      const b = L - x + calc.rightEndNet;
      if (a > D.MAX_STOCK + 1 || b > D.MAX_STOCK + 1 || a < 0 || b < 0) return;
      const waste = stockCost(a) - a + stockCost(b) - b;
      candidates.push({ x, a, b, waste, rangeIndex: range ? range.spanIndex : 0 });
    };

    feasibleIntervals.forEach((i) => {
      for (let x = i.start; x <= i.end; x += 100) pushX(x, i.range);
      pushX(i.start, i.range);
      pushX(i.end, i.range);
      pushX((i.start + i.end) / 2, i.range);
      [9000, 10000, 10500, 11000, 11500, 12000].forEach((targetA) => {
        pushX(targetA - calc.leftEndNet, i.range);
      });
    });
    // 去重。
    const seenX = new Set();
    const uniqueCandidates = candidates.filter((c) => {
      if (seenX.has(c.x)) return false;
      seenX.add(c.x);
      return true;
    }).sort((p, q) => p.waste - q.waste || Math.abs(p.x - L / 2) - Math.abs(q.x - L / 2) || p.x - q.x);

    const chosenPositions = [];
    if (groupCount === 2 && symmetric) {
      // 对称梁优先取镜像点：两批接头位置关于梁中对称，段长互换，便于套裁且天然错开。
      let bestPair = null;
      uniqueCandidates.forEach((c) => {
        const x1 = Math.min(c.x, L - c.x);
        const x2 = L - x1;
        if (x2 - x1 < zoneLen - 1) return;
        if (!inRanges(x1, ranges) || !inRanges(x2, ranges)) return;
        const a1 = x1 + nNet;
        const b1 = L - x1 + nNet;
        if (a1 > D.MAX_STOCK + 1 || b1 > D.MAX_STOCK + 1) return;
        const score = (stockCost(a1) - a1) + (stockCost(b1) - b1) + Math.abs((x2 - x1) - zoneLen * 1.2) * 0.01;
        if (!bestPair || score < bestPair.score) bestPair = { x1, x2, score };
      });
      if (bestPair) chosenPositions.push({ x: bestPair.x1 }, { x: bestPair.x2 });
    }

    if (chosenPositions.length < groupCount) {
      uniqueCandidates.forEach((c) => {
        if (chosenPositions.length >= groupCount) return;
        if (chosenPositions.some((p) => Math.abs(p.x - c.x) < zoneLen - 1)) return;
        chosenPositions.push({ x: c.x });
      });
    }
    if (chosenPositions.length === 0 && uniqueCandidates.length) chosenPositions.push({ x: uniqueCandidates[0].x });

    // 把 C 根分配到各组，每组不超过 maxPerZone；优先均匀。
    const counts = distributeCounts(C, chosenPositions.length, maxPerZone);
    const groups = [];
    const segments = [];
    const joints = [];
    chosenPositions.forEach((p, gi) => {
      const x = p.x;
      const count = counts[gi] || 0;
      const a = x + calc.leftEndNet;
      const b = L - x + calc.rightEndNet;
      const group = {
        groupId: `${calc.id}-G${gi + 1}`,
        barId: calc.id,
        barName: calc.name,
        beamId: calc.beamId,
        beamCode: calc.beamCode,
        d: calc.d,
        role: calc.role,
        x,
        count,
        zoneLength,
        zoneStart: x - zoneLen / 2,
        zoneEnd: x + zoneLen / 2,
        segmentLengths: [a, b],
        inAllowed: inRanges(x, ranges)
      };
      groups.push(group);
      for (let i = 0; i < count; i++) {
        group.segmentLengths.forEach((len, si) => {
          segments.push({
            itemId: `${calc.id}-G${gi + 1}-B${i + 1}-S${si + 1}`,
            barId: calc.id,
            barMark: calc.mark,
            barName: calc.name,
            beamId: calc.beamId,
            beamCode: calc.beamCode,
            d: calc.d,
            role: calc.role,
            groupId: group.groupId,
            segmentIndex: si + 1,
            length: D.ceilMm(len),
            spliceX: x
          });
        });
        joints.push({
          jointId: `${group.groupId}-J${i + 1}`,
          groupId: group.groupId,
          barId: calc.id,
          beamId: calc.beamId,
          beamCode: calc.beamCode,
          d: calc.d,
          role: calc.role,
          x,
          zoneLength,
          zoneStart: group.zoneStart,
          zoneEnd: group.zoneEnd,
          inAllowed: group.inAllowed
        });
      }
    });

    return { groups, segments, joints, zoneLength };
  }

  function distributeCounts(total, groups, maxPerZone) {
    const arr = new Array(groups).fill(0);
    let remaining = total;
    // 先均匀分配，再把超出每组上限的部分拆到额外组（调用方已按最少组数选择）。
    for (let i = 0; i < groups && remaining > 0; i++) {
      arr[i] = Math.min(maxPerZone || total, Math.ceil(remaining / (groups - i)));
      remaining -= arr[i];
    }
    if (remaining > 0) arr[0] += remaining; // 理论上不会发生：groupCount 已按上限计算。
    return arr;
  }

  function clusterConnections(joints, longCountByKey, project) {
    const map = new Map();
    joints.forEach((j) => {
      const key = `${j.beamId}|${j.d}|${j.role}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(j);
    });
    const clusters = [];
    const checks = [];
    map.forEach((list, key) => {
      list.sort((a, b) => a.x - b.x || a.jointId.localeCompare(b.jointId));
      let current = [];
      let clusterEnd = -Infinity;
      const flush = () => {
        if (!current.length) return;
        const xs = current.map((j) => j.x);
        const xMin = Math.min(...xs);
        const xMax = Math.max(...xs);
        const zoneLength = current[0].zoneLength;
        const jointCount = current.length; // 每个 joint 记录对应一根物理钢筋的一个接头。
        const totalLong = longCountByKey[key] || jointCount;
        const ratio = jointCount / totalLong;
        const maxRatio = Number(project.maxJointRatio || 0.5);
        const id = `C${clusters.length + 1}`;
        const cluster = {
          id, key, beamId: current[0].beamId, beamCode: current[0].beamCode,
          d: current[0].d, role: current[0].role,
          xMin, xMax, zoneLength, jointCount, totalLong, ratio,
          passRatio: ratio <= maxRatio + 1e-9,
          allAllowed: current.every((j) => j.inAllowed),
          joints: current
        };
        clusters.push(cluster);
        checks.push({
          type: 'ratio', level: cluster.passRatio ? 'pass' : 'fail',
          title: `${cluster.beamCode} Φ${cluster.d} ${roleLabel(cluster.role)} 接头区段 ${id}`,
          message: `区段 x=${D.fmtM(xMin, 2)}~${D.fmtM(xMax, 2)}m，接头 ${jointCount}/${totalLong} 根，比例 ${(ratio * 100).toFixed(0)}%，限值 ${(maxRatio * 100).toFixed(0)}%。`,
          clusterId: id
        });
        if (!cluster.allAllowed) {
          checks.push({
            type: 'zone', level: 'fail',
            title: `${cluster.beamCode} Φ${cluster.d} 接头位于加密区/支座`,
            message: '存在接头坐标落入梁端加密区或支座节点，必须移动到跨中允许区段。',
            clusterId: id
          });
        }
      };
      list.forEach((j) => {
        const start = j.x - j.zoneLength / 2;
        if (!current.length || start <= clusterEnd + 1) {
          current.push(j);
          clusterEnd = Math.max(clusterEnd, j.x + j.zoneLength / 2);
        } else {
          flush();
          current = [j];
          clusterEnd = j.x + j.zoneLength / 2;
        }
      });
      flush();
    });
    return { clusters, checks };
  }

  function roleLabel(role) {
    return ({ top: '上部', bottom: '下部', waist: '腰筋', hanger: '吊筋', stirrup: '箍筋', tie: '拉筋', other: '其他' })[role] || role;
  }

  const RebarCalc = {
    SHAPE_LABELS, beamLayout, calculateBar, planBarSplices, clusterConnections,
    connectionZoneLength, inRanges, stockCost, roleLabel
  };
  global.RebarCalc = RebarCalc;
  if (typeof module !== 'undefined' && module.exports) module.exports = RebarCalc;
})(typeof window !== 'undefined' ? window : globalThis);
