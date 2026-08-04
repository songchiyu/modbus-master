// MBMaster 渲染主逻辑：数据网格 + 实时趋势 + 工程 / 连接 / 写入 / CSV 录制。
import { mb } from './ipcClient.js';
import { defaultConnection, defaultPoint } from '../../shared/schema.js';
import { createDataGrid } from './panels/dataGrid.js';
import { openConnectionDialog } from './panels/connectionDialog.js';
import { openWriteDialog } from './panels/writeDialog.js';
import { openPointDialog } from './panels/pointDialog.js';
import { createTrendChart } from './widgets/trendChart.js';

const state = {
  project: null,
  connId: null,
  connected: false,
  recording: false,
  tx: 0,
  rx: 0,
};

const logView = document.getElementById('logView');
function log(level, msg) {
  const t = new Date().toLocaleTimeString();
  const div = document.createElement('div');
  div.className = 'log-line ' + (level || 'info');
  div.textContent = `[${t}] ${String(level).toUpperCase()} ${msg}`;
  logView.appendChild(div);
  while (logView.childNodes.length > 3000) logView.removeChild(logView.firstChild);
  logView.scrollTop = logView.scrollHeight;
}
function clearLog() { logView.innerHTML = ''; }

function setStatus(s) { document.getElementById('statusbar').textContent = s; }
function setConnState(label, cls) {
  const el = document.getElementById('connState');
  el.textContent = label;
  el.className = 'conn-state' + (cls ? ' ' + cls : '');
}

function flatten(project) {
  const out = [];
  for (const conn of project.connections || []) {
    for (const slv of conn.slaves || []) {
      for (const pt of slv.points || []) {
        out.push({ ...pt, slaveId: pt.slaveId ?? slv.slaveId });
      }
    }
  }
  return out;
}

const grid = createDataGrid(document.getElementById('dataView'), {
  onWrite: (p) => openWriteDialog({ connId: state.connId, point: p, mb }, {}),
  onChangeOrder: (p) => {
    log('info', `点位 ${p.alias || p.id} 字节序切到 ${p.order}`);
  },
  onEditPoint: (p) => openPointDialog(p, {
    onApply: async () => {
      await mb.setProject(state.project);
      rebuildGrid();
      if (state.connected) {
        try { await mb.connect(state.connId); log('info', '点位变更，已重新连接'); }
        catch (err) { log('error', '点位变更后重连失败: ' + err.message); }
      }
      log('info', `点位参数已更新：${p.alias || p.id}`);
    },
  }),
});

const chart = createTrendChart(document.getElementById('trend-wrap'));

function rebuildGrid() {
  const pts = flatten(state.project);
  grid.build(pts);
  chart.setPoints(pts);
}

async function buildDefaultProject() {
  // 默认工程直接指向用户的真实设备：井口 200SMART @ 192.168.10.10:502
  const conn = defaultConnection({ name: '200SMART@井口', host: '192.168.10.10', port: 502 });
  const slave = conn.slaves[0];
  slave.slaveId = 1; slave.name = '井口从站';
  slave.points = [];
  for (let i = 0; i < 100; i++) {
    slave.points.push(defaultPoint({ slaveId: 1, fc: 3, addr: i, type: 'uint16' }));
  }
  slave.points.push(defaultPoint({ alias: '液位', slaveId: 1, fc: 3, addr: 200, type: 'float32', order: 'ABCD' }));
  return { schemaVersion: 1, name: '井口默认工程', connections: [conn] };
}

async function loadProject(project) {
  state.project = project;
  state.connId = (project?.connections && project.connections[0]?.id) || null;
  await mb.setProject(project);
  rebuildGrid();
  log('info', `已载入工程「${project?.name || '未命名'}」, ${flatten(project).length} 个点位`);
}

async function stopRecording(auto) {
  if (!state.recording) return;
  const res = await mb.stopRecord({ id: state.connId }).catch(() => ({ rows: 0 }));
  state.recording = false;
  const btn = document.getElementById('btnRecord');
  btn.textContent = '开始记录';
  btn.classList.remove('recording');
  log('ok', (auto ? '连接断开，自动停止记录' : '停止记录') + `，共 ${res.rows} 行`);
}

async function init() {
  mb.on(mb.CH.data, (e) => {
    if (e.type && String(e.type).startsWith('scan')) {
      log('info', '扫描到从站: ' + JSON.stringify(e.found));
      return;
    }
    if (e.connId !== state.connId) return;
    grid.applyData(e);
    chart.onData(e);
  });
  mb.on(mb.CH.connState, (e) => {
    if (e.connId !== state.connId) return;
    if (e.state === 'connected') {
      state.connected = true;
      setConnState('已连接', 'on');
    } else if (e.state === 'reconnecting') {
      setConnState('重连中…', 'reconnecting');
    } else {
      state.connected = false;
      setConnState('已断开', '');
      if (state.recording) stopRecording(true);
    }
    if (e.reconnected) log('ok', '链路自动重连成功');
    else log('info', `链路状态: ${e.state}`);
  });
  mb.on(mb.CH.log, (e) => log(e.level || 'info', e.msg));
  mb.on(mb.CH.frame, (e) => {
    if (e.dir === 'tx') state.tx++; else state.rx++;
    document.getElementById('stat-tx').textContent = state.tx;
    document.getElementById('stat-rx').textContent = state.rx;
    log('frame', `${e.dir === 'tx' ? 'TX' : 'RX'} ${e.hex}`);
  });

  state.project = await buildDefaultProject();
  state.connId = state.project.connections[0].id;
  await mb.setProject(state.project);
  rebuildGrid();
  log('info', `已载入工程「${state.project.name}」, ${flatten(state.project).length} 个点位`);
  setStatus('已就绪，点击「连接」');

  document.getElementById('btnConnect').onclick = async () => {
    try {
      setStatus('连接中…');
      await mb.connect(state.connId);
      setStatus('已发起连接');
    } catch (err) {
      log('error', '连接失败: ' + err.message);
      setStatus('连接失败');
    }
  };
  document.getElementById('btnDisconnect').onclick = async () => {
    try { await mb.disconnect(state.connId); } catch (err) { log('error', err.message); }
  };
  document.getElementById('btnListPorts').onclick = async () => {
    try {
      const ports = await mb.listPorts();
      log('info', '串口: ' + (ports.length ? ports.map((p) => p.path).join(', ') : '(无)'));
    } catch (err) { log('error', '列串口失败: ' + err.message); }
  };
  document.getElementById('btnConnCfg').onclick = () => {
    openConnectionDialog(state.project.connections[0], {
      mb,
      onApply: async (conn) => {
        state.project.connections[0] = conn;
        state.connId = conn.id;
        await mb.setProject(state.project);
        rebuildGrid();
        const target = conn.kind === 'rtu' ? conn.rtu.path : `${conn.host}:${conn.port}`;
        log('info', `连接设置已更新：${target}，轮询 ${conn.pollInterval}ms，超时 ${conn.timeoutMs}ms`);
        if (state.connected) {
          setStatus('配置变更，重新连接…');
          try { await mb.connect(state.connId); setStatus('已重新连接'); }
          catch (err) { log('error', '重连失败: ' + err.message); setStatus('重连失败'); }
        }
      },
    });
  };
  document.getElementById('btnNewProject').onclick = async () => {
    if (state.connected) await mb.disconnect(state.connId);
    state.connected = false;
    setConnState('已断开', '');
    await loadProject(await buildDefaultProject());
    setStatus('已新建默认工程');
  };
  document.getElementById('btnOpenProject').onclick = async () => {
    const res = await mb.openProjectDialog();
    if (res.canceled) return;
    state.connected = false;
    setConnState('已断开', '');
    await loadProject(res.project);
    setStatus('已打开工程: ' + res.path);
  };
  document.getElementById('btnSaveProject').onclick = async () => {
    const res = await mb.saveProjectDialog(state.project);
    if (!res.canceled) log('ok', '工程已保存: ' + res.path);
  };
  document.getElementById('btnClearLog').onclick = clearLog;
  document.getElementById('btnRecord').onclick = async () => {
    const btn = document.getElementById('btnRecord');
    try {
      if (!state.recording) {
        if (!state.connected) throw new Error('请先连接设备再开始记录');
        const res = await mb.saveCsvDialog();
        if (res.canceled) return;
        await mb.startRecord({ id: state.connId, path: res.path });
        state.recording = true;
        btn.textContent = '停止记录';
        btn.classList.add('recording');
        log('ok', '开始记录 → ' + res.path);
      } else {
        await stopRecording(false);
      }
    } catch (err) {
      log('error', '录制操作失败: ' + err.message);
    }
  };
}

init();
