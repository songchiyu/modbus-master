// @ts-check
// 单条链路的运行器：管理一个传输实例 + 串行队列 + 自调度轮询循环 + 断线自动重连（指数退避）。
// 不持有 UI，只通过 emit 回调把事件抛给 ConnectionManager。
import { EventEmitter } from 'node:events';
import { createTransport } from './ITransport.js';
import { RequestQueue } from './RequestQueue.js';
import { planBlocks } from './blockPlanner.js';
import { nextBackoff } from './backoff.js';
import { pointsOfConnection } from '../../shared/schema.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ConnectionRunner extends EventEmitter {
  /** @param {any} connCfg @param {(e:any)=>void} emit */
  constructor(connCfg, emit) {
    super();
    this.cfg = connCfg;
    this.connId = connCfg.id;
    this.emit_ = emit;
    this.transport = null;
    this.queue = null;
    this.blocks = [];
    this.running = false;
    this.connected = false;
    this.reconnecting = false;
    this.fails = 0;
    /** @type {Promise<void>|null} */
    this._loopTask = null;
  }

  plan(points) {
    this.blocks = planBlocks(points);
  }

  _attachTransport(transport) {
    if (this.queue) this.queue.clear();
    if (transport.onFrame) {
      transport.onFrame((dir, hex) =>
        this.emit_({ type: 'frame', connId: this.connId, dir, hex }));
    }
    if (transport.onClose) {
      transport.onClose(() => {
        if (!this.connected) return;
        this.connected = false;
        this.emit_({ type: 'connState', connId: this.connId, state: 'disconnected', reason: 'transport closed' });
        this.emit_({ type: 'log', connId: this.connId, level: 'warn', msg: '链路被对端关闭，等待自动重连…' });
      });
    }
    this.transport = transport;
    this.queue = new RequestQueue({
      timeoutMs: this.cfg.timeoutMs || 3000,
      onError: (e) => this.emit_({ type: 'log', connId: this.connId, level: 'warn', msg: e.message }),
    });
  }

  async connect() {
    const transport = await createTransport(this.cfg);
    this._attachTransport(transport);
    await transport.open();
    this.connected = true;
    this.fails = 0;
    this.emit_({ type: 'connState', connId: this.connId, state: 'connected' });
  }

  async readBlock(b) {
    const regs = await this.queue.push(() =>
      this.transport.read(b.slaveId, b.fc, b.start, b.count));
    return regs;
  }

  /** 直接执行一次读取（从站扫描用，走同一串行队列避免与轮询并发） */
  async executeRead(slaveId, fc, addr, count) {
    return this.queue.push(() => this.transport.read(slaveId, fc, addr, count));
  }

  /** 执行一轮轮询；返回成功/失败块数。不抛异常（块级错误被消化）。 */
  async pollOnce() {
    const results = [];
    let okCount = 0;
    let failCount = 0;
    for (const b of this.blocks) {
      try {
        const regs = await this.readBlock(b);
        results.push({ blockId: b.id, slaveId: b.slaveId, fc: b.fc, start: b.start, count: b.count, regs, ok: true });
        okCount++;
      } catch (e) {
        failCount++;
        results.push({ blockId: b.id, ok: false, err: e.message });
      }
    }
    this.emit_({ type: 'data', connId: this.connId, results, ts: Date.now() });
    return { ok: okCount, fail: failCount };
  }

  startPolling(intervalMs) {
    if (this.running) return;
    this.running = true;
    const loop = async () => {
      while (this.running) {
        const t0 = Date.now();
        try {
          if (this.connected && !this.reconnecting) {
            const { ok, fail } = await this.pollOnce();
            // 整轮全失败才累计失败次数，避免单个坏块导致误判断线
            if (this.blocks.length > 0 && ok === 0 && fail > 0) this.fails++;
            else this.fails = 0;
            if (this.fails >= (this.cfg.reconnectAfterFails || 3)) {
              await this._reconnect();
            }
          } else if (!this.connected && !this.reconnecting) {
            await this._reconnect();
          }
        } catch (e) {
          this.emit_({ type: 'log', connId: this.connId, level: 'error', msg: String(e && e.message || e) });
        }
        const dt = Date.now() - t0;
        await sleep(Math.max(0, (intervalMs || 1000) - dt));
      }
    };
    this._loopTask = loop();
  }

  /** 断线重连：关闭旧传输 → 退避等待 → 重建传输 → 重新打开 */
  async _reconnect() {
    if (!this.cfg.autoReconnect || this.reconnecting || !this.running) return;
    this.reconnecting = true;
    this.connected = false;
    this.emit_({ type: 'connState', connId: this.connId, state: 'reconnecting', attempt: this.fails });
    this.emit_({ type: 'log', connId: this.connId, level: 'warn', msg: `链路异常，${this.cfg.reconnectAfterFails || 3} 轮失败，开始自动重连…` });
    try { if (this.transport) await this.transport.close(); } catch (_) {}
    try {
      const delay = nextBackoff(this.fails);
      await sleep(delay);
      if (!this.running) return;
      const transport = await createTransport(this.cfg);
      this._attachTransport(transport);
      await transport.open();
      this.connected = true;
      this.fails = 0;
      this.emit_({ type: 'connState', connId: this.connId, state: 'connected', reconnected: true });
      this.emit_({ type: 'log', connId: this.connId, level: 'info', msg: '自动重连成功' });
    } catch (e) {
      this.fails++;
      this.emit_({ type: 'log', connId: this.connId, level: 'warn', msg: `重连失败(${this.fails}): ${e.message}` });
    } finally {
      this.reconnecting = false;
    }
  }

  async writeRegister(slaveId, addr, value) {
    await this.queue.push(() => this.transport.writeRegister(slaveId, addr, value), { prio: 'high' });
    this.emit_({ type: 'log', connId: this.connId, level: 'info', msg: `写入 FC06 @${addr} = ${value}` });
  }

  async writeCoil(slaveId, addr, on) {
    await this.queue.push(() => this.transport.writeCoil(slaveId, addr, on), { prio: 'high' });
    this.emit_({ type: 'log', connId: this.connId, level: 'info', msg: `写入 FC05 @${addr} = ${on ? 'ON' : 'OFF'}` });
  }

  async writeRegisters(slaveId, addr, values) {
    await this.queue.push(() => this.transport.writeRegisters(slaveId, addr, values), { prio: 'high' });
    this.emit_({ type: 'log', connId: this.connId, level: 'info', msg: `写入 FC16 @${addr} ×${values.length}` });
  }

  async writeCoils(slaveId, addr, bools) {
    await this.queue.push(() => this.transport.writeCoils(slaveId, addr, bools), { prio: 'high' });
    this.emit_({ type: 'log', connId: this.connId, level: 'info', msg: `写入 FC15 @${addr} ×${bools.length}` });
  }

  async disconnect() {
    this.running = false;
    this.reconnecting = false;
    try { if (this.transport) await this.transport.close(); } catch (_) {}
    if (this.queue) this.queue.clear();
    this.connected = false;
    this.emit_({ type: 'connState', connId: this.connId, state: 'disconnected' });
  }
}

export { pointsOfConnection };
