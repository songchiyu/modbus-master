// @ts-check
// 实时趋势图（uPlot）：选择任意点位，滚动窗口展示最近 N 个采样值。
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { mapResults } from '../../../shared/pointMap.js';
import { displayAddr } from '../../../shared/addressing.js';

const MAX_SAMPLES = 600;

/**
 * @param {HTMLElement} container
 */
export function createTrendChart(container) {
  /** @type {HTMLSelectElement|null} */
  const select = document.getElementById('chart-select');
  /** @type {HTMLButtonElement|null} */
  const pauseBtn = document.getElementById('chart-pause');
  /** @type {HTMLButtonElement|null} */
  const clearBtn = document.getElementById('chart-clear');

  let points = [];
  let selectedId = null;
  let paused = false;
  let u = null;
  const times = [];
  const values = [];

  function buildSelect() {
    if (!select) return;
    select.innerHTML = '';
    for (const p of points) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = `${p.alias || '(未命名)'} ${displayAddr(p.fc, p.addr)}`;
      select.appendChild(opt);
    }
    if (points.length > 0 && !points.some((p) => p.id === selectedId)) {
      selectedId = points[0].id;
    }
    if (points.length === 0) selectedId = null;
    select.value = selectedId || '';
  }

  function ensureChart() {
    if (u) return;
    const w = container.clientWidth || 640;
    const h = container.clientHeight || 240;
    u = new uPlot({
      width: w,
      height: h,
      legend: { show: true, live: true },
      series: [
        {},
        { label: '值', stroke: '#3B82F6', width: 1.5, spanGaps: true },
      ],
      axes: [
        { stroke: '#8A91A0', grid: { stroke: '#232833' }, font: '11px Consolas, monospace' },
        { stroke: '#8A91A0', grid: { stroke: '#232833' }, font: '11px Consolas, monospace' },
      ],
      cursor: { stroke: '#22C55E', points: { size: 4 } },
      scales: { x: { time: true }, y: { auto: true } },
    }, times, [values]);
    window.addEventListener('resize', () => {
      if (u) u.setSize({ width: container.clientWidth || w, height: container.clientHeight || h });
    });
  }

  function clear() {
    times.length = 0;
    values.length = 0;
    if (u) u.setData([times, values]);
  }

  function setPoints(points_) {
    points = points_;
    buildSelect();
    clear();
  }

  function onData(e) {
    if (paused || !selectedId || !e.results) return;
    const mapped = mapResults(points, e.results);
    const m = mapped.get(selectedId);
    if (!m || !m.ok || !Number.isFinite(m.value)) return;
    times.push((e.ts || Date.now()) / 1000);
    values.push(m.value);
    if (times.length > MAX_SAMPLES) { times.shift(); values.shift(); }
    ensureChart();
    u.setData([times, values]);
  }

  if (select) select.addEventListener('change', () => { selectedId = select.value || null; clear(); });
  if (pauseBtn) pauseBtn.addEventListener('click', () => {
    paused = !paused;
    pauseBtn.textContent = paused ? '▶ 继续' : '⏸ 暂停';
  });
  if (clearBtn) clearBtn.addEventListener('click', clear);

  return { setPoints, onData };
}
