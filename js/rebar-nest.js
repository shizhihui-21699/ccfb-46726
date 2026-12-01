/* 同直径钢筋 1D 套裁：9m / 12m 定尺原材。
   多启发式 + 最佳适应 + 局部移动/交换，目标为最小原材总长（即最小余料）。 */
(function (global) {
  'use strict';
  const D = (typeof window !== 'undefined' ? window : globalThis).RebarData;
  const MAX_STOCK = D.MAX_STOCK; // 12000

  function costForLoad(load) {
    if (load <= 0) return 0;
    return load <= D.STOCK_LENGTHS[0] ? D.STOCK_LENGTHS[0] : D.STOCK_LENGTHS[1];
  }
  function packingCost(bins) {
    return bins.reduce((sum, b) => sum + costForLoad(b.load), 0);
  }
  function totalLoad(bins) {
    return bins.reduce((s, b) => s + b.load, 0);
  }

  function sortItems(items, mode) {
    const arr = items.slice();
    if (mode === 'asc') {
      arr.sort((a, b) => a.length - b.length || a.itemId.localeCompare(b.itemId));
    } else if (mode === 'source') {
      arr.sort((a, b) => b.length - a.length || a.barId.localeCompare(b.barId) || a.itemId.localeCompare(b.itemId));
    } else {
      arr.sort((a, b) => b.length - a.length || a.itemId.localeCompare(b.itemId));
    }
    return arr;
  }

  function packBestFit(items, mode) {
    const sorted = sortItems(items, mode);
    const bins = [];
    for (const item of sorted) {
      let best = -1;
      let bestRemain = Infinity;
      for (let i = 0; i < bins.length; i++) {
        const remain = MAX_STOCK - (bins[i].load + item.length);
        if (remain >= -1e-9 && remain < bestRemain) {
          best = i;
          bestRemain = remain;
        }
      }
      if (best >= 0) {
        bins[best].items.push(item);
        bins[best].load += item.length;
      } else {
        bins.push({ items: [item], load: item.length });
      }
    }
    return bins;
  }

  function packFirstFit(items, mode) {
    const sorted = sortItems(items, mode);
    const bins = [];
    for (const item of sorted) {
      const target = bins.find((b) => b.load + item.length <= MAX_STOCK + 1e-9);
      if (target) {
        target.items.push(item);
        target.load += item.length;
      } else {
        bins.push({ items: [item], load: item.length });
      }
    }
    return bins;
  }

  function applyMove(bins, move) {
    const src = bins[move.from];
    const dst = bins[move.to];
    const item = src.items.splice(move.itemIndex, 1)[0];
    src.load -= item.length;
    dst.items.push(item);
    dst.load += item.length;
    return bins.filter((b) => b.items.length > 0 && b.load > 0);
  }

  function applySwap(bins, swap) {
    const a = bins[swap.i];
    const b = bins[swap.j];
    const ia = a.items[swap.ki];
    const ib = b.items[swap.kj];
    a.items[swap.ki] = ib;
    b.items[swap.kj] = ia;
    a.load = a.load - ia.length + ib.length;
    b.load = b.load - ib.length + ia.length;
  }

  // 对一个分区做最优改进移动/交换，直到没有可降低原材成本的操作。
  function improvePacking(inputBins) {
    let bins = inputBins.map((b) => ({ items: b.items.slice(), load: b.load }));
    let guard = 0;
    while (guard++ < 30) {
      let bestMove = null;

      for (let i = 0; i < bins.length; i++) {
        for (let j = 0; j < bins.length; j++) {
          if (i === j) continue;
          for (let k = 0; k < bins[i].items.length; k++) {
            const item = bins[i].items[k];
            const newDstLoad = bins[j].load + item.length;
            if (newDstLoad > MAX_STOCK + 1e-9) continue;
            const newSrcLoad = bins[i].load - item.length;
            const oldCost = costForLoad(bins[i].load) + costForLoad(bins[j].load);
            const newCost = costForLoad(newSrcLoad) + costForLoad(newDstLoad);
            const delta = newCost - oldCost;
            if (delta < -1e-9 && (!bestMove || delta < bestMove.delta)) {
              bestMove = { kind: 'move', delta, from: i, to: j, itemIndex: k };
            }
          }
        }
      }

      let bestSwap = null;
      for (let i = 0; i < bins.length; i++) {
        for (let j = i + 1; j < bins.length; j++) {
          for (let ki = 0; ki < bins[i].items.length; ki++) {
            for (let kj = 0; kj < bins[j].items.length; kj++) {
              const ai = bins[i].items[ki];
              const bj = bins[j].items[kj];
              const ni = bins[i].load - ai.length + bj.length;
              const nj = bins[j].load - bj.length + ai.length;
              if (ni > MAX_STOCK + 1e-9 || nj > MAX_STOCK + 1e-9) continue;
              const oldCost = costForLoad(bins[i].load) + costForLoad(bins[j].load);
              const newCost = costForLoad(ni) + costForLoad(nj);
              const delta = newCost - oldCost;
              if (delta < -1e-9 && (!bestSwap || delta < bestSwap.delta)) {
                bestSwap = { kind: 'swap', delta, i, j, ki, kj };
              }
            }
          }
        }
      }

      const best = bestMove && (!bestSwap || bestMove.delta <= bestSwap.delta) ? bestMove : bestSwap;
      if (!best) break;
      if (best.kind === 'move') bins = applyMove(bins, best);
      else applySwap(bins, best);
    }
    return bins;
  }

  function optimizeDiameter(d, rawItems, project) {
    const items = rawItems.map((it, idx) => ({ ...it, itemId: it.itemId || `${d}-${idx}` }));
    if (!items.length) return null;

    const candidates = [
      packBestFit(items, 'desc'),
      packBestFit(items, 'source'),
      packFirstFit(items, 'desc'),
      packFirstFit(items, 'source'),
      packBestFit(items, 'asc')
    ];

    let best = null;
    candidates.forEach((bins0) => {
      const bins = improvePacking(bins0);
      const cost = packingCost(bins);
      const count = bins.length;
      if (!best || cost < best.cost || (cost === best.cost && count < best.bins.length)) {
        best = { bins, cost };
      }
    });

    const demand = totalLoad(best.bins);
    const bins = best.bins
      .map((b, idx) => {
        const stockLength = costForLoad(b.load);
        return {
          binKey: `D${d}-B${idx + 1}`,
          stockLength,
          stockType: stockLength === D.STOCK_LENGTHS[0] ? '9m定尺' : '12m定尺',
          load: b.load,
          remnant: stockLength - b.load,
          utilization: b.load / stockLength,
          items: b.items
            .slice()
            .sort((a, b2) => b2.length - a.length || a.itemId.localeCompare(b2.itemId))
        };
      })
      .sort((a, b) => b.stockLength - a.stockLength || b.load - a.load || a.binKey.localeCompare(b.binKey));

    // 重新编号，保证展示顺序稳定。
    bins.forEach((b, i) => { b.binId = `Φ${d}·${b.stockLength / 1000}m-${String(i + 1).padStart(2, '0')}`; });

    const stock9Count = bins.filter((b) => b.stockLength === 9000).length;
    const stock12Count = bins.filter((b) => b.stockLength === 12000).length;
    const totalStock = bins.reduce((s, b) => s + b.stockLength, 0);
    const totalRemnant = totalStock - demand;
    const lowerBound = demand; // 理论下界：原材总长不可能小于钢筋需求总长。

    return {
      d,
      itemCount: items.length,
      demandLength: demand,
      bins,
      stock9Count,
      stock12Count,
      stockCount: bins.length,
      totalStockLength: totalStock,
      totalRemnant,
      utilization: demand / totalStock,
      remnantRate: totalRemnant / totalStock,
      lowerBoundLength: lowerBound,
      gapToLowerBound: totalStock - lowerBound
    };
  }

  function optimizeNesting(itemsByD, project) {
    const results = [];
    Object.keys(itemsByD)
      .map(Number)
      .sort((a, b) => a - b)
      .forEach((d) => {
        const r = optimizeDiameter(d, itemsByD[d], project);
        if (r) results.push(r);
      });
    const summary = results.reduce((acc, r) => {
      acc.demandLength += r.demandLength;
      acc.totalStockLength += r.totalStockLength;
      acc.totalRemnant += r.totalRemnant;
      acc.stock9Count += r.stock9Count;
      acc.stock12Count += r.stock12Count;
      acc.stockCount += r.stockCount;
      acc.itemCount += r.itemCount;
      return acc;
    }, { demandLength: 0, totalStockLength: 0, totalRemnant: 0, stock9Count: 0, stock12Count: 0, stockCount: 0, itemCount: 0 });
    summary.utilization = summary.demandLength / summary.totalStockLength;
    summary.remnantRate = summary.totalRemnant / summary.totalStockLength;
    return { byDiameter: results, summary };
  }

  const RebarNest = { optimizeNesting, optimizeDiameter, costForLoad };
  global.RebarNest = RebarNest;
  if (typeof module !== 'undefined' && module.exports) module.exports = RebarNest;
})(typeof window !== 'undefined' ? window : globalThis);
