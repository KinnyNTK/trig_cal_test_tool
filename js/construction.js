/**
 * construction.js — Construction Line Tools
 * ───────────────────────────────────────────
 * Handles the three construction-line operations:
 *   1. Dotted line  – between any two points
 *   2. Parallel     – through a point, parallel to a reference segment
 *   3. Perpendicular – through a point, perpendicular to a reference segment
 *
 * Each line is extended to the canvas edges so it visually spans the diagram.
 * All lines are stored in State.constructionLines and rendered with a dashed style.
 *
 * ConstructionLine schema:
 *   { id, type: 'dotted'|'parallel'|'perpendicular', points: [{x,y},{x,y}] }
 */

import { State, newId } from './state.js';
import { direction, perpendicularDir } from './geometry.js';

// ─── Internal Helpers ────────────────────────────────────────────────────────

/**
 * Extend the ray starting at `origin` in direction `dir` to both canvas edges,
 * returning the two intersection points that span the full canvas.
 *
 * Works by computing the parametric t-values where the ray hits each of the
 * four canvas boundary lines (x=0, x=W, y=0, y=H), then picking the
 * outermost negative and positive t values.
 *
 * @param {{x:number,y:number}} origin
 * @param {{x:number,y:number}} dir  – unit (or any non-zero) direction vector
 * @returns {[{x,y},{x,y}]}
 */
function extendToEdges(origin, dir) {
  const W = State.canvasWidth  || 1200;
  const H = State.canvasHeight || 800;
  const { x: ox, y: oy } = origin;
  const { x: dx, y: dy } = dir;

  const ts = [];
  if (Math.abs(dx) > 1e-10) {
    ts.push(-ox / dx);          // x = 0
    ts.push((W - ox) / dx);     // x = W
  }
  if (Math.abs(dy) > 1e-10) {
    ts.push(-oy / dy);          // y = 0
    ts.push((H - oy) / dy);     // y = H
  }
  if (ts.length < 2) return [origin, origin]; // degenerate

  ts.sort((a, b) => a - b);
  const tMin = ts[0];
  const tMax = ts[ts.length - 1];

  return [
    { x: ox + tMin * dx, y: oy + tMin * dy },
    { x: ox + tMax * dx, y: oy + tMax * dy },
  ];
}

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Add a dotted annotation line between two points (passed as {x,y} objects).
 * The line is NOT extended – it connects exactly p1 to p2.
 *
 * @param {{x:number,y:number}} p1
 * @param {{x:number,y:number}} p2
 */
export function addDottedLine(p1, p2) {
  State.constructionLines.push({
    id:     newId(),
    type:   'dotted',
    points: [{ ...p1 }, { ...p2 }],
  });
}

/**
 * Add a line through `throughPoint` that is PARALLEL to the segment p1→p2.
 * The resulting line is extended to canvas edges.
 *
 * @param {{x:number,y:number}} refP1  – first point of the reference segment
 * @param {{x:number,y:number}} refP2  – second point of the reference segment
 * @param {{x:number,y:number}} through – the point the new line passes through
 */
export function addParallelLine(refP1, refP2, through) {
  const dir  = direction(refP1, refP2);
  const [a, b] = extendToEdges(through, dir);
  State.constructionLines.push({
    id:     newId(),
    type:   'parallel',
    points: [a, b],
  });
}

/**
 * Add a line through `throughPoint` that is PERPENDICULAR to the segment p1→p2.
 * The resulting line is extended to canvas edges.
 *
 * @param {{x:number,y:number}} refP1  – first point of the reference segment
 * @param {{x:number,y:number}} refP2  – second point of the reference segment
 * @param {{x:number,y:number}} through – the point the new line passes through
 */
export function addPerpendicularLine(refP1, refP2, through) {
  const dir  = direction(refP1, refP2);
  const perp = perpendicularDir(dir);
  const [a, b] = extendToEdges(through, perp);
  State.constructionLines.push({
    id:     newId(),
    type:   'perpendicular',
    points: [a, b],
  });
}

/**
 * Remove a construction line by ID.
 * @param {string} id
 */
export function removeConstructionLine(id) {
  const idx = State.constructionLines.findIndex(l => l.id === id);
  if (idx !== -1) State.constructionLines.splice(idx, 1);
}
