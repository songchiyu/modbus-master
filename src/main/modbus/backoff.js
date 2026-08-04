// @ts-check
// 重连退避计算（纯函数，便于单测）。
// 指数退避：baseMs * 2^attempt，封顶 maxMs；attempt 过大时按 8 处理防溢出。

/**
 * @param {number} failCount 已连续失败次数（1 起）
 * @param {{baseMs?:number, maxMs?:number}} [opts]
 * @returns {number} 下次重试前等待的毫秒数
 */
export function nextBackoff(failCount, opts = {}) {
  const baseMs = opts.baseMs ?? 1000;
  const maxMs = opts.maxMs ?? 30000;
  const exp = Math.min(Math.max(0, failCount - 1), 8);
  return Math.min(baseMs * (2 ** exp), maxMs);
}
