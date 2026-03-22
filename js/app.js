/**
 * app.js — Application Controller
 * ─────────────────────────────────
 * Bootstraps the app:
 *   1. Initialises the canvas and wires resize handling
 *   2. Connects toolbar buttons to mode changes
 *   3. Listens for canvas callbacks (shape closed, point placed, line added)
 *   4. Drives the lock-shape flow: detect → label → render
 *   5. Manages the solver sidebar: known inputs, unknowns list, step output
 *   6. Keyboard shortcuts (Enter → close shape, Escape → cancel)
 *
 * Imports everything else; nothing else imports app.js.
 */

import { State, newId, resetState } from './state.js';
import { initCanvas, redraw, closeShapeViaKeyboard } from './canvas.js';
import { detectShape }       from './shapeDetector.js';
import { assignLabels, clearLabels } from './labeling.js';
import { addDottedLine, addParallelLine, addPerpendicularLine } from './construction.js';
import { computeMeasurements, getVariables, solveShape } from './solver.js';
import { renderStepsHTML, formatVarName, unitFor } from './steps.js';

// ─── DOM refs ────────────────────────────────────────────────────────────────

const canvas       = document.getElementById('main-canvas');
const toolbar      = document.getElementById('toolbar');
const sidebar      = document.getElementById('sidebar');

// Toolbar buttons
const btnDraw      = document.getElementById('btn-draw');
const btnLock      = document.getElementById('btn-lock');
const btnAddLine   = document.getElementById('btn-add-line');
const btnParallel  = document.getElementById('btn-parallel');
const btnPerp      = document.getElementById('btn-perp');
const btnSolve     = document.getElementById('btn-solve');
const btnReset     = document.getElementById('btn-reset');

// Sidebar panels
const panelProps   = document.getElementById('panel-props');
const panelSteps   = document.getElementById('panel-steps');
const tabProps     = document.getElementById('tab-props');
const tabSteps     = document.getElementById('tab-steps');

// Properties panel
const shapeSelect  = document.getElementById('shape-select');
const knownList    = document.getElementById('known-list');
const unknownList  = document.getElementById('unknown-list');
const btnUseMeas   = document.getElementById('btn-use-measured');

// Steps panel
const stepsOutput  = document.getElementById('steps-output');

// Status bar
const statusBar    = document.getElementById('status-bar');

// ─── Boot ─────────────────────────────────────────────────────────────────────

window.addEventListener('DOMContentLoaded', () => {
  _resizeCanvas();

  initCanvas(canvas, {
    onShapeClosed:      _onShapeClosed,
    onPointPlaced:      _onPointPlaced,
    onAddLine:          _onAddLine,
    onConstructionLine: _onConstructionLine,
  });

  _bindToolbar();
  _bindSidebar();
  _bindKeyboard();

  // ResizeObserver keeps canvas in sync with its CSS container
  const ro = new ResizeObserver(() => { _resizeCanvas(); redraw(); });
  ro.observe(canvas.parentElement);

  _setMode('draw');
  _setStatus('Click on the canvas to place vertices. Press Enter or click the first vertex to close a shape.');
  redraw();
});

// ─── Canvas resize ────────────────────────────────────────────────────────────

function _resizeCanvas() {
  const parent = canvas.parentElement;
  const w = parent.clientWidth;
  const h = parent.clientHeight;
  canvas.width  = w;
  canvas.height = h;
  canvas.style.width  = w + 'px';
  canvas.style.height = h + 'px';
  State.canvasWidth  = w;
  State.canvasHeight = h;
}

// ─── Mode management ──────────────────────────────────────────────────────────

const MODE_BUTTONS = {
  draw:          btnDraw,
  addLine:       btnAddLine,
  parallel:      btnParallel,
  perpendicular: btnPerp,
  solve:         btnSolve,
};

const MODE_STATUS = {
  draw:          'Click to place vertices. Click the first vertex (or press Enter) to close a shape.',
  addLine:       'Click two points to draw a dotted construction line.',
  parallel:      'Click reference point 1 → reference point 2 → "through" point for parallel line.',
  perpendicular: 'Click reference point 1 → reference point 2 → "through" point for perpendicular line.',
  solve:         'Use the sidebar to enter known values and solve for unknowns.',
};

function _setMode(mode) {
  State.mode = mode;

  // Reset workflow state
  State.constructionClickCount = 0;
  State.constructionRefP1 = null;
  State.constructionRefP2 = null;
  State.lineStart = null;

  // Update active button styling
  Object.entries(MODE_BUTTONS).forEach(([m, btn]) => {
    if (!btn) return;
    btn.classList.toggle('active', m === mode);
  });

  _setStatus(MODE_STATUS[mode] || '');
  redraw();
}

// ─── Toolbar wiring ───────────────────────────────────────────────────────────

function _bindToolbar() {
  btnDraw    ?.addEventListener('click', () => _setMode('draw'));
  btnAddLine ?.addEventListener('click', () => _setMode('addLine'));
  btnParallel?.addEventListener('click', () => _setMode('parallel'));
  btnPerp    ?.addEventListener('click', () => _setMode('perpendicular'));
  btnSolve   ?.addEventListener('click', () => { _setMode('solve'); _switchTab('steps'); _buildSolverUI(); });
  btnReset   ?.addEventListener('click', _onReset);

  btnLock?.addEventListener('click', () => {
    if (State.currentVertices.length >= 3) {
      _lockCurrentShape(State.currentVertices);
      State.currentVertices = [];
      redraw();
    } else {
      _setStatus('⚠  Draw at least 3 vertices before locking.', 'warn');
    }
  });
}

// ─── Keyboard shortcuts ───────────────────────────────────────────────────────

function _bindKeyboard() {
  window.addEventListener('keydown', e => {
    if (e.key === 'Enter' && State.mode === 'draw') {
      closeShapeViaKeyboard();
    }
    if (e.key === 'Escape') {
      // Cancel any in-progress workflow
      State.currentVertices = [];
      State.constructionClickCount = 0;
      State.constructionRefP1 = null;
      State.constructionRefP2 = null;
      State.lineStart = null;
      _setMode('draw');
      redraw();
    }
  });
}

// ─── Canvas callbacks ─────────────────────────────────────────────────────────

function _onPointPlaced(pt) {
  const n = State.currentVertices.length;
  _setStatus(`Vertex ${n} placed. ${n >= 3 ? 'Click the first vertex or press Enter to close.' : 'Keep clicking to add more vertices.'}`);
}

/**
 * Called by canvas.js after a shape is closed (click on first vertex or Enter).
 * @param {string[]} vertexIds – ordered IDs of the vertices
 */
function _onShapeClosed(vertexIds) {
  _lockCurrentShape(vertexIds);
}

function _lockCurrentShape(vertexIds) {
  const pts = vertexIds.map(id => State.points.find(p => p.id === id)).filter(Boolean);
  if (pts.length < 3) return;

  const detected = detectShape(pts);
  if (detected.type === 'invalid') {
    _setStatus('⚠  Shape could not be detected. Try again.', 'warn');
    return;
  }

  const shapeId = newId().replace('pt_', 'sh_');
  const shape = {
    id:           shapeId,
    type:         detected.type,
    subtype:      detected.subtype,
    vertexIds:    [...vertexIds],
    locked:       true,
    colorIdx:     State.shapes.length,
    detectedInfo: detected,
  };

  State.shapes.push(shape);
  assignLabels(vertexIds);

  // Show a nice confirmation
  const label = detected.subtype || detected.type;
  _setStatus(`✓  Locked: ${label} (${pts.length} vertices)`);
  _buildSolverUI();   // refresh sidebar shape list
  redraw();
}

function _onAddLine(p1, p2) {
  addDottedLine(p1, p2);
  _setStatus('Construction line added.');
  redraw();
}

function _onConstructionLine(mode, refP1, refP2, through) {
  if (mode === 'parallel') {
    addParallelLine(refP1, refP2, through);
    _setStatus('Parallel line added.');
  } else if (mode === 'perpendicular') {
    addPerpendicularLine(refP1, refP2, through);
    _setStatus('Perpendicular line added.');
  }
  redraw();
}

// ─── Reset ────────────────────────────────────────────────────────────────────

function _onReset() {
  if (!confirm('Reset everything? All shapes and construction lines will be cleared.')) return;
  resetState();
  _setMode('draw');
  _clearSolverUI();
  redraw();
}

// ─── Sidebar — tab switching ───────────────────────────────────────────────────

function _bindSidebar() {
  tabProps?.addEventListener('click', () => _switchTab('props'));
  tabSteps?.addEventListener('click', () => _switchTab('steps'));
  btnUseMeas?.addEventListener('click', _fillMeasuredValues);
}

function _switchTab(tab) {
  const isProps = tab === 'props';
  panelProps?.classList.toggle('hidden', !isProps);
  panelSteps?.classList.toggle('hidden', isProps);
  tabProps?.classList.toggle('active', isProps);
  tabSteps?.classList.toggle('active', !isProps);
}

// ─── Solver sidebar UI ────────────────────────────────────────────────────────

/** Re-build the full solver sidebar from current State.shapes. */
function _buildSolverUI() {
  if (!State.shapes.length) { _clearSolverUI(); return; }

  // Populate shape picker
  if (shapeSelect) {
    shapeSelect.innerHTML = '';
    for (const shape of State.shapes) {
      const pts  = shape.vertexIds.map(id => State.points.find(p => p.id === id)).filter(Boolean);
      const lbls = pts.map(p => p.label || '?').join('');
      const opt  = document.createElement('option');
      opt.value      = shape.id;
      opt.textContent = `${shape.subtype || shape.type} ${lbls}`;
      shapeSelect.appendChild(opt);
    }
    shapeSelect.removeEventListener('change', _onShapeSelected);
    shapeSelect.addEventListener('change', _onShapeSelected);
    _onShapeSelected(); // populate for default selection
  }
}

function _onShapeSelected() {
  const shapeId = shapeSelect?.value;
  if (!shapeId) return;

  State.selectedShapeId = shapeId;
  const shape = State.shapes.find(s => s.id === shapeId);
  if (!shape) return;

  // Build "Known Values" input rows
  _buildKnownInputs(shape);
  // Build "Unknowns" list
  _buildUnknownsList(shape);
  redraw();
}

function _buildKnownInputs(shape) {
  if (!knownList) return;
  knownList.innerHTML = '';

  const vars = getVariables(shape);
  for (const key of vars) {
    const row  = document.createElement('div');
    row.className = 'known-row';

    const lbl = document.createElement('label');
    lbl.textContent = formatVarName(key) + ' ' + unitFor(key);

    const inp = document.createElement('input');
    inp.type        = 'number';
    inp.step        = 'any';
    inp.placeholder = '?';
    inp.dataset.key = key;
    inp.value       = State.knownValues[key] !== undefined ? State.knownValues[key] : '';

    inp.addEventListener('input', () => {
      const v = parseFloat(inp.value);
      if (isNaN(v) || inp.value === '') {
        delete State.knownValues[key];
      } else {
        State.knownValues[key] = v;
      }
      _buildUnknownsList(shape);
    });

    row.appendChild(lbl);
    row.appendChild(inp);
    knownList.appendChild(row);
  }
}

function _buildUnknownsList(shape) {
  if (!unknownList) return;
  unknownList.innerHTML = '';

  const vars  = getVariables(shape);
  const known = new Set(Object.keys(State.knownValues));
  const unknowns = vars.filter(k => !known.has(k));

  if (!unknowns.length) {
    unknownList.innerHTML = '<p class="hint">All variables are known!</p>';
    return;
  }

  const header = document.createElement('p');
  header.className = 'hint';
  header.textContent = 'Click an unknown to solve for it:';
  unknownList.appendChild(header);

  for (const key of unknowns) {
    const btn = document.createElement('button');
    btn.className = 'unknown-btn';
    btn.textContent = formatVarName(key) + ' ' + unitFor(key);
    btn.addEventListener('click', () => _solveFor(shape, key));
    unknownList.appendChild(btn);
  }
}

/** Run solver targeting a specific unknown, then display steps. */
function _solveFor(shape, targetKey) {
  const result = solveShape(shape, { ...State.knownValues });

  State.solutionSteps = result.steps;
  State.solveTarget   = targetKey;

  // Populate the target with the derived value if found
  if (result.solved[targetKey] !== undefined) {
    _setStatus(`✓  ${formatVarName(targetKey)} = ${result.solved[targetKey].toFixed(4)} ${unitFor(targetKey)}`);
  } else {
    _setStatus(`⚠  Could not solve for ${formatVarName(targetKey)}. Provide more known values.`, 'warn');
  }

  // Show steps panel
  _switchTab('steps');
  if (stepsOutput) stepsOutput.innerHTML = renderStepsHTML(result.steps);
  redraw();
}

/** Populate all known-value inputs from the actual measured canvas positions. */
function _fillMeasuredValues() {
  const shapeId = shapeSelect?.value;
  if (!shapeId) return;
  const shape = State.shapes.find(s => s.id === shapeId);
  if (!shape) return;

  const measurements = computeMeasurements(shape);
  // Merge into knownValues
  Object.assign(State.knownValues, measurements.sides, measurements.angles);
  // Refresh input fields
  _buildKnownInputs(shape);
  _buildUnknownsList(shape);
  _setStatus('✓  Filled measured values from canvas.');
}

/** Trigger a full auto-solve with all currently known values. */
function _buildSolveAll(shape) {
  const result = solveShape(shape, { ...State.knownValues });
  State.solutionSteps = result.steps;

  // Fill any derived values back into knownValues for display
  Object.assign(State.knownValues, result.solved);
  _buildKnownInputs(shape);
  _buildUnknownsList(shape);

  _switchTab('steps');
  if (stepsOutput) stepsOutput.innerHTML = renderStepsHTML(result.steps);
  redraw();
}

function _clearSolverUI() {
  if (shapeSelect)  shapeSelect.innerHTML = '';
  if (knownList)    knownList.innerHTML   = '<p class="hint">Lock a shape first.</p>';
  if (unknownList)  unknownList.innerHTML = '';
  if (stepsOutput)  stepsOutput.innerHTML = '';
}

// ─── Status bar ───────────────────────────────────────────────────────────────

let _statusTimer = null;

function _setStatus(msg, level = 'info') {
  if (!statusBar) return;
  statusBar.textContent = msg;
  statusBar.className   = `status-bar status-${level}`;
  clearTimeout(_statusTimer);
  if (level === 'warn') {
    _statusTimer = setTimeout(() => { statusBar.textContent = ''; }, 4000);
  }
}
