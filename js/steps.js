/**
 * steps.js — Explanation Generator & Step Formatter
 * ───────────────────────────────────────────────────
 * Transforms raw SolverStep objects (from solver.js) into rich HTML
 * for display in the sidebar.  Also provides filtering helpers so the
 * app can show a "just the steps needed for this answer" view.
 *
 * Exported API:
 *   renderStepsHTML(steps)      → HTML string for the steps panel
 *   filterStepsForTarget(steps, targetKey) → subset of steps
 *   formatVarName(key)          → human-readable variable name
 *   formatRuleName(rule)        → human-readable rule name
 */

// ─── Rule Metadata ───────────────────────────────────────────────────────────

const RULE_META = {
  angleSum:   { name:'Angle Sum',             icon:'∠',     color:'var(--accent)' },
  pythagoras: { name:'Pythagorean Theorem',   icon:'a²+b²', color:'#7c5cff' },
  soh:        { name:'SOH  (sin = opp/hyp)',  icon:'sin',   color:'#ff6b35' },
  soh_hyp:    { name:'SOH  (hyp = opp/sin)',  icon:'sin',   color:'#ff6b35' },
  cah:        { name:'CAH  (cos = adj/hyp)',  icon:'cos',   color:'#00d4aa' },
  cah_hyp:    { name:'CAH  (hyp = adj/cos)',  icon:'cos',   color:'#00d4aa' },
  toa:        { name:'TOA  (tan = opp/adj)',  icon:'tan',   color:'#ffc300' },
  toa_adj:    { name:'TOA  (adj = opp/tan)',  icon:'tan',   color:'#ffc300' },
  inv_sin:    { name:'Inverse Sine',          icon:'sin⁻¹', color:'#ff6b35' },
  inv_cos:    { name:'Inverse Cosine',        icon:'cos⁻¹', color:'#00d4aa' },
  inv_tan:    { name:'Inverse Tangent',       icon:'tan⁻¹', color:'#ffc300' },
  lawSines_s: { name:'Law of Sines (side)',   icon:'⊿',     color:'#ff5282' },
  lawSines_a: { name:'Law of Sines (angle)',  icon:'⊿',     color:'#ff5282' },
  lawCos_s:   { name:'Law of Cosines (side)', icon:'⊿',     color:'#7c5cff' },
  lawCos_a:   { name:'Law of Cosines (angle)',icon:'⊿',     color:'#7c5cff' },
  rectAngle:  { name:'Rectangle Property',   icon:'□',     color:'#00d4aa' },
  rectOpp:    { name:'Rectangle Property',   icon:'□',     color:'#00d4aa' },
  rectDiag:   { name:'Rectangle Diagonal',   icon:'╲',     color:'#ffc300' },
  sqAngle:    { name:'Square Property',      icon:'■',     color:'#00d4aa' },
  sqSide:     { name:'Square Property',      icon:'■',     color:'#00d4aa' },
  sqDiag:     { name:'Square Diagonal',      icon:'╲',     color:'#ffc300' },
};

/** Get rule metadata, with a sensible fallback for unknown rules. */
function getMeta(rule) {
  return RULE_META[rule] ?? { name: rule, icon: '→', color: 'var(--muted)' };
}

// ─── Variable Name Formatting ─────────────────────────────────────────────────

/**
 * Convert a solver key into a human-friendly label.
 *
 * Examples:
 *   'side_AB'       → 'Side AB'
 *   'angle_A'       → 'Angle ∠A'
 *   'diag_AC'       → 'Diagonal AC'
 *   'side_opp_A'    → 'Side opposite A'
 */
export function formatVarName(key) {
  if (key.startsWith('side_opp_')) return `Side opposite ${key.replace('side_opp_', '')}`;
  if (key.startsWith('side_'))     return `Side ${key.replace('side_', '')}`;
  if (key.startsWith('angle_'))    return `Angle ∠${key.replace('angle_', '')}`;
  if (key.startsWith('diag_'))     return `Diagonal ${key.replace('diag_', '')}`;
  return key;
}

/** Unit suffix for a variable key ('°' for angles, '' otherwise). */
export function unitFor(key) {
  return key.startsWith('angle_') ? '°' : '';
}

/** Human-readable rule name. */
export function formatRuleName(rule) {
  return getMeta(rule).name;
}

// ─── Step Filtering ───────────────────────────────────────────────────────────

/**
 * Return only the steps needed to derive `targetKey`.
 *
 * Strategy: include all steps up to and including the last step that
 * produced `targetKey`, trimming any trailing unrelated steps.
 *
 * @param {SolverStep[]} steps
 * @param {string}       targetKey
 * @returns {SolverStep[]}
 */
export function filterStepsForTarget(steps, targetKey) {
  let lastIdx = -1;
  for (let i = 0; i < steps.length; i++) {
    if (steps[i].derived === targetKey) lastIdx = i;
  }
  if (lastIdx === -1) return [...steps]; // target not found – return all
  return steps.slice(0, lastIdx + 1);
}

// ─── HTML Rendering ──────────────────────────────────────────────────────────

/**
 * Build the full HTML string for the steps panel.
 *
 * Each step is rendered as a card with:
 *   • Numbered badge
 *   • Coloured rule icon + rule name
 *   • Plain-English description
 *   • Substituted formula (monospace)
 *   • Result line (bold)
 *
 * @param {SolverStep[]} steps
 * @returns {string}  HTML string
 */
export function renderStepsHTML(steps) {
  if (!steps || steps.length === 0) {
    return '<p class="empty-state">No steps to show. Enter known values and press Solve.</p>';
  }

  return steps.map((step, i) => {
    const meta  = getMeta(step.rule);
    const varName = formatVarName(step.derived);
    const unit    = unitFor(step.derived);

    return /* html */ `
<div class="step-card" style="--step-color:${meta.color}; animation-delay:${i * 0.07}s">
  <div class="step-number">${i + 1}</div>
  <div class="step-body">
    <div class="step-rule-name">
      <span class="step-icon" style="color:${meta.color}">${meta.icon}</span>
      ${escapeHtml(meta.name)}
    </div>
    <div class="step-desc">${escapeHtml(step.description)}</div>
    <div class="step-formula">${escapeHtml(step.formula)}</div>
    <div class="step-result">
      ∴ ${escapeHtml(varName)} =
      <strong class="step-value" style="color:${meta.color}">${step.value}${unit}</strong>
    </div>
  </div>
</div>`;
  }).join('\n');
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
