// Task dispatcher shared by the solver Web Worker and the main-thread fallback.
import { generatePuzzle, solve, canPour, legalMoves } from './engine.js';
import { paramsForRef } from './levels.js';

export function runTask(op, payload) {
  switch (op) {
    case 'generate':
      return generatePuzzle(payload.params);
    case 'generateRef':
      return generatePuzzle(paramsForRef(payload.ref));
    case 'solve': {
      // Search is exhaustive and memoised. Retry with a bigger budget only if the first one ran out.
      let r = solve(payload.tubes, payload.cap, { maxNodes: payload.maxNodes || 200000 });
      if (!r.solution && r.aborted) r = solve(payload.tubes, payload.cap, { maxNodes: 2000000 });
      if (r.solution && r.solution.length) {
        return { move: r.solution[0], solved: true, dead: false, aborted: false, nodes: r.nodes, length: r.solution.length };
      }
      if (!r.aborted) {
        // Proven: no sequence of pours can solve this position (a dead end). Undo is the way out.
        return { move: null, solved: false, dead: true, aborted: false, nodes: r.nodes };
      }
      // Still unresolved after the bigger budget: offer a legal move, clearly labelled as unverified.
      const legal = legalMoves(payload.tubes, payload.cap);
      return { move: legal.length ? legal[0] : null, solved: false, dead: false, aborted: true, nodes: r.nodes, fallback: true };
    }
    case 'check': {
      const r = canPour(payload.tubes, payload.cap, payload.from, payload.to);
      return r;
    }
    default:
      throw new Error(`Unknown task: ${op}`);
  }
}
