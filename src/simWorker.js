// ============================================================================
// SIMULATION WEB WORKER
// ============================================================================
// Runs the entire multiverse off the main thread so the UI never freezes.
// Worlds are generated in batches and streamed back as they complete (nodes
// pop into the graph live); a final message carries the finalized worlds with
// cross-world structure (sizes, neighbors, edges, global stats).
// ============================================================================

import { createWorld, finalizeMultiverse } from './multiverse';

self.onmessage = async (e) => {
  const { seed, count, batchSize = 10, baseline } = e.data;
  const worlds = [];

  for (let start = 0; start < count; start += batchSize) {
    const n = Math.min(batchSize, count - start);
    // A batch of 10 resolved together. (CPU is single-threaded inside the
    // worker, so this structures streaming + yields between batches rather
    // than truly parallelizing — the win is keeping the main thread free.)
    const batch = await Promise.all(
      Array.from({ length: n }, (_, k) => Promise.resolve(createWorld(start + k, seed, baseline))),
    );
    worlds.push(...batch);
    self.postMessage({ type: 'batch', worlds: batch });
  }

  const { edges, stats } = finalizeMultiverse(worlds);
  self.postMessage({ type: 'done', worlds, edges, stats });
};
