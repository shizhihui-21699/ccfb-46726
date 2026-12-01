/* 梁钢筋翻样引擎：查表、下料长度、接头布置、套裁优化。
   纯浏览器经典脚本，同时兼容 Node 断言测试。单位：mm。 */
(function (global) {
  'use strict';

  const SEISMIC_OPTIONS = [
    { value: 1, label: '一级抗震' },
    { value: 2, label: '二级抗震' },
    { value: 3, label: '三级抗震' },
    { value: 4, label: '四级抗震' }
  ];

  const CONCRETE_OPTIONS = ['C25', 'C30', 'C35', 'C40'];
  const DIAMETERS = [6, 8, 10, 12, 14, 16, 18, 20, 22, 25, 28, 32];

  // 示例查表基准：HRB400E 受拉钢筋基本锚固长度 lab 的常用取值（d 的倍数）。
  // 实际工程应以设计说明、GB 50010 及 16G101 图集/项目审定表为准。
  const ANCHOR_BASE_D = { C25: 40, C30: 35, C35: 32, C40: 29 };
  const SEISMIC_FACTOR = { 1: 1.15, 2: 1.15, 3: 1.05, 4: 1.0 };

  // 弯曲调整值（量度差值），单位 d。
  const BEND_ADJUST_D = { 30: 0.30, 45: 0.50, 60: 0.85, 90: 2.00, 135: 2.50 };

  // 弯钩增加长度（常用翻样系数，单位 d）。90° 弯折段长度由 bar.hookLegD 单独输入。
  const HOOK_ADD_D = {
    none: 0,
    '90': 3.50,
    '135': 11.90,
    '180': 6.25
  };

  const STOCK_LENGTHS = [9000, 12000];
  const MAX_STOCK = 12000;
  const DEFAULT_MAX_JOINT_RATIO = 0.5;

  const SAMPLE_DATA = {
    project: {
      name: '示例工程 · 3#楼框架梁配筋',
      seismic: 2,
      concrete: 'C30',
      rebarGrade: 'HRB400E',
      cover: 20,
      stockLengths: [9000, 12000],
      sawKerf: 0,
      maxJointRatio: 0.5,
      connection: 'mechanical', // mechanical | lap
      mechanicalZoneD: 35,
      lapSeismicFactor: 1.4,    // 接头面积率≤50% 时，llE ≈ 1.4 laE
      lapZoneFactor: 1.3        // 绑扎搭接连接区段 = 1.3 llE
    },
    beams: [
      {
        id: 'KL1', code: 'KL1(3)', name: '1#框架梁',
        width: 300, height: 700,
        clearSpans: [6000, 6000, 6000],
        supportWidths: [400, 500, 500, 400],
        seismic: 2, concrete: 'C30'
      },
      {
        id: 'KL2', code: 'KL2(2)', name: '2#框架梁',
        width: 300, height: 600,
        clearSpans: [7200, 6600],
        supportWidths: [400, 500, 400],
        seismic: 2, concrete: 'C30'
      },
      {
        id: 'KL3', code: 'KL3(1)', name: '3#框架梁',
        width: 250, height: 600,
        clearSpans: [5400],
        supportWidths: [350, 350],
        seismic: 3, concrete: 'C35'
      },
      {
        id: 'KL4', code: 'KL4(1)', name: '4#连梁',
        width: 250, height: 500,
        clearSpans: [3600],
        supportWidths: [300, 300],
        seismic: 2, concrete: 'C30'
      }
    ],
    bars: [
      // KL1：19.8m 总长，上部 6Φ20 通长，单根下料约 22.07m，必须机械接头并错开。
      { id: 'KL1-T1', beamId: 'KL1', mark: '①', name: '上部通长筋', role: 'top', shape: 'long-90', d: 20, count: 6, L: 19800, hookLegD: 15 },
      { id: 'KL1-B1', beamId: 'KL1', mark: '②', name: '下部通长筋', role: 'bottom', shape: 'long-90', d: 22, count: 4, L: 19800, hookLegD: 15 },
      { id: 'KL1-W1', beamId: 'KL1', mark: '③', name: '侧面构造腰筋', role: 'waist', shape: 'straight-anchor', d: 14, count: 4, L: 19800 },
      { id: 'KL1-H1', beamId: 'KL1', mark: '④', name: '主次梁交接吊筋', role: 'hanger', shape: 'bent45', d: 20, count: 6, straightSum: 698, rise: 560 },
      { id: 'KL1-N1', beamId: 'KL1', mark: '⑤', name: '支座负筋', role: 'top', shape: 'straight', d: 22, count: 4, length: 1400 },
      { id: 'KL1-S1', beamId: 'KL1', mark: '⑥', name: '加密/非加密箍筋', role: 'stirrup', shape: 'stirrup', d: 8, count: 42 },

      // KL2：15.1m 总长，下部 4Φ22 通长，单根约 17.60m，跨中接头分两批错开。
      { id: 'KL2-B1', beamId: 'KL2', mark: '①', name: '下部通长筋', role: 'bottom', shape: 'long-90', d: 22, count: 4, L: 15100, hookLegD: 15 },
      { id: 'KL2-N1', beamId: 'KL2', mark: '②', name: '支座负筋', role: 'top', shape: 'straight', d: 22, count: 4, length: 1700 },
      { id: 'KL2-T1', beamId: 'KL2', mark: '③', name: '上部通长筋', role: 'top', shape: 'long-90', d: 18, count: 4, L: 15100, hookLegD: 15 },
      { id: 'KL2-S1', beamId: 'KL2', mark: '④', name: '箍筋', role: 'stirrup', shape: 'stirrup', d: 8, count: 30 },
      { id: 'KL2-L1', beamId: 'KL2', mark: '⑤', name: '侧面拉筋', role: 'tie', shape: 'tie-135', d: 8, count: 24 },

      // KL3：三级抗震、C35，用于展示锚固表随抗震/混凝土/直径变化。
      { id: 'KL3-T1', beamId: 'KL3', mark: '①', name: '上部通长筋', role: 'top', shape: 'long-90', d: 16, count: 4, L: 6100, hookLegD: 15 },
      { id: 'KL3-B1', beamId: 'KL3', mark: '②', name: '下部主筋', role: 'bottom', shape: 'long-90', d: 18, count: 3, L: 6100, hookLegD: 15 },
      { id: 'KL3-S1', beamId: 'KL3', mark: '③', name: '箍筋', role: 'stirrup', shape: 'stirrup', d: 10, count: 18 },
      { id: 'KL3-L1', beamId: 'KL3', mark: '④', name: '侧面拉筋', role: 'tie', shape: 'tie-135', d: 8, count: 12 },

      // KL4：小跨连梁，数据用于同直径 pooled 套裁。
      { id: 'KL4-T1', beamId: 'KL4', mark: '①', name: '连梁上下筋', role: 'top', shape: 'long-90', d: 16, count: 4, L: 4200, hookLegD: 15 },
      { id: 'KL4-S1', beamId: 'KL4', mark: '②', name: '连梁箍筋', role: 'stirrup', shape: 'stirrup', d: 8, count: 14 }
    ]
  };

  function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }
  function ceilMm(n) { return Math.ceil(n - 1e-9); }
  function round1(n) { return Math.round(n * 10) / 10; }
  function fmtMm(n) { return String(Math.round(n)); }
  function fmtM(n, digits) { return (n / 1000).toFixed(digits == null ? 2 : digits); }

  function anchorageLength(params) {
    const concrete = params.concrete || 'C30';
    const seismic = Number(params.seismic || 2);
    const d = Number(params.d || 12);
    const baseD = ANCHOR_BASE_D[concrete] || ANCHOR_BASE_D.C30;
    const seismicFactor = SEISMIC_FACTOR[seismic] || 1;
    const diameterFactor = d > 25 ? 1.1 : 1;
    const laEd = baseD * seismicFactor * diameterFactor;
    return {
      laE: ceilMm(laEd * d),
      laEd: round1(laEd),
      baseD,
      seismicFactor,
      diameterFactor
    };
  }

  function buildAnchorTable() {
    const table = {};
    CONCRETE_OPTIONS.forEach((c) => {
      table[c] = {};
      SEISMIC_OPTIONS.forEach((s) => {
        table[c][s.value] = {};
        DIAMETERS.forEach((d) => {
          table[c][s.value][d] = anchorageLength({ concrete: c, seismic: s.value, d }).laE;
        });
      });
    });
    return table;
  }

  const RebarData = {
    SEISMIC_OPTIONS, CONCRETE_OPTIONS, DIAMETERS,
    ANCHOR_BASE_D, SEISMIC_FACTOR, BEND_ADJUST_D, HOOK_ADD_D,
    STOCK_LENGTHS, MAX_STOCK, DEFAULT_MAX_JOINT_RATIO,
    SAMPLE_DATA, buildAnchorTable,
    clamp, ceilMm, round1, fmtMm, fmtM, anchorageLength
  };

  global.RebarData = RebarData;
  if (typeof module !== 'undefined' && module.exports) module.exports = RebarData;
})(typeof window !== 'undefined' ? window : globalThis);
