// @ts-check
// 单链路串行队列：保证同一时刻只有一个 Modbus 事务在飞，避免事务 ID / 响应错位。
// - 普通任务 FIFO 串行。
// - 写请求可置 prio:'high'：先等当前在飞的事务结束，再插到队首立刻执行（跳过排队的轮询）。
// - 每个任务带超时；超时抛错，不影响后续。
// - clear() 丢弃所有尚未执行的任务（正在飞的无法取消，只能等它超时）。

export class RequestQueue {
  /** @param {{timeoutMs?:number, onError?:(e:Error)=>void}} [opts] */
  constructor(opts = {}) {
    this.timeoutMs = opts.timeoutMs || 5000;
    this.onError = opts.onError || (() => {});
    /** @type {{task:()=>Promise<any>, res:(v:any)=>void, rej:(e:any)=>void}[]} */
    this._queue = [];
    this._running = false;
    this._draining = false;
  }

  /** 当前是否有事务在飞 */
  get busy() {
    return this._running;
  }

  /** 尚未执行（排队中）的任务数 */
  get pending() {
    return this._queue.length;
  }

  /**
   * @param {() => Promise<any>} task
   * @param {{prio?:'normal'|'high'}} [opts]
   * @returns {Promise<any>}
   */
  push(task, opts = {}) {
    return new Promise((res, rej) => {
      const item = { task, res, rej };
      if (opts.prio === 'high') this._queue.unshift(item);
      else this._queue.push(item);
      this._drain();
    });
  }

  /** 丢弃所有未执行的任务（保持队列可继续使用） */
  clear() {
    const pending = this._queue.splice(0);
    for (const item of pending) item.rej(new Error('任务被清除'));
  }

  async _drain() {
    if (this._draining) return;
    this._draining = true;
    try {
      while (this._queue.length > 0) {
        const item = this._queue.shift();
        this._running = true;
        try {
          const r = await withTimeout(item.task(), this.timeoutMs);
          item.res(r);
        } catch (e) {
          this.onError(/** @type {Error} */ (e));
          item.rej(e);
        } finally {
          this._running = false;
        }
      }
    } finally {
      this._draining = false;
    }
  }
}

function withTimeout(promise, ms) {
  if (!ms) return promise;
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`请求超时(${ms}ms)`)), ms);
    promise.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); },
    );
  });
}
