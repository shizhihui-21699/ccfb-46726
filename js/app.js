/* Vue 3 页面交互层：无构建步骤，直接由 index.html 以经典脚本加载。 */
(function () {
  'use strict';

  const RebarData = window.RebarData;
  const RebarCalc = window.RebarCalc;
  const RebarEngine = window.RebarEngine;
  const { createApp } = window.Vue;

  const PALETTE = [
    '#0b5f8f', '#c2571b', '#15803d', '#7c3aed', '#be123c',
    '#0f766e', '#a16207', '#4338ca', '#9d174d', '#0369a1',
    '#9a3412', '#166534'
  ];

  function cloneSample() {
    return JSON.parse(JSON.stringify(RebarEngine.SAMPLE_DATA));
  }

  const ShapeDiagram = {
    props: {
      calc: { type: Object, required: true }
    },
    template: `
      <svg class="shape-svg" viewBox="0 0 260 150" role="img" :aria-label="calc.label">
        <g v-if="calc.shape === 'long-90'">
          <path class="line" d="M30 72 H230 M30 72 V116 M230 72 V116"></path>
          <circle cx="30" cy="72" r="6" fill="#fff" stroke="#c2571b" stroke-width="3"></circle>
          <circle cx="230" cy="72" r="6" fill="#fff" stroke="#c2571b" stroke-width="3"></circle>
          <path class="dim" d="M30 52 H230 M30 47 V57 M230 47 V57"></path>
          <text x="130" y="45" text-anchor="middle">梁体 L={{ calc.axisLength }}</text>
          <text x="30" y="134" text-anchor="middle">90°/15d</text>
          <text x="230" y="134" text-anchor="middle">90°/15d</text>
        </g>
        <g v-else-if="calc.shape === 'straight-anchor'">
          <path class="line" d="M24 78 H236"></path>
          <path class="bend" d="M24 62 V94 M236 62 V94"></path>
          <path class="dim" d="M54 108 H206 M54 103 V113 M206 103 V113"></path>
          <text x="130" y="128" text-anchor="middle">L + 2×laE = {{ calc.length }}</text>
          <text x="24" y="54" text-anchor="middle">laE</text>
          <text x="236" y="54" text-anchor="middle">laE</text>
        </g>
        <g v-else-if="calc.shape === 'stirrup'">
          <rect x="58" y="38" width="142" height="74" rx="9" class="line"></rect>
          <path class="bend" d="M190 38 V22 Q190 14 198 14 H207"></path>
          <path class="bend" d="M202 38 V26 Q202 18 210 18 H219"></path>
          <circle cx="58" cy="38" r="4" fill="#fff" stroke="#c2571b" stroke-width="2.5"></circle>
          <circle cx="200" cy="112" r="4" fill="#fff" stroke="#c2571b" stroke-width="2.5"></circle>
          <text x="129" y="80" text-anchor="middle">b×h 封闭箍</text>
          <text x="130" y="134" text-anchor="middle">135°抗震弯钩 · {{ calc.length }}mm</text>
        </g>
        <g v-else-if="calc.shape === 'tie-135'">
          <path class="line" d="M48 78 H212"></path>
          <path class="bend" d="M48 78 L32 62 M48 78 Q38 78 38 68"></path>
          <path class="bend" d="M212 78 L228 62 M212 78 Q222 78 222 68"></path>
          <text x="130" y="108" text-anchor="middle">135°拉筋 · {{ calc.length }}mm</text>
        </g>
        <g v-else-if="calc.shape === 'bent45'">
          <path class="line" d="M28 108 H92 L148 52 H232"></path>
          <circle cx="92" cy="108" r="5" fill="#fff" stroke="#c2571b" stroke-width="3"></circle>
          <circle cx="148" cy="52" r="5" fill="#fff" stroke="#c2571b" stroke-width="3"></circle>
          <path class="dim" d="M104 108 L154 58"></path>
          <text x="130" y="134" text-anchor="middle">45°弯起 · {{ calc.length }}mm</text>
        </g>
        <g v-else>
          <path class="line" d="M34 76 H226"></path>
          <path class="bend" d="M34 60 V92 M226 60 V92"></path>
          <text x="130" y="112" text-anchor="middle">直料 {{ calc.length }}mm</text>
        </g>
      </svg>
    `
  };

  createApp({
    components: { 'rebar-shape': ShapeDiagram },
    data() {
      return {
        RebarData,
        raw: cloneSample(),
        activeTab: 'cut',
        tableSeismic: 2,
        tableConcrete: 'C30',
        search: '',
        beamFilter: 'all',
        dFilter: 0,
        longOnly: false,
        expandedId: null,
        jsonText: JSON.stringify(RebarEngine.SAMPLE_DATA, null, 2),
        jsonError: '',
        jsonEdited: false,
        toast: { show: false, message: '' },
        toastTimer: null
      };
    },
    computed: {
      plan() {
        return RebarEngine.computePlan(this.raw);
      },
      summary() {
        return this.plan.summary;
      },
      connection() {
        return this.plan.connection;
      },
      project() {
        return this.plan.project;
      },
      diameterOptions() {
        return Array.from(new Set(this.plan.calcs.map((c) => c.d))).sort((a, b) => a - b);
      },
      filteredCalcs() {
        const q = this.search.trim().toLowerCase();
        return this.plan.calcs.filter((c) => {
          if (this.beamFilter !== 'all' && c.beamId !== this.beamFilter) return false;
          if (this.dFilter && Number(this.dFilter) !== c.d) return false;
          if (this.longOnly && !c.needsSplice) return false;
          if (q) {
            const hay = [c.id, c.beamCode, c.beamName, c.mark, c.name, c.label].join(' ').toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });
      },
      visibleChecks() {
        return this.plan.checks.filter((c) => c.level === 'fail' || c.type === 'summary');
      }
    },
    methods: {
      fmtM(n, digits) {
        return RebarData.fmtM(Number(n) || 0, digits == null ? 2 : digits);
      },
      roleLabel(role) {
        return RebarCalc.roleLabel(role);
      },
      pct(value, total) {
        const t = Number(total) || 0;
        return t ? (Number(value) / t) * 100 : 0;
      },
      segWidth(length, stockLength) {
        return (Number(length) / Number(stockLength)) * 100;
      },
      segColor(item) {
        const key = String((item && (item.beamId || item.barId)) || 'rebar');
        let hash = 0;
        for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) | 0;
        return PALETTE[Math.abs(hash) % PALETTE.length];
      },
      toggleRow(id) {
        this.expandedId = this.expandedId === id ? null : id;
      },
      splicePlan(id) {
        return this.plan.splicePlans[id] || { groups: [] };
      },
      timelineGroups(beamId) {
        const groups = [];
        this.plan.calcs.forEach((c) => {
          if (c.beamId === beamId && c.needsSplice) {
            this.plan.splicePlans[c.id].groups.forEach((g) => groups.push(g));
          }
        });
        return groups;
      },
      selectDataTab() {
        this.activeTab = 'data';
        if (!this.jsonEdited) this.syncJson(false);
      },
      syncJson(notify) {
        this.jsonText = JSON.stringify(this.raw, null, 2);
        this.jsonError = '';
        this.jsonEdited = false;
        if (notify !== false) this.showToast('当前页面参数已同步到 JSON 编辑器');
      },
      applyJson() {
        try {
          const parsed = JSON.parse(this.jsonText);
          if (!parsed || !Array.isArray(parsed.beams) || !Array.isArray(parsed.bars)) {
            throw new Error('JSON 顶层必须包含 beams 数组和 bars 数组');
          }
          parsed.project = Object.assign({}, cloneSample().project, parsed.project || {});
          this.raw = parsed;
          this.jsonError = '';
          this.jsonEdited = false;
          this.expandedId = null;
          this.tableSeismic = Number(parsed.project.seismic) || 2;
          this.tableConcrete = parsed.project.concrete || 'C30';
          this.showToast('JSON 已应用，下料单与套裁方案已重算');
        } catch (err) {
          this.jsonError = 'JSON 解析失败：' + err.message;
        }
      },
      resetSample() {
        this.raw = cloneSample();
        this.jsonText = JSON.stringify(RebarEngine.SAMPLE_DATA, null, 2);
        this.jsonError = '';
        this.jsonEdited = false;
        this.tableSeismic = this.raw.project.seismic;
        this.tableConcrete = this.raw.project.concrete;
        this.beamFilter = 'all';
        this.dFilter = 0;
        this.search = '';
        this.longOnly = false;
        this.expandedId = null;
        this.showToast('已恢复内置示例梁数据');
      },
      showToast(message) {
        this.toast.message = message;
        this.toast.show = true;
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => { this.toast.show = false; }, 2800);
      },
      downloadCsv(filename, csv) {
        try {
          RebarEngine.downloadText(filename, csv);
          this.showToast('CSV 已生成并开始下载');
        } catch (err) {
          this.showToast('导出失败：' + err.message);
        }
      },
      exportCutting() {
        this.downloadCsv('梁钢筋下料单.csv', RebarEngine.exportCuttingCsv(this.plan));
      },
      exportNesting() {
        this.downloadCsv('梁钢筋套裁方案.csv', RebarEngine.exportNestingCsv(this.plan));
      },
      exportSplice() {
        this.downloadCsv('钢筋接头合规表.csv', RebarEngine.exportSpliceCsv(this.plan));
      },
      printPage() {
        window.print();
      }
    }
  }).mount('#app');
})();
