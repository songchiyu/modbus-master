// @ts-check
// CSV 流式记录器：把每轮轮询解码后的点位值落盘（UTF-8 + BOM，Excel 直接打开不乱码）。
import { createWriteStream, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { mapResults, spanOf } from '../../shared/pointMap.js';
import { applyScaling, alarmLevel } from '../../shared/scaling.js';
import { displayAddr } from '../../shared/addressing.js';

export class CsvRecorder {
  /**
   * @param {string} path
   * @param {any} conn
   */
  constructor(path, conn) {
    this.path = path;
    this.conn = conn;
    this.rows = 0;
    mkdirSync(dirname(path), { recursive: true });
    this.stream = createWriteStream(path, { encoding: 'utf8' });
    this.stream.write('\ufeff' + [
      '时间', '连接', '从站', '功能码', '地址', '别名',
      '类型', '字节序', '原始(hex)', '工程值', '报警',
    ].join(',') + '\n');
  }

  /** @param {any} dataEvent { results, ts } */
  write(dataEvent) {
    const points = [];
    for (const slv of this.conn.slaves || []) {
      for (const pt of slv.points || []) {
        points.push({ ...pt, slaveId: pt.slaveId ?? slv.slaveId });
      }
    }
    const mapped = mapResults(points, dataEvent.results);
    const t = new Date(dataEvent.ts || Date.now()).toLocaleString('zh-CN', { hour12: false });
    for (const p of points) {
      const m = mapped.get(p.id);
      if (!m || !m.ok) continue;
      const scaled = applyScaling(m.value, p.scaling);
      const alarm = alarmLevel(scaled, p.alarm);
      const rawHex = m.raw.map((v) => '0x' + (v & 0xFFFF).toString(16).padStart(4, '0')).join(' ');
      this.row([
        t, this.conn.name || '', p.slaveId, p.fc,
        displayAddr(p.fc, p.addr), p.alias || '',
        p.type, p.order || 'ABCD', rawHex,
        Number.isFinite(scaled) ? scaled.toFixed(6).replace(/\.?0+$/, '') : '',
        alarm,
      ]);
    }
  }

  row(values) {
    const line = values
      .map((v) => (typeof v === 'number' || typeof v === 'boolean' ? String(v) : `"${String(v).replace(/"/g, '""')}"`))
      .join(',');
    this.stream.write(line + '\n');
    this.rows++;
  }

  close() {
    return new Promise((res) => this.stream.end(res));
  }
}

export { spanOf };
