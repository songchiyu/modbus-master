// 数据网格面板：展示点位、就地解码、字节序切换即时重算、量程换算、报警高亮。
// 只更新变化的单元格，百级点位无压力；千级点位后续叠加虚拟滚动。
import { TYPES, ORDERS_BY_REGS } from '../../../shared/dataTypes.js';
import { displayAddr } from '../../../shared/addressing.js';
import { mapResults } from '../../../shared/pointMap.js';
import { applyScaling, alarmLevel } from '../../../shared/scaling.js';

/**
 * @param {HTMLElement} container
 * @param {{ onChangeOrder?: (p:any)=>void, onWrite?: (p:any)=>void, onEditPoint?: (p:any)=>void }} hooks
 */
export function createDataGrid(container, hooks = {}) {
  let points = [];
  const rows = new Map();         // pointId -> { tr, p, cells }
  let lastResults = [];

  function build(points_) {
    points = points_;
    container.innerHTML = '';
    rows.clear();
    lastResults = [];

    const table = document.createElement('table');
    table.className = 'grid-table';
    table.innerHTML = `
      <thead><tr>
        <th>#</th><th>别名</th><th>Modbus地址</th><th>类型</th>
        <th class="col-order">字节序</th><th>原始(hex)</th><th>工程量值</th><th>报警</th><th>状态</th>
      </tr></thead>`;
    const tbody = document.createElement('tbody');

    points.forEach((p, i) => {
      const tr = document.createElement('tr');
      tr.dataset.id = p.id;
      const c = {};
      const mk = (txt, cls) => { const td = document.createElement('td'); if (cls) td.className = cls; td.textContent = txt; return td; };
      tr.appendChild(mk(String(i + 1), 'col-idx'));
      c.alias = mk(p.alias || '(未命名)', 'col-alias col-edit');
      c.alias.title = '点击编辑量程 / 报警';
      c.alias.addEventListener('click', () => hooks.onEditPoint && hooks.onEditPoint(p));
      tr.appendChild(c.alias);
      c.addr = mk(displayAddr(p.fc, p.addr), 'col-addr');
      tr.appendChild(c.addr);
      c.type = mk(p.type, 'col-type');
      tr.appendChild(c.type);
      c.order = mk(p.order || '-', 'col-order');
      c.order.title = '点击切换字节序（即时重算）';
      c.order.addEventListener('click', () => cycleOrder(p.id));
      tr.appendChild(c.order);
      c.raw = mk('—', 'col-raw');
      tr.appendChild(c.raw);
      c.value = mk('—', 'col-value');
      c.value.title = '双击写入';
      c.value.addEventListener('dblclick', () => hooks.onWrite && hooks.onWrite(p));
      tr.appendChild(c.value);
      c.alarm = mk('', 'col-alarm');
      tr.appendChild(c.alarm);
      c.status = mk('', 'col-status');
      tr.appendChild(c.status);
      rows.set(p.id, { tr, p, cells: c });
      tbody.appendChild(tr);
    });

    table.appendChild(tbody);
    container.appendChild(table);
  }

  function applyData(e) {
    if (!e || !e.results) return;
    lastResults = e.results;
    const mapped = mapResults(points, e.results);

    for (const p of points) {
      const row = rows.get(p.id);
      if (!row) continue;
      const m = mapped.get(p.id);
      if (!m || !m.ok) {
        row.cells.raw.textContent = '—';
        row.cells.value.textContent = '—';
        row.cells.alarm.textContent = '';
        row.cells.alarm.className = 'col-alarm';
        row.cells.status.textContent = '×';
        row.cells.status.className = 'col-status bad';
        continue;
      }
      const scaled = applyScaling(m.value, p.scaling);
      const alarm = alarmLevel(scaled, p.alarm);
      row.cells.raw.textContent = m.raw.map((v) => '0x' + (v & 0xFFFF).toString(16).padStart(4, '0')).join(' ');
      row.cells.value.textContent = Number.isFinite(scaled) ? trimNum(scaled) : '—';
      row.cells.alarm.textContent = alarm === 'normal' ? '' : alarm.toUpperCase();
      row.cells.alarm.className = 'col-alarm ' + alarm;
      row.cells.status.textContent = '●';
      row.cells.status.className = 'col-status ok';
    }
  }

  function cycleOrder(pointId) {
    const row = rows.get(pointId);
    if (!row) return;
    const p = row.p;
    const opts = ORDERS_BY_REGS[(TYPES[p.type] && TYPES[p.type].regs) || 1] || ['-'];
    if (opts.length <= 1) return;
    const i = opts.indexOf(p.order);
    p.order = opts[(i + 1) % opts.length];
    row.cells.order.textContent = p.order;
    if (hooks.onChangeOrder) hooks.onChangeOrder(p);
    // 用缓存的原始寄存器即时重算，无需重新轮询
    applyData({ results: lastResults });
  }

  function refreshOrders() {
    for (const { p, cells } of rows.values()) cells.order.textContent = p.order || '-';
  }

  return { build, applyData, cycleOrder, refreshOrders };
}

/** 去掉多余小数尾零，避免 50.000000 */
function trimNum(v) {
  if (!Number.isFinite(v)) return '—';
  const s = Number(v.toFixed(6));
  return String(s);
}
