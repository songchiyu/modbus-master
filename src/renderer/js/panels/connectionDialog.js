// @ts-check
// 连接设置对话框：TCP / 串口 RTU 双链路，串口枚举，批量生成点位。
import { defaultPoint, defaultSlave } from '../../../shared/schema.js';
import { displayAddr } from '../../../shared/addressing.js';

/**
 * 打开连接设置对话框。
 * @param {any} conn 当前连接对象（会被就地修改）
 * @param {{ mb?:any, onApply: (conn:any)=>void }} hooks
 */
export function openConnectionDialog(conn, hooks = {}) {
  const mb = hooks.mb;
  const isRtu = conn.kind === 'rtu';
  const rtu = conn.rtu || {};
  const slave = (conn.slaves && conn.slaves[0]) || defaultSlave();

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal">
      <div class="modal-title">连接设置 — ${conn.name || '新连接'}</div>
      <div class="modal-body">
        <label>链路类型
          <select id="cd-kind">
            <option value="tcp" ${!isRtu ? 'selected' : ''}>TCP 网络</option>
            <option value="rtu" ${isRtu ? 'selected' : ''}>串口 RTU</option>
          </select>
        </label>
        <div id="cd-tcp" style="display:${!isRtu ? 'flex' : 'none'}">
          <div class="row2" style="width:100%">
            <label>主机/IP <input id="cd-host" value="${esc(conn.host || '192.168.10.10')}" /></label>
            <label>端口 <input id="cd-port" type="number" value="${conn.port ?? 502}" /></label>
          </div>
        </div>
        <div id="cd-rtu" style="display:${isRtu ? 'flex' : 'none'}">
          <div class="row2" style="width:100%">
            <label>串口
              <span style="display:flex;gap:6px">
                <select id="cd-port-path" style="flex:1"></select>
                <button id="cd-refresh-ports" class="btn btn-sm" type="button">刷新</button>
              </span>
            </label>
            <label>波特率
              <select id="cd-baud">
                ${[9600, 19200, 38400, 57600, 115200].map((b) => `<option ${(rtu.baudRate || 9600) === b ? 'selected' : ''}>${b}</option>`).join('')}
              </select>
            </label>
            <label>数据位
              <select id="cd-data">${[8, 7, 6, 5].map((d) => `<option ${(rtu.dataBits || 8) === d ? 'selected' : ''}>${d}</option>`).join('')}</select>
            </label>
            <label>停止位
              <select id="cd-stop">${[1, 2].map((s) => `<option ${(rtu.stopBits || 1) === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
            </label>
            <label>校验
              <select id="cd-parity">
                ${[['none', '无'], ['even', '偶'], ['odd', '奇']].map(([v, l]) => `<option value="${v}" ${(rtu.parity || 'none') === v ? 'selected' : ''}>${l}</option>`).join('')}
              </select>
            </label>
          </div>
        </div>
        <div class="row2">
          <label>从站ID <input id="cd-slave" type="number" min="1" max="247" value="${slave.slaveId ?? 1}" /></label>
          <label>轮询周期(ms) <input id="cd-poll" type="number" min="50" value="${conn.pollInterval ?? 1000}" /></label>
          <label>超时(ms) <input id="cd-timeout" type="number" min="50" value="${conn.timeoutMs ?? 3000}" /></label>
          <div class="checkbox-row" style="align-self:end"><input id="cd-autorec" type="checkbox" ${conn.autoReconnect !== false ? 'checked' : ''} /> 自动重连</div>
        </div>
        <fieldset class="gen">
          <legend>批量生成保持寄存器(FC03)点位</legend>
          <div class="row2">
            <label>起始地址(0基) <input id="cd-gstart" type="number" value="0" /></label>
            <label>数量 <input id="cd-gcount" type="number" value="100" /></label>
            <label>类型
              <select id="cd-gtype">
                <option value="uint16">uint16</option>
                <option value="int16">int16</option>
                <option value="float32">float32</option>
                <option value="int32">int32</option>
                <option value="uint32">uint32</option>
              </select>
            </label>
            <label>字节序
              <select id="cd-gorder">
                <option value="ABCD">ABCD</option>
                <option value="CDAB">CDAB</option>
                <option value="BADC">BADC</option>
                <option value="DCBA">DCBA</option>
              </select>
            </label>
          </div>
          <button id="cd-gen" class="btn" type="button">生成点位</button>
          <span id="cd-geninfo" class="hint"></span>
        </fieldset>
      </div>
      <div class="modal-foot">
        <button id="cd-cancel" class="btn">取消</button>
        <button id="cd-ok" class="btn btn-primary">确定</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const close = () => overlay.remove();
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

  const kindSel = overlay.querySelector('#cd-kind');
  const tcpBox = overlay.querySelector('#cd-tcp');
  const rtuBox = overlay.querySelector('#cd-rtu');
  kindSel.addEventListener('change', () => {
    const k = kindSel.value;
    tcpBox.style.display = k === 'tcp' ? 'flex' : 'none';
    rtuBox.style.display = k === 'rtu' ? 'flex' : 'none';
  });

  const portSel = overlay.querySelector('#cd-port-path');
  async function refreshPorts() {
    portSel.innerHTML = '<option value="">(加载中…)</option>';
    const ports = mb ? (await mb.listPorts()) : [];
    portSel.innerHTML = '';
    if (ports.length === 0) {
      portSel.innerHTML = '<option value="">(未发现串口)</option>';
      return;
    }
    for (const p of ports) {
      const opt = document.createElement('option');
      opt.value = p.path;
      opt.textContent = p.friendlyName && p.friendlyName !== p.path
        ? `${p.path} — ${p.friendlyName}`
        : p.path;
      portSel.appendChild(opt);
    }
    if (rtu.path && ports.some((p) => p.path === rtu.path)) portSel.value = rtu.path;
  }
  overlay.querySelector('#cd-refresh-ports').addEventListener('click', refreshPorts);
  if (isRtu) refreshPorts();

  overlay.querySelector('#cd-gen').addEventListener('click', () => {
    const start = parseInt(overlay.querySelector('#cd-gstart').value, 10) || 0;
    const count = Math.max(1, Math.min(1000, parseInt(overlay.querySelector('#cd-gcount').value, 10) || 1));
    const type = overlay.querySelector('#cd-gtype').value;
    const order = overlay.querySelector('#cd-gorder').value;
    const s = (conn.slaves && conn.slaves[0]) || defaultSlave();
    s.slaveId = parseInt(overlay.querySelector('#cd-slave').value, 10) || 1;
    s.points = [];
    for (let i = 0; i < count; i++) {
      s.points.push(defaultPoint({ slaveId: s.slaveId, fc: 3, addr: start + i, type, order }));
    }
    conn.slaves = [s];
    overlay.querySelector('#cd-geninfo').textContent = `已生成 ${count} 个点位，起始 ${displayAddr(3, start)}`;
  });

  overlay.querySelector('#cd-cancel').addEventListener('click', close);
  overlay.querySelector('#cd-ok').addEventListener('click', () => {
    const kind = kindSel.value;
    if (kind === 'rtu') {
      conn.kind = 'rtu';
      conn.rtu = {
        path: portSel.value,
        baudRate: parseInt(overlay.querySelector('#cd-baud').value, 10) || 9600,
        dataBits: parseInt(overlay.querySelector('#cd-data').value, 10) || 8,
        stopBits: parseInt(overlay.querySelector('#cd-stop').value, 10) || 1,
        parity: overlay.querySelector('#cd-parity').value || 'none',
      };
    } else {
      conn.kind = 'tcp';
      conn.host = overlay.querySelector('#cd-host').value.trim();
      conn.port = parseInt(overlay.querySelector('#cd-port').value, 10) || 502;
    }
    conn.pollInterval = parseInt(overlay.querySelector('#cd-poll').value, 10) || 1000;
    conn.timeoutMs = parseInt(overlay.querySelector('#cd-timeout').value, 10) || 3000;
    conn.autoReconnect = overlay.querySelector('#cd-autorec').checked;
    if (!conn.slaves || conn.slaves.length === 0) conn.slaves = [defaultSlave()];
    conn.slaves[0].slaveId = parseInt(overlay.querySelector('#cd-slave').value, 10) || 1;
    close();
    hooks.onApply(conn);
  });
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
