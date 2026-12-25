// Runs heavy work (generation, solving) off the main thread when Workers are available.
import { runTask } from './tasks.js';

let worker = null; // null = not created yet, false = unavailable
let seq = 0;
const pending = new Map();

function getWorker() {
  if (worker === null) {
    try {
      worker = new Worker(new URL('./solver-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => {
        const p = pending.get(e.data.id);
        if (!p) return;
        pending.delete(e.data.id);
        if (e.data.error) p.reject(new Error(e.data.error));
        else p.resolve(e.data.result);
      };
      worker.onerror = () => {
        // Fall back to the main thread for all future work.
        for (const [id, p] of pending) {
          pending.delete(id);
          p.reject(new Error('worker failed'));
        }
        worker = false;
      };
    } catch (err) {
      worker = false;
    }
  }
  return worker;
}

export function runOffThread(op, payload) {
  const w = getWorker();
  if (!w) {
    return new Promise((resolve, reject) => {
      // Yield once so the UI can paint the loading state before heavy work starts.
      setTimeout(() => {
        try {
          resolve(runTask(op, payload));
        } catch (e) {
          reject(e);
        }
      }, 20);
    });
  }
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    w.postMessage({ id, op, payload });
  });
}
