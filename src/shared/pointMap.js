// @ts-check
// 轮询结果 → 点位值 的映射（纯函数，主进程/渲染进程共用）。
// 输入一轮 pollOnce 的 results（按块），输出每个点位的最新值。
import { TYPES } from './dataTypes.js';
import { decode } from './decode.js';

/** 点位占用的寄存器/线圈数量 */
export function spanOf(p) {
  return (TYPES[p.type] && TYPES[p.type].regs) || 1;
}

/**
 * @param {any[]} points 点位列表（含 id/slaveId/fc/addr/type/order）
 * @param {Array<{blockId:string, slaveId:number, fc:number, start:number, count:number, regs?:number[], ok:boolean, err?:string}>} results
 * @returns {Map<string, {ok:boolean, raw:number[], value:number, err?:string}>}
 */
export function mapResults(points, results) {
  const blockById = new Map();
  for (const r of results) {
    if (r.blockId != null) blockById.set(r.blockId, r);
  }

  const out = new Map();
  for (const p of points) {
    const span = spanOf(p);
    let hit = null;
    for (const b of blockById.values()) {
      if (b.ok === false) continue;
      if (p.slaveId === b.slaveId && p.fc === b.fc &&
          p.addr >= b.start && p.addr + span <= b.start + b.count) {
        hit = b;
        break;
      }
    }
    if (!hit) {
      out.set(p.id, { ok: false, raw: [], value: NaN });
      continue;
    }
    const off = p.addr - hit.start;
    const raw = (hit.regs || []).slice(off, off + span);
    let value = NaN;
    try {
      value = decode(raw, 0, p.type, p.order || 'ABCD');
    } catch (_) { value = NaN; }
    out.set(p.id, { ok: raw.length === span, raw, value });
  }
  return out;
}
