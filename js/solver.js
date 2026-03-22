/**
 * solver.js — Trigonometry & Geometry Solving Engine
 * ────────────────────────────────────────────────────
 * Uses rule-based FORWARD CHAINING to derive all solvable unknowns from
 * a set of known values and a locked shape.
 *
 * Supported shapes:   triangle, square, rectangle
 * Supported rules:
 *   Triangle
 *     1. Angle Sum              A + B + C = 180°
 *     2. Pythagorean Theorem    a² + b² = c²           (right triangles)
 *     3. SOH – sin(θ) = opp/hyp
 *     4. CAH – cos(θ) = adj/hyp
 *     5. TOA – tan(θ) = opp/adj
 *     6. Inverse sin/cos/tan    for finding angles
 *     7. Law of Sines           a/sin A = b/sin B = c/sin C
 *     8. Law of Cosines         c² = a²+b²−2ab·cos C
 *   Rectangle
 *     Opposite sides equal, all angles 90°, diagonal via Pythagoras
 *   Square
 *     All sides equal, all angles 90°, diagonal = s√2
 *
 * SolverStep schema:
 *   {
 *     rule:        string   ← machine key (e.g. 'soh', 'pythagoras')
 *     derived:     string   ← variable key that was found (e.g. 'side_AB')
 *     value:       number   ← the derived value
 *     description: string   ← one-line plain English
 *     formula:     string   ← fully substituted formula string
 *     highlight:   string[] ← vertex labels to highlight on canvas
 *   }
 */

import { distance, angleBetween, round, toRad, toDeg } from './geometry.js';
import { getPoint } from './state.js';

// ─── Shape Measurement ───────────────────────────────────────────────────────

/**
 * Compute all measurable values of a shape directly from its vertex coordinates.
 * Returns side lengths and angles keyed by vertex labels.
 *
 * Used to (a) display actual measurements in the sidebar and
 *          (b) pre-populate knownValues when the user clicks "Use Measured Values".
 *
 * @param {Shape} shape
 * @returns {{ sides:{[key:string]:number}, angles:{[key:string]:number} }}
 */
export function computeMeasurements(shape) {
  const pts = shape.vertexIds.map(id => getPoint(id)).filter(Boolean);
  const n   = pts.length;
  if (n < 2) return { sides: {}, angles: {} };

  const sides  = {};
  const angles = {};

  // Side lengths between consecutive vertices
  for (let i = 0; i < n; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    if (p1.label && p2.label) {
      const key    = `side_${p1.label}${p2.label}`;
      const revKey = `side_${p2.label}${p1.label}`;
      const len    = round(distance(p1, p2), 2);
      sides[key]    = len;
      sides[revKey] = len; // Symmetrical – AB == BA
    }
  }

  // Interior angles
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    if (curr.label) {
      angles[`angle_${curr.label}`] = round(angleBetween(prev, curr, next), 2);
    }
  }

  return { sides, angles };
}

/**
 * Return all variable names (side_XX and angle_X) that exist for a given shape.
 * Used to populate the sidebar inputs.
 */
export function getVariables(shape) {
  const pts  = shape.vertexIds.map(id => getPoint(id)).filter(Boolean);
  const n    = pts.length;
  const vars = [];

  for (let i = 0; i < n; i++) {
    const p1 = pts[i], p2 = pts[(i + 1) % n];
    if (p1.label && p2.label) vars.push(`side_${p1.label}${p2.label}`);
  }
  for (const pt of pts) {
    if (pt.label) vars.push(`angle_${pt.label}`);
  }
  return vars;
}

// ─── Main Dispatcher ─────────────────────────────────────────────────────────

/**
 * Solve a shape given the current known values.
 * Dispatches to the appropriate solver based on shape.type.
 *
 * @param {Shape}  shape
 * @param {object} knownValues  – { 'side_AB': 5, 'angle_A': 90, ... }
 * @returns {{ solved: object, steps: SolverStep[] }}
 */
export function solveShape(shape, knownValues) {
  switch (shape.type) {
    case 'triangle':
    case 'right':
      return solveTriangle(shape, knownValues);
    case 'square':
      return solveSquare(shape, knownValues);
    case 'rectangle':
      return solveRectangle(shape, knownValues);
    default:
      // Generic: only apply angle sum for polygons
      return { solved: { ...knownValues }, steps: [] };
  }
}

// ─── Triangle Solver ─────────────────────────────────────────────────────────

/**
 * Full triangle solver using forward chaining.
 * Iterates over all rules until no new values can be derived.
 *
 * In a triangle ABC:
 *   Side a = BC  (opposite angle A)
 *   Side b = CA  (opposite angle B)
 *   Side c = AB  (opposite angle C)
 */
function solveTriangle(shape, knownValues) {
  const pts = shape.vertexIds.map(id => getPoint(id)).filter(Boolean);
  if (pts.length !== 3) return { solved: { ...knownValues }, steps: [] };

  const [A, B, C] = pts;
  const la = A.label, lb = B.label, lc = C.label;

  // Working copy – we'll add to this
  const known = { ...knownValues };
  const steps = [];

  // ── Accessors / Mutators ──────────────────────────────────────────────────
  // getSide / setSide handle both 'side_AB' and 'side_BA' transparently
  const getSide = (l1, l2) =>
    known[`side_${l1}${l2}`] ?? known[`side_${l2}${l1}`];
  const setSide = (l1, l2, val) => {
    if (getSide(l1, l2) !== undefined) return; // never overwrite
    known[`side_${l1}${l2}`] = val;
    known[`side_${l2}${l1}`] = val; // symmetric
  };
  const getAng = (l)      => known[`angle_${l}`];
  const setAng = (l, val) => { if (known[`angle_${l}`] === undefined) known[`angle_${l}`] = val; };
  const hasAng = (l)      => known[`angle_${l}`] !== undefined;

  /** Push a step; only if we haven't derived this key before. */
  const addStep = (step) => {
    const alreadyDone = steps.some(s => s.derived === step.derived);
    if (!alreadyDone) steps.push(step);
  };

  // Iterate until stable
  let changed = true;
  let safety  = 30;
  while (changed && safety-- > 0) {
    changed = false;

    // ── Rule 1: Angle Sum ─────────────────────────────────────────────────
    const [aA, aB, aC] = [getAng(la), getAng(lb), getAng(lc)];
    {
      const known2 = [aA, aB, aC].filter(v => v !== undefined);
      if (known2.length === 2) {
        if (!hasAng(la)) {
          const val = round(180 - aB - aC, 4);
          setAng(la, val);
          addStep({ rule:'angleSum', derived:`angle_${la}`, value:val,
            description:`Angle sum in △${la}${lb}${lc}: ∠${la} = 180° − ∠${lb} − ∠${lc}`,
            formula:`∠${la} = 180° − ${aB}° − ${aC}° = ${val}°`,
            highlight:[la, lb, lc] });
          changed = true;
        } else if (!hasAng(lb)) {
          const val = round(180 - aA - aC, 4);
          setAng(lb, val);
          addStep({ rule:'angleSum', derived:`angle_${lb}`, value:val,
            description:`Angle sum in △${la}${lb}${lc}: ∠${lb} = 180° − ∠${la} − ∠${lc}`,
            formula:`∠${lb} = 180° − ${aA}° − ${aC}° = ${val}°`,
            highlight:[la, lb, lc] });
          changed = true;
        } else if (!hasAng(lc)) {
          const val = round(180 - aA - aB, 4);
          setAng(lc, val);
          addStep({ rule:'angleSum', derived:`angle_${lc}`, value:val,
            description:`Angle sum in △${la}${lb}${lc}: ∠${lc} = 180° − ∠${la} − ∠${lb}`,
            formula:`∠${lc} = 180° − ${aA}° − ${aB}° = ${val}°`,
            highlight:[la, lb, lc] });
          changed = true;
        }
      }
    }

    // ── Find right-angle vertex ────────────────────────────────────────────
    let rVertex = null; // label of vertex with 90° angle
    for (const l of [la, lb, lc]) {
      const ang = getAng(l);
      if (ang !== undefined && Math.abs(ang - 90) < 1.5) { rVertex = l; break; }
    }

    if (rVertex) {
      // Identify legs and hypotenuse
      // In right triangle at R, with vertices R, V1, V2:
      //   hypotenuse = V1–V2  (opposite the right angle)
      //   legs = R–V1 and R–V2
      const [v1, v2] = [la, lb, lc].filter(l => l !== rVertex);

      const hyp  = getSide(v1, v2);  // hypotenuse V1V2
      const leg1 = getSide(rVertex, v1); // leg R–V1
      const leg2 = getSide(rVertex, v2); // leg R–V2

      // ── Rule 2: Pythagorean Theorem ──────────────────────────────────────
      if (leg1 !== undefined && leg2 !== undefined && hyp === undefined) {
        const val = round(Math.sqrt(leg1**2 + leg2**2), 4);
        setSide(v1, v2, val);
        addStep({ rule:'pythagoras', derived:`side_${v1}${v2}`, value:val,
          description:`Pythagorean Theorem: hypotenuse² = leg₁² + leg₂²`,
          formula:`${v1}${v2} = √(${leg1}² + ${leg2}²) = √${round(leg1**2+leg2**2,4)} = ${val}`,
          highlight:[rVertex, v1, v2] });
        changed = true;
      }
      if (hyp !== undefined && leg1 !== undefined && leg2 === undefined) {
        const radicand = hyp**2 - leg1**2;
        if (radicand >= 0) {
          const val = round(Math.sqrt(radicand), 4);
          setSide(rVertex, v2, val);
          addStep({ rule:'pythagoras', derived:`side_${rVertex}${v2}`, value:val,
            description:`Pythagorean Theorem: leg₂² = hypotenuse² − leg₁²`,
            formula:`${rVertex}${v2} = √(${hyp}² − ${leg1}²) = √${round(radicand,4)} = ${val}`,
            highlight:[rVertex, v1, v2] });
          changed = true;
        }
      }
      if (hyp !== undefined && leg2 !== undefined && leg1 === undefined) {
        const radicand = hyp**2 - leg2**2;
        if (radicand >= 0) {
          const val = round(Math.sqrt(radicand), 4);
          setSide(rVertex, v1, val);
          addStep({ rule:'pythagoras', derived:`side_${rVertex}${v1}`, value:val,
            description:`Pythagorean Theorem: leg₁² = hypotenuse² − leg₂²`,
            formula:`${rVertex}${v1} = √(${hyp}² − ${leg2}²) = √${round(radicand,4)} = ${val}`,
            highlight:[rVertex, v1, v2] });
          changed = true;
        }
      }

      // ── Rules 3-6: SOH CAH TOA for each non-right vertex ─────────────────
      for (const v of [v1, v2]) {
        const other   = v === v1 ? v2 : v1;
        const ang_v   = getAng(v);
        // For angle at v: opp = side(R, other), adj = side(R, v), hyp = side(v, other)
        const opp_v   = getSide(rVertex, other);
        const adj_v   = getSide(rVertex, v);
        const hyp_v   = getSide(v, other);

        if (ang_v !== undefined) {
          const rad = toRad(ang_v);

          // SOH: sin(v) = opp/hyp → opp or hyp
          if (hyp_v !== undefined && opp_v === undefined) {
            const val = round(hyp_v * Math.sin(rad), 4);
            setSide(rVertex, other, val);
            addStep({ rule:'soh', derived:`side_${rVertex}${other}`, value:val,
              description:`SOH: sin(∠${v}) = opposite / hypotenuse  →  opposite = hypotenuse × sin(∠${v})`,
              formula:`${rVertex}${other} = ${hyp_v} × sin(${ang_v}°) = ${hyp_v} × ${round(Math.sin(rad),4)} = ${val}`,
              highlight:[v, rVertex, other] });
            changed = true;
          }
          if (opp_v !== undefined && hyp_v === undefined) {
            const val = round(opp_v / Math.sin(rad), 4);
            setSide(v, other, val);
            addStep({ rule:'soh_hyp', derived:`side_${v}${other}`, value:val,
              description:`SOH: sin(∠${v}) = opposite / hypotenuse  →  hypotenuse = opposite / sin(∠${v})`,
              formula:`${v}${other} = ${opp_v} / sin(${ang_v}°) = ${opp_v} / ${round(Math.sin(rad),4)} = ${val}`,
              highlight:[v, rVertex, other] });
            changed = true;
          }

          // CAH: cos(v) = adj/hyp → adj or hyp
          if (hyp_v !== undefined && adj_v === undefined) {
            const val = round(hyp_v * Math.cos(rad), 4);
            setSide(rVertex, v, val);
            addStep({ rule:'cah', derived:`side_${rVertex}${v}`, value:val,
              description:`CAH: cos(∠${v}) = adjacent / hypotenuse  →  adjacent = hypotenuse × cos(∠${v})`,
              formula:`${rVertex}${v} = ${hyp_v} × cos(${ang_v}°) = ${hyp_v} × ${round(Math.cos(rad),4)} = ${val}`,
              highlight:[v, rVertex, other] });
            changed = true;
          }
          if (adj_v !== undefined && hyp_v === undefined) {
            const val = round(adj_v / Math.cos(rad), 4);
            setSide(v, other, val);
            addStep({ rule:'cah_hyp', derived:`side_${v}${other}`, value:val,
              description:`CAH: cos(∠${v}) = adjacent / hypotenuse  →  hypotenuse = adjacent / cos(∠${v})`,
              formula:`${v}${other} = ${adj_v} / cos(${ang_v}°) = ${adj_v} / ${round(Math.cos(rad),4)} = ${val}`,
              highlight:[v, rVertex, other] });
            changed = true;
          }

          // TOA: tan(v) = opp/adj → opp or adj
          if (adj_v !== undefined && opp_v === undefined) {
            const val = round(adj_v * Math.tan(rad), 4);
            setSide(rVertex, other, val);
            addStep({ rule:'toa', derived:`side_${rVertex}${other}`, value:val,
              description:`TOA: tan(∠${v}) = opposite / adjacent  →  opposite = adjacent × tan(∠${v})`,
              formula:`${rVertex}${other} = ${adj_v} × tan(${ang_v}°) = ${adj_v} × ${round(Math.tan(rad),4)} = ${val}`,
              highlight:[v, rVertex, other] });
            changed = true;
          }
          if (opp_v !== undefined && adj_v === undefined) {
            const val = round(opp_v / Math.tan(rad), 4);
            setSide(rVertex, v, val);
            addStep({ rule:'toa_adj', derived:`side_${rVertex}${v}`, value:val,
              description:`TOA: tan(∠${v}) = opposite / adjacent  →  adjacent = opposite / tan(∠${v})`,
              formula:`${rVertex}${v} = ${opp_v} / tan(${ang_v}°) = ${opp_v} / ${round(Math.tan(rad),4)} = ${val}`,
              highlight:[v, rVertex, other] });
            changed = true;
          }
        }

        // ── Inverse trig to find the angle ───────────────────────────────
        if (ang_v === undefined) {
          const cur_opp = getSide(rVertex, other);
          const cur_adj = getSide(rVertex, v);
          const cur_hyp = getSide(v, other);

          if (cur_opp !== undefined && cur_hyp !== undefined) {
            const sinVal = cur_opp / cur_hyp;
            if (sinVal >= -1 && sinVal <= 1) {
              const val = round(toDeg(Math.asin(sinVal)), 4);
              setAng(v, val);
              addStep({ rule:'inv_sin', derived:`angle_${v}`, value:val,
                description:`Inverse SOH: ∠${v} = sin⁻¹(opposite / hypotenuse)`,
                formula:`∠${v} = sin⁻¹(${cur_opp} / ${cur_hyp}) = sin⁻¹(${round(sinVal,4)}) = ${val}°`,
                highlight:[v, rVertex, other] });
              changed = true;
            }
          } else if (cur_adj !== undefined && cur_hyp !== undefined) {
            const cosVal = cur_adj / cur_hyp;
            if (cosVal >= -1 && cosVal <= 1) {
              const val = round(toDeg(Math.acos(cosVal)), 4);
              setAng(v, val);
              addStep({ rule:'inv_cos', derived:`angle_${v}`, value:val,
                description:`Inverse CAH: ∠${v} = cos⁻¹(adjacent / hypotenuse)`,
                formula:`∠${v} = cos⁻¹(${cur_adj} / ${cur_hyp}) = cos⁻¹(${round(cosVal,4)}) = ${val}°`,
                highlight:[v, rVertex, other] });
              changed = true;
            }
          } else if (cur_opp !== undefined && cur_adj !== undefined) {
            const tanVal = cur_opp / cur_adj;
            const val = round(toDeg(Math.atan(tanVal)), 4);
            setAng(v, val);
            addStep({ rule:'inv_tan', derived:`angle_${v}`, value:val,
              description:`Inverse TOA: ∠${v} = tan⁻¹(opposite / adjacent)`,
              formula:`∠${v} = tan⁻¹(${cur_opp} / ${cur_adj}) = tan⁻¹(${round(tanVal,4)}) = ${val}°`,
              highlight:[v, rVertex, other] });
            changed = true;
          }
        }
      }
    } // end right-triangle block

    // ── Rule 7: Law of Sines  a/sin A = b/sin B = c/sin C ─────────────────
    // Side opposite vertex X = the side that does NOT touch X
    // oppSide(A) = BC,  oppSide(B) = AC,  oppSide(C) = AB
    const oppOf = { [la]: getSide(lb,lc), [lb]: getSide(la,lc), [lc]: getSide(la,lb) };

    for (const v1 of [la, lb, lc]) {
      const a1 = getAng(v1), s1 = oppOf[v1];
      if (a1 === undefined || s1 === undefined) continue;
      const ratio = s1 / Math.sin(toRad(a1)); // = R (circumradius × 2)

      for (const v2 of [la, lb, lc]) {
        if (v2 === v1) continue;
        const a2 = getAng(v2), s2 = oppOf[v2];

        if (a2 !== undefined && s2 === undefined) {
          const val = round(ratio * Math.sin(toRad(a2)), 4);
          // Identify which side is opposite v2 and set it
          if (v2 === la)      setSide(lb, lc, val);
          else if (v2 === lb) setSide(la, lc, val);
          else                setSide(la, lb, val);
          // Refresh oppOf
          oppOf[v2] = val;
          const other = [la,lb,lc].filter(x=>x!==v2);
          addStep({ rule:'lawSines_s', derived:`side_opp_${v2}`, value:val,
            description:`Law of Sines: ${other.join('')}/${v2} / sin(∠${v2}) = ${[la,lb,lc].filter(x=>x!==v1).join('/')} / sin(∠${v1})`,
            formula:`opp(${v2}) = ${round(ratio,4)} × sin(${a2}°) = ${val}`,
            highlight:[v1, v2] });
          changed = true;
        }
        if (s2 !== undefined && a2 === undefined) {
          const sinV2 = s2 / ratio;
          if (sinV2 >= -1 && sinV2 <= 1) {
            const val = round(toDeg(Math.asin(sinV2)), 4);
            setAng(v2, val);
            addStep({ rule:'lawSines_a', derived:`angle_${v2}`, value:val,
              description:`Law of Sines: sin(∠${v2}) = opp(${v2}) × sin(∠${v1}) / opp(${v1})`,
              formula:`sin(∠${v2}) = ${s2} × sin(${a1}°) / ${s1} = ${round(sinV2,4)}  →  ∠${v2} = ${val}°`,
              highlight:[v1, v2] });
            changed = true;
          }
        }
      }
    }

    // ── Rule 8: Law of Cosines  c² = a²+b²−2ab·cos C ─────────────────────
    // For each vertex C, the "opposite side" = side connecting the other two
    const losCases = [
      { c:la, a:lb, b:lc }, // angle A, side BC
      { c:lb, a:la, b:lc }, // angle B, side AC
      { c:lc, a:la, b:lb }, // angle C, side AB
    ];

    for (const { c, a, b } of losCases) {
      const ang_c = getAng(c);
      const opp_c = getSide(a, b);   // side opposite c = a–b
      const s_ac  = getSide(a, c);   // one adjacent side
      const s_bc  = getSide(b, c);   // other adjacent side

      // SAS → find opposite side
      if (ang_c !== undefined && s_ac !== undefined && s_bc !== undefined && opp_c === undefined) {
        const val = round(Math.sqrt(s_ac**2 + s_bc**2 - 2*s_ac*s_bc*Math.cos(toRad(ang_c))), 4);
        setSide(a, b, val);
        addStep({ rule:'lawCos_s', derived:`side_${a}${b}`, value:val,
          description:`Law of Cosines: ${a}${b}² = ${a}${c}² + ${b}${c}² − 2·${a}${c}·${b}${c}·cos(∠${c})`,
          formula:`${a}${b} = √(${s_ac}²+${s_bc}²−2×${s_ac}×${s_bc}×cos(${ang_c}°)) = ${val}`,
          highlight:[c, a, b] });
        changed = true;
      }

      // SSS → find angle
      if (opp_c !== undefined && s_ac !== undefined && s_bc !== undefined && ang_c === undefined) {
        const cosC = (s_ac**2 + s_bc**2 - opp_c**2) / (2 * s_ac * s_bc);
        if (cosC >= -1 && cosC <= 1) {
          const val = round(toDeg(Math.acos(cosC)), 4);
          setAng(c, val);
          addStep({ rule:'lawCos_a', derived:`angle_${c}`, value:val,
            description:`Law of Cosines: cos(∠${c}) = (${a}${c}²+${b}${c}²−${a}${b}²) / (2·${a}${c}·${b}${c})`,
            formula:`cos(∠${c}) = (${s_ac}²+${s_bc}²−${opp_c}²)/(2×${s_ac}×${s_bc}) = ${round(cosC,4)}  →  ∠${c} = ${val}°`,
            highlight:[c, a, b] });
          changed = true;
        }
      }
    }

  } // end while

  return { solved: known, steps };
}

// ─── Rectangle Solver ────────────────────────────────────────────────────────

function solveRectangle(shape, knownValues) {
  const pts = shape.vertexIds.map(id => getPoint(id)).filter(Boolean);
  if (pts.length !== 4) return { solved: { ...knownValues }, steps: [] };

  const [A, B, C, D] = pts;
  const known = { ...knownValues };
  const steps = [];

  const g  = (l1,l2) => known[`side_${l1}${l2}`] ?? known[`side_${l2}${l1}`];
  const s  = (l1,l2,val) => {
    if (g(l1,l2) !== undefined) return;
    known[`side_${l1}${l2}`] = val;
    known[`side_${l2}${l1}`] = val;
  };

  // All angles = 90°
  for (const pt of pts) {
    const k = `angle_${pt.label}`;
    if (known[k] === undefined) {
      known[k] = 90;
      steps.push({ rule:'rectAngle', derived:k, value:90,
        description:`All interior angles of a rectangle are 90°`,
        formula:`∠${pt.label} = 90°`, highlight:[pt.label] });
    }
  }

  const la=A.label, lb=B.label, lc=C.label, ld=D.label;

  // Opposite sides equal: AB = CD,  BC = DA
  const sAB = g(la,lb), sCD = g(lc,ld);
  const sBC = g(lb,lc), sDA = g(ld,la);

  if (sAB !== undefined && sCD === undefined) {
    s(lc,ld,sAB);
    steps.push({ rule:'rectOpp', derived:`side_${lc}${ld}`, value:sAB,
      description:`Opposite sides of a rectangle are equal: ${lc}${ld} = ${la}${lb}`,
      formula:`${lc}${ld} = ${sAB}`, highlight:[la,lb,lc,ld] });
  } else if (sCD !== undefined && sAB === undefined) {
    s(la,lb,sCD);
    steps.push({ rule:'rectOpp', derived:`side_${la}${lb}`, value:sCD,
      description:`Opposite sides of a rectangle are equal: ${la}${lb} = ${lc}${ld}`,
      formula:`${la}${lb} = ${sCD}`, highlight:[la,lb,lc,ld] });
  }
  if (sBC !== undefined && sDA === undefined) {
    s(ld,la,sBC);
    steps.push({ rule:'rectOpp', derived:`side_${ld}${la}`, value:sBC,
      description:`Opposite sides of a rectangle are equal: ${ld}${la} = ${lb}${lc}`,
      formula:`${ld}${la} = ${sBC}`, highlight:[la,lb,lc,ld] });
  } else if (sDA !== undefined && sBC === undefined) {
    s(lb,lc,sDA);
    steps.push({ rule:'rectOpp', derived:`side_${lb}${lc}`, value:sDA,
      description:`Opposite sides of a rectangle are equal: ${lb}${lc} = ${ld}${la}`,
      formula:`${lb}${lc} = ${sDA}`, highlight:[la,lb,lc,ld] });
  }

  // Diagonal via Pythagorean Theorem
  const w = g(la,lb) ?? g(lc,ld);
  const h = g(lb,lc) ?? g(ld,la);
  if (w !== undefined && h !== undefined && known[`diag_${la}${lc}`] === undefined) {
    const val = round(Math.sqrt(w**2 + h**2), 4);
    known[`diag_${la}${lc}`] = val;
    steps.push({ rule:'rectDiag', derived:`diag_${la}${lc}`, value:val,
      description:`Rectangle diagonal via Pythagorean Theorem: diag² = width² + height²`,
      formula:`${la}${lc} = √(${w}²+${h}²) = √${round(w**2+h**2,4)} = ${val}`,
      highlight:[la,lb,lc] });
  }

  return { solved: known, steps };
}

// ─── Square Solver ───────────────────────────────────────────────────────────

function solveSquare(shape, knownValues) {
  const pts = shape.vertexIds.map(id => getPoint(id)).filter(Boolean);
  if (pts.length !== 4) return { solved: { ...knownValues }, steps: [] };

  const [A, B, C, D] = pts;
  const known = { ...knownValues };
  const steps = [];
  const la=A.label, lb=B.label, lc=C.label, ld=D.label;

  const g  = (l1,l2) => known[`side_${l1}${l2}`] ?? known[`side_${l2}${l1}`];
  const s  = (l1,l2,val) => { if (g(l1,l2)!==undefined) return; known[`side_${l1}${l2}`]=val; known[`side_${l2}${l1}`]=val; };

  // All angles = 90°
  for (const pt of pts) {
    const k = `angle_${pt.label}`;
    if (known[k] === undefined) {
      known[k] = 90;
      steps.push({ rule:'sqAngle', derived:k, value:90,
        description:`All interior angles of a square are 90°`,
        formula:`∠${pt.label} = 90°`, highlight:[pt.label] });
    }
  }

  // All sides equal
  const sideKeys = [[la,lb],[lb,lc],[lc,ld],[ld,la]];
  const knownSideEntry = sideKeys.find(([l1,l2]) => g(l1,l2) !== undefined);
  if (knownSideEntry) {
    const sideLen = g(knownSideEntry[0], knownSideEntry[1]);
    for (const [l1,l2] of sideKeys) {
      if (g(l1,l2) === undefined) {
        s(l1,l2,sideLen);
        steps.push({ rule:'sqSide', derived:`side_${l1}${l2}`, value:sideLen,
          description:`All sides of a square are equal`,
          formula:`${l1}${l2} = ${sideLen}`, highlight:[la,lb,lc,ld] });
      }
    }
    // Diagonal = side × √2
    if (known[`diag_${la}${lc}`] === undefined) {
      const val = round(sideLen * Math.SQRT2, 4);
      known[`diag_${la}${lc}`] = val;
      steps.push({ rule:'sqDiag', derived:`diag_${la}${lc}`, value:val,
        description:`Square diagonal = side × √2`,
        formula:`${la}${lc} = ${sideLen} × √2 = ${val}`,
        highlight:[la,lc] });
    }
  }

  return { solved: known, steps };
}
