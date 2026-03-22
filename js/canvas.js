/**
 * canvas.js — Rendering Engine & Interaction Handler
 * ────────────────────────────────────────────────────
 * Owns the <canvas> element lifecycle:
 *   • Draws the grid, shapes, labels, construction lines, and previews
 *   • Handles all mouse events (click, move)
 *   • Delegates geometry math to geometry.js
 *   • Delegates shape detection to shapeDetector.js
 *   • Communicates results back to app.js via callback hooks
 *
 * Public API (used by app.js):
 *   initCanvas(canvasEl, callbacks)  → attach events, store canvas ref
 *   redraw()                         → full repaint from State
 *   screenToCanvas(x, y)            → DPI-aware coordinate transform
 */

import { State, newId, getPoint } from './state.js';
import { distance, midpoint, angleBetween } from './geometry.js';

// ─── Module-level refs ───────────────────────────────────────────────────────

let _canvas  = null;   // HTMLCanvasElement
let _ctx     = null;   // CanvasRenderingContext2D
let _dpr     = 1;      // device pixel ratio
let _hooks   = {};     // callbacks supplied by app.js

// ─── Colour palette for shapes (cycling) ─────────────────────────────────────

const SHAPE_COLORS = [
  { stroke: '#00d4ff', fill: 'rgba(0,212,255,0.06)' },  // cyan
  { stroke: '#a78bfa', fill: 'rgba(167,139,250,0.06)' }, // violet
  { stroke: '#34d399', fill: 'rgba(52,211,153,0.06)' },  // emerald
  { stroke: '#f59e0b', fill: 'rgba(245,158,11,0.06)' },  // amber
  { stroke: '#f472b6', fill: 'rgba(244,114,182,0.06)' }, // pink
];

// ─── Init ─────────────────────────────────────────────────────────────────────

/**
 * Attach the canvas and wire up all mouse / keyboard events.
 *
 * @param {HTMLCanvasElement} canvasEl
 * @param {Object} callbacks
 *   onShapeClosed(vertexIds)   – called when user closes a polygon
 *   onPointPlaced(point)       – called each time a new point is committed
 *   onCanvasClick(x, y, mode)  – raw canvas click forwarded for non-draw modes
 */
export function initCanvas(canvasEl, callbacks) {
  _canvas = canvasEl;
  _ctx    = canvasEl.getContext('2d');
  _dpr    = window.devicePixelRatio || 1;
  _hooks  = callbacks || {};

  // Physical pixel dimensions kept in sync by app.js via ResizeObserver
  _canvas.addEventListener('mousemove', _onMouseMove);
  _canvas.addEventListener('click',     _onMouseClick);
  _canvas.addEventListener('mouseleave', _onMouseLeave);
}

// ─── Coordinate helpers ───────────────────────────────────────────────────────

/**
 * Convert a CSS-pixel position (from a mouse event) to logical canvas coords,
 * accounting for the device pixel ratio and canvas bounding rect.
 */
export function screenToCanvas(cssX, cssY) {
  const rect  = _canvas.getBoundingClientRect();
  return {
    x: (cssX - rect.left),
    y: (cssY - rect.top),
  };
}

// ─── Snap helper ─────────────────────────────────────────────────────────────

/**
 * Return the nearest existing point within State.snapRadius, or null.
 * @param {{x:number,y:number}} pos
 * @param {string[]} [exclude]  – point IDs to skip
 */
function _snapTarget(pos, exclude = []) {
  let best = null, bestDist = State.snapRadius;
  for (const pt of State.points) {
    if (exclude.includes(pt.id)) continue;
    const d = distance(pos, pt);
    if (d < bestDist) { bestDist = d; best = pt; }
  }
  return best;
}

// ─── Mouse handlers ───────────────────────────────────────────────────────────

function _onMouseLeave() {
  State.tempPoint = null;
  State.hoveredPointId = null;
  redraw();
}

function _onMouseMove(e) {
  const pos = screenToCanvas(e.clientX, e.clientY);
  const snap = _snapTarget(pos);
  State.hoveredPointId = snap ? snap.id : null;
  State.tempPoint = snap ? { x: snap.x, y: snap.y, snapped: true } : { x: pos.x, y: pos.y, snapped: false };
  redraw();
}

function _onMouseClick(e) {
  const pos  = screenToCanvas(e.clientX, e.clientY);
  const snap = _snapTarget(pos);
  const pt   = snap || { x: Math.round(pos.x), y: Math.round(pos.y) };

  // ── Draw mode ─────────────────────────────────────────────────────────────
  if (State.mode === 'draw') {
    _handleDrawClick(pt, snap);
    return;
  }

  // ── Add-line mode ─────────────────────────────────────────────────────────
  if (State.mode === 'addLine') {
    _handleAddLineClick(pt);
    return;
  }

  // ── Parallel / Perpendicular mode ─────────────────────────────────────────
  if (State.mode === 'parallel' || State.mode === 'perpendicular') {
    _handleConstructionClick(pt);
    return;
  }

  // ── Other modes — forward to app.js ───────────────────────────────────────
  if (_hooks.onCanvasClick) _hooks.onCanvasClick(pt.x, pt.y, State.mode);
}

// ─── Draw mode click ─────────────────────────────────────────────────────────

function _handleDrawClick(pt, snappedPoint) {
  const verts = State.currentVertices;

  // Minimum 3 vertices before close is allowed
  if (verts.length >= 3 && snappedPoint && snappedPoint.id === verts[0]) {
    // Clicked on the first vertex → close shape
    _closeCurrentShape();
    return;
  }

  // Reuse the snapped point or create a new one
  let pointId;
  if (snappedPoint && !verts.includes(snappedPoint.id)) {
    // Snap to existing point (can share vertices between shapes)
    pointId = snappedPoint.id;
  } else if (!snappedPoint) {
    // Brand-new point
    const newPt = { id: newId(), x: pt.x, y: pt.y, label: null };
    State.points.push(newPt);
    pointId = newPt.id;
  } else {
    // Snapped to a point already in the current shape — ignore
    return;
  }

  verts.push(pointId);

  if (_hooks.onPointPlaced) _hooks.onPointPlaced(getPoint(pointId));
  redraw();
}

function _closeCurrentShape() {
  const verts = [...State.currentVertices];
  State.currentVertices = [];
  State.tempPoint = null;
  if (_hooks.onShapeClosed) _hooks.onShapeClosed(verts);
  redraw();
}

/** Called by app.js when the user presses Enter to close the current polygon. */
export function closeShapeViaKeyboard() {
  if (State.currentVertices.length >= 3) _closeCurrentShape();
}

// ─── Add-line mode ────────────────────────────────────────────────────────────

function _handleAddLineClick(pt) {
  if (!State.lineStart) {
    // First click: record start
    State.lineStart = { x: pt.x, y: pt.y };
    redraw();
  } else {
    // Second click: commit line
    const p1 = State.lineStart;
    const p2 = { x: pt.x, y: pt.y };
    State.lineStart = null;
    if (_hooks.onAddLine) _hooks.onAddLine(p1, p2);
    redraw();
  }
}

// ─── Construction (parallel / perpendicular) mode ────────────────────────────

function _handleConstructionClick(pt) {
  State.constructionClickCount++;

  if (State.constructionClickCount === 1) {
    State.constructionRefP1 = { x: pt.x, y: pt.y };
  } else if (State.constructionClickCount === 2) {
    State.constructionRefP2 = { x: pt.x, y: pt.y };
  } else {
    // Third click: "through" point
    const through = { x: pt.x, y: pt.y };
    if (_hooks.onConstructionLine) {
      _hooks.onConstructionLine(
        State.mode,
        State.constructionRefP1,
        State.constructionRefP2,
        through
      );
    }
    // Reset workflow
    State.constructionClickCount = 0;
    State.constructionRefP1 = null;
    State.constructionRefP2 = null;
    redraw();
  }
  redraw();
}

// ─── Full Redraw ─────────────────────────────────────────────────────────────

/**
 * Clear the canvas and repaint everything from State.
 * Called after every state mutation.
 */
export function redraw() {
  if (!_ctx) return;
  const { canvasWidth: W, canvasHeight: H } = State;

  _ctx.clearRect(0, 0, W, H);

  _drawGrid();
  _drawConstructionLines();
  _drawLockedShapes();
  _drawInProgressShape();
  _drawAllLabels();
  _drawSideLengthLabels();
  _drawHighlights();
}

// ─── Grid ─────────────────────────────────────────────────────────────────────

function _drawGrid() {
  const { canvasWidth: W, canvasHeight: H } = State;
  const step = 40;

  _ctx.save();
  _ctx.strokeStyle = 'rgba(255,255,255,0.04)';
  _ctx.lineWidth   = 1;

  for (let x = 0; x <= W; x += step) {
    _ctx.beginPath();
    _ctx.moveTo(x, 0);
    _ctx.lineTo(x, H);
    _ctx.stroke();
  }
  for (let y = 0; y <= H; y += step) {
    _ctx.beginPath();
    _ctx.moveTo(0, y);
    _ctx.lineTo(W, y);
    _ctx.stroke();
  }

  // Slightly brighter every 200px
  _ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  for (let x = 0; x <= W; x += 200) {
    _ctx.beginPath(); _ctx.moveTo(x, 0); _ctx.lineTo(x, H); _ctx.stroke();
  }
  for (let y = 0; y <= H; y += 200) {
    _ctx.beginPath(); _ctx.moveTo(0, y); _ctx.lineTo(W, y); _ctx.stroke();
  }
  _ctx.restore();
}

// ─── Construction lines ───────────────────────────────────────────────────────

function _drawConstructionLines() {
  for (const line of State.constructionLines) {
    const [p1, p2] = line.points;
    _ctx.save();
    _ctx.strokeStyle = 'rgba(255,200,80,0.7)';
    _ctx.lineWidth   = 1.5;
    _ctx.setLineDash([6, 4]);
    _ctx.beginPath();
    _ctx.moveTo(p1.x, p1.y);
    _ctx.lineTo(p2.x, p2.y);
    _ctx.stroke();
    _ctx.restore();
  }

  // Preview dot for addLine first-click
  if (State.mode === 'addLine' && State.lineStart) {
    const s = State.lineStart;
    _drawDot(s.x, s.y, 5, 'rgba(255,200,80,0.9)');
    if (State.tempPoint) {
      _ctx.save();
      _ctx.strokeStyle = 'rgba(255,200,80,0.4)';
      _ctx.lineWidth = 1.5;
      _ctx.setLineDash([4, 4]);
      _ctx.beginPath();
      _ctx.moveTo(s.x, s.y);
      _ctx.lineTo(State.tempPoint.x, State.tempPoint.y);
      _ctx.stroke();
      _ctx.restore();
    }
  }

  // Preview for parallel/perpendicular first two clicks
  if ((State.mode === 'parallel' || State.mode === 'perpendicular') && State.constructionRefP1) {
    _drawDot(State.constructionRefP1.x, State.constructionRefP1.y, 5, 'rgba(255,200,80,0.9)');
    if (State.constructionRefP2) {
      _drawDot(State.constructionRefP2.x, State.constructionRefP2.y, 5, 'rgba(255,200,80,0.9)');
      // Draw the reference segment
      _ctx.save();
      _ctx.strokeStyle = 'rgba(255,200,80,0.5)';
      _ctx.lineWidth = 1.5;
      _ctx.setLineDash([3, 3]);
      _ctx.beginPath();
      _ctx.moveTo(State.constructionRefP1.x, State.constructionRefP1.y);
      _ctx.lineTo(State.constructionRefP2.x, State.constructionRefP2.y);
      _ctx.stroke();
      _ctx.restore();
    }
  }
}

// ─── Locked shapes ────────────────────────────────────────────────────────────

function _drawLockedShapes() {
  for (const shape of State.shapes) {
    if (!shape.locked) continue;
    const pts = shape.vertexIds.map(id => getPoint(id)).filter(Boolean);
    if (pts.length < 3) continue;

    const color = SHAPE_COLORS[shape.colorIdx % SHAPE_COLORS.length];
    const isSelected = shape.id === State.selectedShapeId;

    // Fill
    _ctx.save();
    _ctx.fillStyle = isSelected
      ? color.fill.replace('0.06', '0.12')
      : color.fill;
    _ctx.beginPath();
    _ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) _ctx.lineTo(pts[i].x, pts[i].y);
    _ctx.closePath();
    _ctx.fill();
    _ctx.restore();

    // Edges
    _ctx.save();
    _ctx.strokeStyle = color.stroke;
    _ctx.lineWidth   = isSelected ? 2.5 : 2;
    _ctx.lineJoin    = 'round';
    _ctx.beginPath();
    _ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) _ctx.lineTo(pts[i].x, pts[i].y);
    _ctx.closePath();
    _ctx.stroke();
    _ctx.restore();

    // Right-angle markers
    _drawRightAngleMarkers(pts, shape);

    // Angle arcs
    _drawAngleArcs(pts, color.stroke);

    // Vertex dots
    for (const pt of pts) {
      _drawDot(pt.x, pt.y, 5, color.stroke);
    }
  }
}

// ─── In-progress shape ────────────────────────────────────────────────────────

function _drawInProgressShape() {
  const verts = State.currentVertices;
  if (verts.length === 0) {
    // Just draw snap ring on hover
    if (State.tempPoint) _drawCursorRing(State.tempPoint);
    return;
  }

  const pts = verts.map(id => getPoint(id)).filter(Boolean);

  // Draw committed edges
  _ctx.save();
  _ctx.strokeStyle = 'rgba(0,212,255,0.9)';
  _ctx.lineWidth   = 2;
  _ctx.lineJoin    = 'round';
  _ctx.setLineDash([]);
  _ctx.beginPath();
  _ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) _ctx.lineTo(pts[i].x, pts[i].y);
  _ctx.stroke();
  _ctx.restore();

  // Ghost edge to cursor
  if (State.tempPoint) {
    const last = pts[pts.length - 1];
    _ctx.save();
    _ctx.strokeStyle = 'rgba(0,212,255,0.35)';
    _ctx.lineWidth = 1.5;
    _ctx.setLineDash([5, 5]);
    _ctx.beginPath();
    _ctx.moveTo(last.x, last.y);
    _ctx.lineTo(State.tempPoint.x, State.tempPoint.y);
    _ctx.stroke();
    _ctx.restore();

    // If close-able, draw ghost closing edge too
    if (pts.length >= 3) {
      const first = pts[0];
      const distToFirst = distance(State.tempPoint, first);
      if (distToFirst < State.snapRadius * 2.5) {
        _ctx.save();
        _ctx.strokeStyle = 'rgba(0,212,255,0.6)';
        _ctx.lineWidth = 1.5;
        _ctx.setLineDash([3, 3]);
        _ctx.beginPath();
        _ctx.moveTo(State.tempPoint.x, State.tempPoint.y);
        _ctx.lineTo(first.x, first.y);
        _ctx.stroke();
        _ctx.restore();
      }
    }
  }

  // Vertex dots for in-progress points
  for (let i = 0; i < pts.length; i++) {
    const pt = pts[i];
    const isFirst = i === 0;
    // First vertex gets a "closeable" glow ring when near
    if (isFirst && State.tempPoint && pts.length >= 3) {
      const d = distance(State.tempPoint, pt);
      if (d < State.snapRadius * 2.5) {
        _ctx.save();
        _ctx.strokeStyle = 'rgba(0,212,255,0.6)';
        _ctx.lineWidth = 2;
        _ctx.beginPath();
        _ctx.arc(pt.x, pt.y, 10, 0, Math.PI * 2);
        _ctx.stroke();
        _ctx.restore();
      }
    }
    _drawDot(pt.x, pt.y, 5, '#00d4ff');
  }

  if (State.tempPoint) _drawCursorRing(State.tempPoint);
}

// ─── Vertex & angle labels ────────────────────────────────────────────────────

function _drawAllLabels() {
  for (const shape of State.shapes) {
    if (!shape.locked) continue;
    const pts = shape.vertexIds.map(id => getPoint(id)).filter(Boolean);
    const centroid = _centroid(pts);
    const color = SHAPE_COLORS[shape.colorIdx % SHAPE_COLORS.length];

    for (const pt of pts) {
      if (!pt.label) continue;

      // Push label away from centroid for readability
      const dx = pt.x - centroid.x;
      const dy = pt.y - centroid.y;
      const len = Math.sqrt(dx * dx + dy * dy) || 1;
      const offset = 22;
      const lx = pt.x + (dx / len) * offset;
      const ly = pt.y + (dy / len) * offset;

      _ctx.save();
      _ctx.font         = 'bold 14px "Syne", "Fira Code", monospace';
      _ctx.fillStyle    = color.stroke;
      _ctx.textAlign    = 'center';
      _ctx.textBaseline = 'middle';

      // Subtle halo for legibility over grid
      _ctx.strokeStyle = 'rgba(10,15,30,0.8)';
      _ctx.lineWidth   = 4;
      _ctx.lineJoin    = 'round';
      _ctx.strokeText(pt.label, lx, ly);
      _ctx.fillText(pt.label, lx, ly);
      _ctx.restore();
    }
  }
}

// ─── Side-length labels ───────────────────────────────────────────────────────

function _drawSideLengthLabels() {
  for (const shape of State.shapes) {
    if (!shape.locked) continue;
    const pts = shape.vertexIds.map(id => getPoint(id)).filter(Boolean);
    const n   = pts.length;
    const centroid = _centroid(pts);
    const color = SHAPE_COLORS[shape.colorIdx % SHAPE_COLORS.length];

    for (let i = 0; i < n; i++) {
      const a  = pts[i];
      const b  = pts[(i + 1) % n];
      const mp = midpoint(a, b);

      // Perpendicular offset away from centroid
      const edgeLen = distance(a, b);
      if (edgeLen < 5) continue;
      const ex = (b.x - a.x) / edgeLen;
      const ey = (b.y - a.y) / edgeLen;
      const nx = -ey, ny = ex;  // rotate 90°

      // Decide which side of the edge is outward (away from centroid)
      const toCentX = centroid.x - mp.x;
      const toCentY = centroid.y - mp.y;
      const sign = (toCentX * nx + toCentY * ny) < 0 ? 1 : -1;

      const labelOff = 16;
      const lx = mp.x + sign * nx * labelOff;
      const ly = mp.y + sign * ny * labelOff;

      const labelText = Math.round(edgeLen) + 'px';

      _ctx.save();
      _ctx.font         = '10px "Fira Code", monospace';
      _ctx.fillStyle    = color.stroke.replace(')', ', 0.6)').replace('rgb', 'rgba');
      _ctx.textAlign    = 'center';
      _ctx.textBaseline = 'middle';
      _ctx.fillText(labelText, lx, ly);
      _ctx.restore();
    }
  }
}

// ─── Highlight (for solver) ───────────────────────────────────────────────────

/**
 * Glow highlighted vertices if State.solutionSteps contains a step with highlights.
 */
function _drawHighlights() {
  const steps = State.solutionSteps;
  if (!steps.length) return;

  // Collect all labels to highlight from the latest step
  const latestStep = steps[steps.length - 1];
  if (!latestStep?.highlight?.length) return;

  const targetLabels = new Set(latestStep.highlight);
  for (const pt of State.points) {
    if (!pt.label || !targetLabels.has(pt.label)) continue;
    _ctx.save();
    _ctx.shadowBlur   = 20;
    _ctx.shadowColor  = '#00d4ff';
    _ctx.strokeStyle  = '#00d4ff';
    _ctx.lineWidth    = 2.5;
    _ctx.beginPath();
    _ctx.arc(pt.x, pt.y, 9, 0, Math.PI * 2);
    _ctx.stroke();
    _ctx.restore();
  }
}

// ─── Right-angle markers ──────────────────────────────────────────────────────

function _drawRightAngleMarkers(pts, shape) {
  if (!shape.detectedInfo) return;
  const angles = shape.detectedInfo.angles;
  const n = pts.length;

  for (let i = 0; i < n; i++) {
    if (Math.abs(angles[i] - 90) > 3) continue;  // Only draw on right angles

    const B = pts[i];
    const A = pts[(i - 1 + n) % n];
    const C = pts[(i + 1) % n];

    const size = 12;
    const dAB  = distance(A, B) || 1;
    const dCB  = distance(C, B) || 1;

    const uAB = { x: (A.x - B.x) / dAB, y: (A.y - B.y) / dAB };
    const uCB = { x: (C.x - B.x) / dCB, y: (C.y - B.y) / dCB };

    const p1 = { x: B.x + uAB.x * size, y: B.y + uAB.y * size };
    const p2 = { x: B.x + uAB.x * size + uCB.x * size, y: B.y + uAB.y * size + uCB.y * size };
    const p3 = { x: B.x + uCB.x * size, y: B.y + uCB.y * size };

    const color = SHAPE_COLORS[shape.colorIdx % SHAPE_COLORS.length];
    _ctx.save();
    _ctx.strokeStyle = color.stroke;
    _ctx.lineWidth   = 1.5;
    _ctx.globalAlpha = 0.7;
    _ctx.beginPath();
    _ctx.moveTo(p1.x, p1.y);
    _ctx.lineTo(p2.x, p2.y);
    _ctx.lineTo(p3.x, p3.y);
    _ctx.stroke();
    _ctx.restore();
  }
}

// ─── Angle arcs ───────────────────────────────────────────────────────────────

function _drawAngleArcs(pts, strokeColor) {
  const n = pts.length;

  for (let i = 0; i < n; i++) {
    const B = pts[i];
    const A = pts[(i - 1 + n) % n];
    const C = pts[(i + 1) % n];

    const angle = angleBetween(A, B, C);
    // Skip right angles (they get the square marker)
    if (Math.abs(angle - 90) < 3) continue;
    // Skip very obtuse / nearly-straight (visual clutter)
    if (angle > 170) continue;

    // Compute start/end angles in canvas angle space
    const startAngle = Math.atan2(A.y - B.y, A.x - B.x);
    const endAngle   = Math.atan2(C.y - B.y, C.x - B.x);

    _ctx.save();
    _ctx.strokeStyle = strokeColor;
    _ctx.lineWidth   = 1.2;
    _ctx.globalAlpha = 0.45;
    _ctx.beginPath();
    _ctx.arc(B.x, B.y, 18, startAngle, endAngle, _isClockwise(A, B, C));
    _ctx.stroke();
    _ctx.restore();
  }
}

/** Returns true if the turn A→B→C is clockwise (canvas y-down coord system). */
function _isClockwise(A, B, C) {
  const cross = (A.x - B.x) * (C.y - B.y) - (A.y - B.y) * (C.x - B.x);
  return cross > 0;  // positive cross → clockwise in y-down
}

// ─── Primitive helpers ────────────────────────────────────────────────────────

function _drawDot(x, y, r, color) {
  _ctx.save();
  _ctx.fillStyle = color;
  _ctx.beginPath();
  _ctx.arc(x, y, r, 0, Math.PI * 2);
  _ctx.fill();
  _ctx.restore();
}

function _drawCursorRing(pos) {
  const snapped = pos.snapped;
  _ctx.save();
  _ctx.strokeStyle = snapped ? '#00d4ff' : 'rgba(0,212,255,0.4)';
  _ctx.lineWidth   = snapped ? 2 : 1.5;
  _ctx.beginPath();
  _ctx.arc(pos.x, pos.y, snapped ? 8 : 5, 0, Math.PI * 2);
  _ctx.stroke();
  _ctx.restore();
}

/** Centroid of a polygon's vertex array. */
function _centroid(pts) {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  return { x: cx, y: cy };
}
