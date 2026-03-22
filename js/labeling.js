/**
 * labeling.js — Vertex Label Management
 * ────────────────────────────────────────
 * Ensures every vertex gets a unique letter label (A, B, C … Z, AA, AB …)
 * that persists across all shapes on the canvas.
 *
 * Labels are assigned lazily when a shape is *locked*, so points that are
 * still being drawn have label = null.
 */

import { State } from './state.js';

const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

// ─── Internal Helpers ────────────────────────────────────────────────────────

/**
 * Build a Set of all labels currently in use across every point in State.
 */
function usedLabels() {
  return new Set(State.points.map(p => p.label).filter(Boolean));
}

/**
 * Return the next available label string.
 * Tries single letters A–Z first, then two-letter AA–ZZ.
 */
function nextAvailableLabel() {
  const used = usedLabels();
  // Single letters
  for (const c of ALPHA) {
    if (!used.has(c)) return c;
  }
  // Double letters
  for (const c1 of ALPHA) {
    for (const c2 of ALPHA) {
      const lbl = c1 + c2;
      if (!used.has(lbl)) return lbl;
    }
  }
  return '?'; // Fallback – canvas would need >702 vertices
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Assign unique labels to all unlabelled vertices in the given list of IDs.
 * Skips points that already have a label (e.g. shared vertices from earlier shapes).
 *
 * Mutates the point objects in `State.points` directly.
 *
 * @param {string[]} vertexIds  – ordered list of point IDs
 */
export function assignLabels(vertexIds) {
  for (const vid of vertexIds) {
    const pt = State.points.find(p => p.id === vid);
    if (pt && !pt.label) {
      pt.label = nextAvailableLabel();
    }
  }
}

/**
 * Clear all labels from every point in the given list of IDs.
 * Used internally when shapes are deleted or reset.
 *
 * @param {string[]} vertexIds
 */
export function clearLabels(vertexIds) {
  for (const vid of vertexIds) {
    const pt = State.points.find(p => p.id === vid);
    if (pt) pt.label = null;
  }
}
