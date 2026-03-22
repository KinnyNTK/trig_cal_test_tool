/**
 * geometry.js — Core Geometric & Mathematical Utilities
 * ───────────────────────────────────────────────────────
 * Pure functions only.  No side-effects, no state mutation.
 * Every function is deterministic: same input → same output.
 *
 * Coordinate system: standard canvas (x right, y down).
 * Angles are always in DEGREES unless the function name says "Rad".
 */

// ─── Basic Measurements ──────────────────────────────────────────────────────

/**
 * Euclidean distance between two points.
 * @param {{x:number,y:number}} p1
 * @param {{x:number,y:number}} p2
 * @returns {number}
 */
export function distance(p1, p2) {
  return Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2);
}

/**
 * Midpoint of two points.
 * @returns {{x:number,y:number}}
 */
export function midpoint(p1, p2) {
  return { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
}

// ─── Angle Calculations ──────────────────────────────────────────────────────

/**
 * Interior angle at vertex B in the path A–B–C, in degrees.
 *
 * Uses the dot-product formula:
 *   cos θ = (BA⃗ · BC⃗) / (|BA⃗| × |BC⃗|)
 *
 * @param {{x:number,y:number}} A  – first arm endpoint
 * @param {{x:number,y:number}} B  – vertex (angle measured here)
 * @param {{x:number,y:number}} C  – second arm endpoint
 * @returns {number} angle in degrees [0, 180]
 */
export function angleBetween(A, B, C) {
  const v1 = { x: A.x - B.x, y: A.y - B.y };
  const v2 = { x: C.x - B.x, y: C.y - B.y };
  const dot  = v1.x * v2.x + v1.y * v2.y;
  const mag1 = Math.sqrt(v1.x ** 2 + v1.y ** 2);
  const mag2 = Math.sqrt(v2.x ** 2 + v2.y ** 2);
  if (mag1 < 1e-10 || mag2 < 1e-10) return 0;
  // Clamp to [-1,1] to guard against floating-point drift into acos's domain error
  const cosTheta = Math.max(-1, Math.min(1, dot / (mag1 * mag2)));
  return Math.acos(cosTheta) * (180 / Math.PI);
}

/**
 * All interior angles of a polygon whose vertices are given in order.
 * Works for both clockwise and counter-clockwise orderings.
 *
 * @param {Array<{x:number,y:number}>} pts – ordered vertices
 * @returns {number[]} angles in degrees, one per vertex
 */
export function polygonAngles(pts) {
  const n = pts.length;
  return pts.map((_, i) => angleBetween(
    pts[(i - 1 + n) % n],
    pts[i],
    pts[(i + 1) % n],
  ));
}

// ─── Approximate Equality ────────────────────────────────────────────────────

/**
 * Check whether |a − b| / max(|a|, |b|, 1) ≤ pct.
 * Uses a minimum reference of 1 to avoid division-by-zero near zero.
 *
 * @param {number} a
 * @param {number} b
 * @param {number} pct  – fractional tolerance, e.g. 0.05 = 5 %
 */
export function approxEqual(a, b, pct = 0.05) {
  const ref = Math.max(Math.abs(a), Math.abs(b), 1);
  return Math.abs(a - b) / ref <= pct;
}

/**
 * Check whether the angle `a` is within `toleranceDeg` of `target`.
 */
export function approxAngle(a, target, toleranceDeg = 3) {
  return Math.abs(a - target) <= toleranceDeg;
}

// ─── Vectors & Directions ────────────────────────────────────────────────────

/**
 * Unit direction vector from p1 to p2.
 * Returns {x:1, y:0} if p1 === p2 (degenerate case).
 */
export function direction(p1, p2) {
  const d = distance(p1, p2);
  if (d < 1e-10) return { x: 1, y: 0 };
  return { x: (p2.x - p1.x) / d, y: (p2.y - p1.y) / d };
}

/**
 * Rotate a direction vector 90° counter-clockwise.
 * i.e.  (dx, dy)  →  (−dy, dx)
 */
export function perpendicularDir(dir) {
  return { x: -dir.y, y: dir.x };
}

// ─── Line / Segment Utilities ────────────────────────────────────────────────

/**
 * Project point P onto the *infinite* line through A and B.
 * Returns the closest point on that line to P.
 */
export function projectPointOnLine(P, A, B) {
  const AB = { x: B.x - A.x, y: B.y - A.y };
  const AP = { x: P.x - A.x, y: P.y - A.y };
  const denom = AB.x ** 2 + AB.y ** 2;
  if (denom < 1e-20) return { ...A };
  const t = (AP.x * AB.x + AP.y * AB.y) / denom;
  return { x: A.x + t * AB.x, y: A.y + t * AB.y };
}

/**
 * Intersection of two *infinite* lines (A1–A2) and (B1–B2).
 * Returns null when lines are parallel (cross-product ≈ 0).
 */
export function lineIntersection(A1, A2, B1, B2) {
  const d1 = { x: A2.x - A1.x, y: A2.y - A1.y };
  const d2 = { x: B2.x - B1.x, y: B2.y - B1.y };
  const cross = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(cross) < 1e-10) return null;
  const t = ((B1.x - A1.x) * d2.y - (B1.y - A1.y) * d2.x) / cross;
  return { x: A1.x + t * d1.x, y: A1.y + t * d1.y };
}

/**
 * Check whether point P lies within `tolerance` pixels of segment A–B.
 * Returns false if the closest point on the segment is at an endpoint and
 * P is still farther than tolerance from both A and B.
 */
export function pointNearSegment(P, A, B, tolerance = 8) {
  const AB2 = (B.x - A.x) ** 2 + (B.y - A.y) ** 2;
  if (AB2 < 1e-10) return distance(P, A) <= tolerance;
  const t = Math.max(0, Math.min(1,
    ((P.x - A.x) * (B.x - A.x) + (P.y - A.y) * (B.y - A.y)) / AB2,
  ));
  const closest = { x: A.x + t * (B.x - A.x), y: A.y + t * (B.y - A.y) };
  return distance(P, closest) <= tolerance;
}

// ─── Numeric Helpers ─────────────────────────────────────────────────────────

/**
 * Round x to `decimals` decimal places.
 * Default: 4 significant decimals (precision typical for trig calculations).
 */
export function round(x, decimals = 4) {
  const f = 10 ** decimals;
  return Math.round(x * f) / f;
}

/** Degrees → radians. */
export function toRad(deg) { return deg * Math.PI / 180; }

/** Radians → degrees. */
export function toDeg(rad) { return rad * 180 / Math.PI; }
