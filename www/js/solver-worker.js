import { runTask } from './tasks.js';

self.onmessage = (e) => {
  const { id, op, payload } = e.data;
  try {
    const result = runTask(op, payload);
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message ? err.message : err) });
  }
};
