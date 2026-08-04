// @ts-check
// TCP 传输（基于 modbus-serial，纯 JS、无需原生模块）。
// 一个连接 = 一个 ModbusRTU client；所有调用由上层 RequestQueue 串行化（modbus-serial 的 setID 是全局状态）。
import ModbusRTU from 'modbus-serial';

export class TcpTransport {
  /** @param {{host:string, port:number, timeoutMs?:number}} cfg */
  constructor(cfg) {
    this.cfg = cfg;
    this.client = new ModbusRTU();
    this.connected = false;
    this.client.setTimeout(cfg.timeoutMs || 5000);
    this._closeCb = null;
  }

  /** @param {()=>void} cb 底层连接关闭时回调（用于自动重连） */
  onClose(cb) { this._closeCb = cb; }

  async open() {
    await this.client.connectTCP(this.cfg.host, {
      port: this.cfg.port,
      timeout: this.cfg.timeoutMs || 5000,
    });
    this.connected = true;
    this._watchPort();
  }

  async close() {
    try { this.client.close(); } catch (_) {}
    this.connected = false;
  }

  /** modbus-serial 内部持有 serialport 实例，监听其 close/error 事件感知断线 */
  _watchPort() {
    try {
      const port = this.client._port;
      if (!port || !port.on) return;
      port.on('close', () => {
        if (!this.connected) return;
        this.connected = false;
        if (this._closeCb) this._closeCb();
      });
      port.on('error', () => {
        if (!this.connected) return;
        this.connected = false;
        if (this._closeCb) this._closeCb();
      });
    } catch (_) { /* 内部 API 变化时静默降级 */ }
  }

  /** @returns {Promise<number[]>} */
  async read(slaveId, fc, addr, count) {
    this.client.setID(slaveId);
    let r;
    if (fc === 3) r = await this.client.readHoldingRegisters(addr, count);
    else if (fc === 4) r = await this.client.readInputRegisters(addr, count);
    else if (fc === 1) r = await this.client.readCoils(addr, count);
    else if (fc === 2) r = await this.client.readDiscreteInputs(addr, count);
    else throw new Error('不支持的功能码 ' + fc);
    const data = r.data || [];
    return data.map((v) => ((fc === 1 || fc === 2) ? (v ? 1 : 0) : (v & 0xFFFF)));
  }

  async writeRegister(slaveId, addr, value) {
    this.client.setID(slaveId);
    await this.client.writeRegister(addr, value & 0xFFFF);
  }

  async writeCoil(slaveId, addr, on) {
    this.client.setID(slaveId);
    await this.client.writeCoil(addr, !!on);
  }

  async writeRegisters(slaveId, addr, values) {
    this.client.setID(slaveId);
    await this.client.writeRegisters(addr, values.map((v) => v & 0xFFFF));
  }

  async writeCoils(slaveId, addr, bools) {
    this.client.setID(slaveId);
    await this.client.writeCoils(addr, bools.map(Boolean));
  }
}
