/**
 * shapeDetector.js — Shape Classification Engine
 * ─────────────────────────────────────────────────
 * Given an ordered list of vertex positions, classifies the shape type
 * and sub-type using geometric rules (distance formula + dot-product angles).
 *
 * Tolerances:
 *   ANGLE_TOL  = ±3°    – for detecting right angles, equal angles
 *   LENGTH_TOL = ±5 %   – for detecting equal side lengths
 *
 * Returned object schema:
 *   {
 *     type:    'triangle' | 'square' | 'rectangle' | 'parallelogram' | 'quadrilateral' | 'polygon' | 'invalid',
 *     subtype: string description,
 *     sides:   number[],   ← lengths in canvas pixels, same order as vertex pairs
 *     angles:  number[],   ← interior angles in degrees, one per vertex
 *   }
 */

import { distance, polygonAngles, approxEqual, approxAngle } from './geometry.js';

const ANGLE_TOL  = 3;    // degrees
const LENGTH_TOL = 0.05; // fraction

// ─── Public API ──────────────────────────────────────────────────────────────

/**
 * Detect the shape formed by `pts` (ordered array of {x,y} objects).
 * Requires at least 3 points.
 */
export function detectShape(pts) {
  if (pts.length < 3) {
    return { type: 'invalid', subtype: 'need at least 3 vertices', sides: [], angles: [] };
  }
  if (pts.length === 3) return detectTriangle(pts);
  if (pts.length === 4) return detectQuadrilateral(pts);
  return detectPolygon(pts);
}

// ─── Triangle ────────────────────────────────────────────────────────────────

/**
 * Classify a 3-vertex shape.
 *
 * Priority order (most specific → least specific):
 *   right isosceles > right scalene > equilateral > isosceles > scalene
 */
function detectTriangle(pts) {
  const sides = [
    distance(pts[0], pts[1]),
    distance(pts[1], pts[2]),
    distance(pts[2], pts[0]),
  ];
  const angles = polygonAngles(pts);

  const hasRight    = angles.some(a => approxAngle(a, 90, ANGLE_TOL));
  const equalAll    = approxEqual(sides[0], sides[1], LENGTH_TOL) &&
                      approxEqual(sides[1], sides[2], LENGTH_TOL);
  const equalAny    = approxEqual(sides[0], sides[1], LENGTH_TOL) ||
                      approxEqual(sides[1], sides[2], LENGTH_TOL) ||
                      approxEqual(sides[0], sides[2], LENGTH_TOL);

  let subtype = 'scalene';
  if (equalAll)             subtype = 'equilateral';
  else if (equalAny)        subtype = 'isosceles';
  if (hasRight && equalAny) subtype = 'right isosceles';
  else if (hasRight)        subtype = 'right';

  return { type: 'triangle', subtype, sides, angles };
}

// ─── Quadrilateral ───────────────────────────────────────────────────────────

/**
 * Classify a 4-vertex shape.
 * Vertices must be in drawing order (either CW or CCW).
 *
 * Decision tree:
 *   allRight + allEqual   → square
 *   allRight + oppEqual   → rectangle
 *   oppEqual + oppParallel → parallelogram
 *   otherwise             → quadrilateral
 */
function detectQuadrilateral(pts) {
  const sides = [
    distance(pts[0], pts[1]),
    distance(pts[1], pts[2]),
    distance(pts[2], pts[3]),
    distance(pts[3], pts[0]),
  ];
  const angles = polygonAngles(pts);

  const allRight = angles.every(a => approxAngle(a, 90, ANGLE_TOL));
  const allEqual = sides.every(s => approxEqual(s, sides[0], LENGTH_TOL));
  const oppEqual = approxEqual(sides[0], sides[2], LENGTH_TOL) &&
                   approxEqual(sides[1], sides[3], LENGTH_TOL);

  if (allRight && allEqual) return { type: 'square',         subtype: 'square',         sides, angles };
  if (allRight && oppEqual) return { type: 'rectangle',      subtype: 'rectangle',      sides, angles };
  if (oppEqual)             return { type: 'parallelogram',  subtype: 'parallelogram',  sides, angles };
                            return { type: 'quadrilateral',  subtype: 'quadrilateral',  sides, angles };
}

// ─── Generic Polygon ─────────────────────────────────────────────────────────

function detectPolygon(pts) {
  const n     = pts.length;
  const sides  = pts.map((p, i) => distance(p, pts[(i + 1) % n]));
  const angles = polygonAngles(pts);
  return { type: 'polygon', subtype: `${n}-gon`, sides, angles };
}
