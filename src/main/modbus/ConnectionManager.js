// @ts-check
// 连接管理器：所有链路运行器的注册表，IPC 层与之对话。
// 通过 EventEmitter 把各链路事件（data/connState/log/frame/alarm/scan）统一向外发。
import { EventEmitter } from 'node:events';
import { ConnectionRunner } from './ConnectionRunner.js';
import { CsvRecorder } from '../services/recorder.js';
import { pointsOfConnection } from '../../shared/schema.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ConnectionManager extends EventEmitter {
  constructor() {
    super();
    /** @type {Map<string, ConnectionRunner>} */
    this.runners = new Map();
    /** @type {Map<string, CsvRecorder>} */
    this.recorders = new Map();
    this.project = null;
  }

  /** 替换工程并停止所有正在运行的链路（防止旧配置继续轮询） */
  async replaceProject(project) {
    await this.stopAll();
    this.project = project;
  }

  getConnection(id) { return this.project?.connections.find((c) => c.id === id) || null; }

  _forward(id, e) {
    if (e.type === 'data') {
      const rec = this.recorders.get(id);
      if (rec) { try { rec.write(e); } catch (_) { /* 落盘失败不阻塞轮询 */ } }
    }
    this.emit('event', { ...e, connId: id });
  }

  async startConnection(id) {
    const cfg = this.getConnection(id);
    if (!cfg) throw new Error('连接不存在: ' + id);
    if (this.runners.has(id)) await this.stopConnection(id);
    const runner = new ConnectionRunner(cfg, (e) => this._forward(id, e));
    this.runners.set(id, runner);
    runner.plan(pointsOfConnection(cfg));
    await runner.connect();
    runner.startPolling(cfg.pollInterval || 1000);
  }

  async stopConnection(id) {
    const r = this.runners.get(id);
    if (r) { await r.disconnect(); this.runners.delete(id); }
    await this.stopRecord(id);
  }

  /** 停止所有链路（应用退出 / 换工程时调用） */
  async stopAll() {
    const ids = [...this.runners.keys()];
    await Promise.all(ids.map((id) => this.stopConnection(id)));
  }

  replan(id) {
    const r = this.runners.get(id);
    const cfg = this.getConnection(id);
    if (r && cfg) r.plan(pointsOfConnection(cfg));
  }

  /** 单次读一轮（不改变轮询状态） */
  async readOnce(id) {
    const r = this.runners.get(id);
    if (!r) throw new Error('连接未运行');
    return r.pollOnce();
  }

  async writeReg(id, slaveId, addr, value) {
    const r = this.runners.get(id);
    if (!r) throw new Error('连接未运行');
    await r.writeRegister(slaveId, addr, value);
  }

  async writeCoil(id, slaveId, addr, on) {
    const r = this.runners.get(id);
    if (!r) throw new Error('连接未运行');
    await r.writeCoil(slaveId, addr, on);
  }

  async writeRegs(id, slaveId, addr, values) {
    const r = this.runners.get(id);
    if (!r) throw new Error('连接未运行');
    await r.writeRegisters(slaveId, addr, values);
  }

  async writeCoils(id, slaveId, addr, bools) {
    const r = this.runners.get(id);
    if (!r) throw new Error('连接未运行');
    await r.writeCoils(slaveId, addr, bools);
  }

  /** 开始 CSV 录制（数据事件到达时逐行落盘） */
  async startRecord(id, path) {
    const cfg = this.getConnection(id);
    if (!cfg) throw new Error('连接不存在: ' + id);
    await this.stopRecord(id);
    this.recorders.set(id, new CsvRecorder(path, cfg));
    return { ok: true };
  }

  async stopRecord(id) {
    const rec = this.recorders.get(id);
    if (!rec) return { rows: 0 };
    this.recorders.delete(id);
    await rec.close();
    return { rows: rec.rows };
  }

  /** 从站扫描：逐个试探 slaveId，收集有响应的从站 */
  async scanSlaves(id, range = [1, 247]) {
    const r = this.runners.get(id);
    if (!r || !r.transport) throw new Error('连接未运行');
    const [lo, hi] = range;
    const found = [];
    for (let sid = lo; sid <= hi; sid++) {
      try {
        await Promise.race([
          r.executeRead(sid, 3, 0, 1),
          sleep(250),
        ]);
        found.push(sid);
        this.emit('event', { type: 'scan', connId: id, found: [...found] });
      } catch (_) { /* 无响应，跳过 */ }
    }
    this.emit('event', { type: 'scanDone', connId: id, found });
    return found;
  }
}
