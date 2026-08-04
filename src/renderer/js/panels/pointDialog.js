// @ts-check
// 点位参数对话框：别名 / 地址 / 类型 / 字节序 + 量程换算 + 报警监视。
import { TYPE_LIST, TYPES, ORDERS_BY_REGS } from '../../../shared/dataTypes.js';
import { displayAddr } from '../../../shared/addressing.js';

/**
 * @param {any} point 点位对象（就地修改）
 * @param {{ onApply?: (p:any)=>void }} hooks
 */
export function openPointDialog(point, hooks = {}) {
  const regs = (TYPES[point.type] && TYPES[point.type].regs) || 1;
  const orderOpts = ORDERS_BY_REGS[regs] || ['-'];
  const sc = point.scaling || { mode: 'none' };
  const al = point.alarm || { enabled: false };

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal">
      <div class="modal-title">点位参数 — ${displayAddr(point.fc, point.addr)}</div>
      <div class="modal-body">
        <label>别名 <input id="pd-alias" value="${esc(point.alias || '')}" /></label>
        <div class="row2">
          <label>从站ID <input id="pd-slave" type="number" min="1" max="247" value="${point.slaveId ?? 1}" /></label>
          <label>功能码
            <select id="pd-fc">
              <option value="1" ${point.fc === 1 ? 'selected' : ''}>FC01 线圈</option>
              <option value="2" ${point.fc === 2 ? 'selected' : ''}>FC02 离散输入</option>
              <option value="3" ${point.fc === 3 ? 'selected' : ''}>FC03 保持寄存器</option>
              <option value="4" ${point.fc === 4 ? 'selected' : ''}>FC04 输入寄存器</option>
            </select>
          </label>
          <label>地址(0基) <input id="pd-addr" type="number" min="0" value="${point.addr}" /></label>
          <label>类型
            <select id="pd-type">${TYPE_LIST.map((t) => `<option ${t === point.type ? 'selected' : ''}>${t}</option>`).join('')}</select>
          </label>
          <label>字节序
            <select id="pd-order">${orderOpts.map((o) => `<option ${o === (point.order || 'ABCD') ? 'selected' : ''}>${o}</option>`).join('')}</select>
          </label>
        </div>
        <fieldset class="border">
          <legend>量程换算</legend>
          <label>模式
            <select id="pd-sc-mode">
              <option value="none" ${(sc.mode || 'none') === 'none' ? 'selected' : ''}>无</option>
              <option value="linear" ${sc.mode === 'linear' ? 'selected' : ''}>线性 raw×scale+offset</option>
              <option value="mA" ${sc.mode === 'mA' ? 'selected' : ''}>4-20mA 换算</option>
            </select>
          </label>
          <div id="pd-sc-linear" class="row2" style="display:${sc.mode === 'linear' ? 'grid' : 'none'}">
            <label>scale <input id="pd-scale" type="number" step="any" value="${sc.scale ?? 1}" /></label>
            <label>offset <input id="pd-offset" type="number" step="any" value="${sc.offset ?? 0}" /></label>
          </div>
          <div id="pd-sc-ma" class="row2" style="display:${sc.mode === 'mA' ? 'grid' : 'none'}">
            <label>rawLo <input id="pd-rawlo" type="number" value="${sc.rawLo ?? 4000}" /></label>
            <label>rawHi <input id="pd-rawhi" type="number" value="${sc.rawHi ?? 20000}" /></label>
            <label>engLo <input id="pd-englo" type="number" step="any" value="${sc.engLo ?? 0}" /></label>
            <label>engHi <input id="pd-enghi" type="number" step="any" value="${sc.engHi ?? 100}" /></label>
          </div>
        </fieldset>
        <fieldset class="border">
          <legend>报警监视</legend>
          <div class="checkbox-row"><input id="pd-al-enabled" type="checkbox" ${al.enabled ? 'checked' : ''} /> 启用报警</div>
          <div class="row2">
            <label>LL 低低 <input id="pd-al-ll" type="number" step="any" value="${al.ll ?? ''}" /></label>
            <label>LO 低 <input id="pd-al-lo" type="number" step="any" value="${al.lo ?? ''}" /></label>
            <label>HI 高 <input id="pd-al-hi" type="number" step="any" value="${al.hi ?? ''}" /></label>
            <label>HH 高高 <input id="pd-al-hh" type="number" step="any" value="${al.hh ?? ''}" /></label>
            <label>死区 <input id="pd-al-db" type="number" step="any" value="${al.deadband ?? 0}" /></label>
          </div>
        </fieldset>
      </div>
      <div class="modal-foot">
        <button id="pd-cancel" class="btn">取消</button>
        <button id="pd-ok" class="btn btn-primary">保存</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const close = () => overlay.remove();
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

  const typeSel = overlay.querySelector('#pd-type');
  const orderSel = overlay.querySelector('#pd-order');
  const scMode = overlay.querySelector('#pd-sc-mode');
  const scLinear = overlay.querySelector('#pd-sc-linear');
  const scMa = overlay.querySelector('#pd-sc-ma');

  function refreshOrder() {
    const t = typeSel.value;
    const n = (TYPES[t] && TYPES[t].regs) || 1;
    const opts = ORDERS_BY_REGS[n] || ['-'];
    const cur = opts.includes(orderSel.value) ? orderSel.value : 'ABCD';
    orderSel.innerHTML = opts.map((o) => `<option ${o === cur ? 'selected' : ''}>${o}</option>`).join('');
  }
  typeSel.addEventListener('change', refreshOrder);
  scMode.addEventListener('change', () => {
    scLinear.style.display = scMode.value === 'linear' ? 'grid' : 'none';
    scMa.style.display = scMode.value === 'mA' ? 'grid' : 'none';
  });

  overlay.querySelector('#pd-cancel').addEventListener('click', close);
  overlay.querySelector('#pd-ok').addEventListener('click', () => {
    point.alias = overlay.querySelector('#pd-alias').value.trim();
    point.slaveId = parseInt(overlay.querySelector('#pd-slave').value, 10) || 1;
    point.fc = parseInt(overlay.querySelector('#pd-fc').value, 10) || 3;
    point.addr = parseInt(overlay.querySelector('#pd-addr').value, 10) || 0;
    point.type = typeSel.value;
    point.order = orderSel.value;
    point.scaling = buildScaling(overlay, scMode.value);
    point.alarm = buildAlarm(overlay);
    close();
    if (hooks.onApply) hooks.onApply(point);
  });
}

function buildScaling(o, mode) {
  const num = (id) => Number.parseFloat(o.querySelector(id).value);
  if (mode === 'linear') {
    return { mode, scale: num('#pd-scale') || 1, offset: num('#pd-offset') || 0 };
  }
  if (mode === 'mA') {
    return {
      mode,
      rawLo: num('#pd-rawlo') || 4000,
      rawHi: num('#pd-rawhi') || 20000,
      engLo: num('#pd-englo') || 0,
      engHi: num('#pd-enghi') || 100,
    };
  }
  return { mode: 'none' };
}

function buildAlarm(o) {
  const enabled = o.querySelector('#pd-al-enabled').checked;
  if (!enabled) return { enabled: false };
  const num = (id) => { const v = Number.parseFloat(o.querySelector(id).value); return Number.isFinite(v) ? v : undefined; };
  return {
    enabled: true,
    ll: num('#pd-al-ll'),
    lo: num('#pd-al-lo'),
    hi: num('#pd-al-hi'),
    hh: num('#pd-al-hh'),
    deadband: num('#pd-al-db') ?? 0,
  };
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
