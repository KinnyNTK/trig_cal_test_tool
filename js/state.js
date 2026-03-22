/**
 * state.js — Central Application State
 * ─────────────────────────────────────
 * Single source of truth for all application data.
 * Every module imports this object; no module stores its own mutable state.
 *
 * Data model overview:
 *   Points   → { id, x, y, label }
 *   Shapes   → { id, type, subtype, vertexIds[], locked, colorIdx, detectedInfo }
 *   Lines    → { id, type, points[{x,y}] }  ← construction / annotation lines
 */

// ─── Core State Object ───────────────────────────────────────────────────────

export const State = {
  // Active tool mode
  mode: 'draw', // 'draw' | 'addLine' | 'parallel' | 'perpendicular' | 'solve'

  // ── Geometry entities ──────────────────────────────────────────────────────
  points:             [],   // Array<Point>
  shapes:             [],   // Array<Shape>
  constructionLines:  [],   // Array<ConstructionLine>

  // ── In-progress drawing ───────────────────────────────────────────────────
  currentVertices: [],    // Array<string> – point IDs being drawn
  tempPoint:       null,  // {x, y} – live mouse cursor position for preview

  // ── Construction line workflow (3-click process) ──────────────────────────
  constructionClickCount: 0,
  constructionRefP1:      null, // {x, y} reference point 1
  constructionRefP2:      null, // {x, y} reference point 2

  // ── Add-line workflow (2-click process) ───────────────────────────────────
  lineStart: null, // Point object

  // ── Solver state ──────────────────────────────────────────────────────────
  knownValues:    {},  // { 'side_AB': 5, 'angle_A': 90, ... }
  solutionSteps:  [],  // Array<SolverStep>
  solveTarget:    null,

  // ── UI state ──────────────────────────────────────────────────────────────
  hoveredPointId:  null,
  snapRadius:      14,    // pixels – snap distance to existing points
  selectedShapeId: null,

  // ── Canvas dimensions ─────────────────────────────────────────────────────
  canvasWidth:  0,
  canvasHeight: 0,
};

// ─── ID Generator ────────────────────────────────────────────────────────────

let _idSeq = 0;

/** Create a new unique string ID. */
export function newId() {
  return `pt_${++_idSeq}_${Date.now()}`;
}

// ─── Accessors ────────────────────────────────────────────────────────────────

/** Find a point by ID. Returns null if not found. */
export function getPoint(id) {
  return State.points.find(p => p.id === id) ?? null;
}

/** Find a shape by ID. Returns null if not found. */
export function getShape(id) {
  return State.shapes.find(s => s.id === id) ?? null;
}

// ─── Reset ────────────────────────────────────────────────────────────────────

/**
 * Hard-reset all state to initial values.
 * Called by the Reset tool.
 */
export function resetState() {
  State.mode                   = 'draw';
  State.points                 = [];
  State.shapes                 = [];
  State.constructionLines      = [];
  State.currentVertices        = [];
  State.tempPoint              = null;
  State.constructionClickCount = 0;
  State.constructionRefP1      = null;
  State.constructionRefP2      = null;
  State.lineStart              = null;
  State.knownValues            = {};
  State.solutionSteps          = [];
  State.solveTarget            = null;
  State.hoveredPointId         = null;
  State.selectedShapeId        = null;
  // Keep canvasWidth / canvasHeight – they reflect the DOM, not the drawing
}
