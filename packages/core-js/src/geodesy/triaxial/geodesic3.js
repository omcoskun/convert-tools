/**
 * Geodesics on a triaxial ellipsoid by integration of the geodesic and
 * Jacobi equations in Cartesian coordinates (docs/TRIAXIAL_VALIDATION.md):
 *
 *   R' = V,  V' = -kappa n,  n = (X/a², Y/b², Z/c²),
 *   kappa = (Vx²/a² + Vy²/b² + Vz²/c²) / |n|²,
 *   m'' = -K m,  K = 1 / (a² b² c² |n|⁴)   (Gaussian curvature)
 *
 * with s the arc length. Two Jacobi solutions are carried: m (m(0) = 0,
 * m'(0) = 1) gives m12 = m(s) and M21 = m'(s); M (M(0) = 1, M'(0) = 0) gives
 * M12 = M(s). The integrator is Gragg-Bulirsch-Stoer: the modified midpoint
 * rule extrapolated in h² until two successive diagonal entries agree.
 * Lengths are scaled internally so that b = 1.
 * @module
 */
import {
  angle,
  cartToEllip,
  directionToHeading,
  ellipToCart,
  headingToDirection,
  projectToSurface,
} from "./ellipsoid3.js";
import { ConvertToolsError } from "../../errors.js";

const DIM = 10;
const SEQUENCE = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20];
// Accept an extrapolated step when the last two diagonal entries agree to
// this, relative to the entry's size when it is above 1 (positions are unit
// b; the Jacobi values m and M grow along long lines, and an absolute 2e-15
// is below their float resolution past |m| ≈ 9, which split every step down
// to MAX_SPLIT). The accepted entry is several orders more accurate.
const STEP_TOLERANCE = 2e-15;
const MAX_SPLIT = 12;
// Limits of the solvers, reported as INPUT_LIMIT_EXCEEDED by index.js: the
// inverse's work grows about as (a/c)² (1.5 s at 10 for the slowest pair
// found), the direct's with its number of macro steps (0.8 s for the longest
// line).
export const MAX_AXIS_RATIO = 10;
export const MAX_DIRECT_STEPS = 20000;
// Rays in the azimuth fan of the inverse problem.
const RAYS = 180;
// Fine intervals per coarse ray spacing in the refinement fan; 0 disables
// the refinement.
const REFINE_RAYS = 16;
const NEWTON_ITERATIONS = 40;
// Point 2 is near a focus when every ray of the coarse fan passes this close to
// it (unit b): ten times the seed tracer's largest error (2.1e-4 at a/c = 10),
// below which the fan says nothing about the lines through point 2.
const FOCUS = 2e-3;
// Near a focus, more Newton starts than this are the tracer's noise and give
// way to focalLines; a pair whose starts mean something has at most about 16.
const MANY_STARTS = 24;
// Newton stops at this miss (unit a) and accepts a line up to CLOSURE (unit b).
const NEWTON_MISS = 1e-14;
const CLOSURE = 1e-12;
// Newton switches from the cheap to the accurate integrator below this miss
// (unit b); the cheap integrator's error is about 1e-5.
const CHEAP_MISS = 1e-4;
// Converged lines whose initial headings agree within this (degrees) are one
// geodesic; two Newton runs that end on the same line can differ by ~1e-8, and
// by more on a short or near-conjugate one (see differentLines).
const AMBIGUOUS_HEADING = 1e-6;
// Lines whose lengths agree within this (unit b) are equally short.
const EQUAL_LENGTH = 1e-13;
// The pair search of the inverse stops being useful once this many distinct
// lines are equally short: isolated geodesics come in twos and fours.
const MANY_EQUAL = 16;
// A reduced length below minus this (unit b) is not round-off: the line has
// passed its conjugate point. Down to the second value the shorter lines beside
// it cannot be told from it, and are shorter by less than round-off.
const CONJUGATE = 1e-10;
const UNRESOLVED = 1e-8;
// Below this reduced length (unit b) other lines through point 2 can leave close
// by; addNearbyLines looks for them between these offsets in degrees, around at
// most so many lines. The nearest offset has to tell apart the outer lines of a
// middle one at UNRESOLVED on the most curved shapes (0.0005 degrees at a/c = 10).
const NEARLY_CONJUGATE = 1e-3;
const NEAREST_LINE = 1e-4;
const FARTHEST_LINE = 33;
const MOST_CENTRES = 4;

/** The ellipsoid scaled to b = 1, with the shape constants of `model`. */
function unitModel(model) {
  const a = model.a / model.b;
  const c = model.c / model.b;
  return {
    a,
    b: 1,
    c,
    k: model.k,
    kp: model.kp,
    k2: model.k2,
    kp2: model.kp2,
    ia2: 1 / (a * a),
    ic2: 1 / (c * c),
    // Macro step: 0.4 of the smallest principal radius of curvature, c²/a.
    step: (0.4 * c * c) / a,
    umbilical: !(model.k === 0 || model.kp === 0),
  };
}

function derivative(u, y, dy) {
  const nx = y[0] * u.ia2;
  const ny = y[1];
  const nz = y[2] * u.ic2;
  const n2 = nx * nx + ny * ny + nz * nz;
  const kappa = (y[3] * y[3] * u.ia2 + y[4] * y[4] + y[5] * y[5] * u.ic2) / n2;
  const curvature = (u.ia2 * u.ic2) / (n2 * n2);
  dy[0] = y[3];
  dy[1] = y[4];
  dy[2] = y[5];
  dy[3] = -kappa * nx;
  dy[4] = -kappa * ny;
  dy[5] = -kappa * nz;
  dy[6] = y[7];
  dy[7] = -curvature * y[6];
  dy[8] = y[9];
  dy[9] = -curvature * y[8];
}

// Both running sums of the modified midpoint rule (z0 + h f and z0 + 2 h f)
// carry a Neumaier compensation term (a - sum + b, or b - sum + a when the
// increment is larger), so the round-off of every state update is kept and
// added back before the final average. Without it the round-off of the
// velocity accumulates along the line and moves the end point by about
// 1e-13 b.
function midpoint(u, y0, H, n) {
  const h = H / n;
  const z0 = y0.slice();
  const z1 = new Array(DIM);
  const e0 = new Array(DIM).fill(0);
  const e1 = new Array(DIM);
  const f = new Array(DIM);
  derivative(u, z0, f);
  for (let i = 0; i < DIM; i += 1) {
    const increment = h * f[i];
    const value = z0[i] + increment;
    z1[i] = value;
    e1[i] = Math.abs(z0[i]) >= Math.abs(increment) ? z0[i] - value + increment : increment - value + z0[i];
  }
  for (let step = 1; step < n; step += 1) {
    derivative(u, z1, f);
    for (let i = 0; i < DIM; i += 1) {
      const increment = 2 * h * f[i];
      const value = z0[i] + increment;
      const lost = Math.abs(z0[i]) >= Math.abs(increment) ? z0[i] - value + increment : increment - value + z0[i];
      const low = e0[i] + lost;
      z0[i] = z1[i];
      e0[i] = e1[i];
      z1[i] = value;
      e1[i] = low;
    }
  }
  derivative(u, z1, f);
  const out = new Array(DIM);
  for (let i = 0; i < DIM; i += 1) out[i] = 0.5 * (z1[i] + e1[i] + (z0[i] + e0[i]) + h * f[i]);
  return out;
}

/** One extrapolated step of length H; null if the table does not converge. */
function extrapolatedStep(u, y, H) {
  const table = [];
  for (let k = 0; k < SEQUENCE.length; k += 1) {
    const row = [midpoint(u, y, H, SEQUENCE[k])];
    for (let j = 1; j <= k; j += 1) {
      const ratio = (SEQUENCE[k] / SEQUENCE[k - j]) ** 2 - 1;
      const current = row[j - 1];
      const previous = table[k - 1][j - 1];
      const next = new Array(DIM);
      for (let i = 0; i < DIM; i += 1) next[i] = current[i] + (current[i] - previous[i]) / ratio;
      row.push(next);
    }
    table.push(row);
    if (k > 0) {
      const last = table[k - 1][k - 1];
      let error = 0;
      for (let i = 0; i < DIM; i += 1) error = Math.max(error, Math.abs(row[k][i] - last[i]) / Math.max(1, Math.abs(last[i])));
      if (error <= STEP_TOLERANCE) return row[k];
    }
  }
  return null;
}

/** For a result beyond the range of a double: m12 and the scales grow exponentially along an unstable line. */
function overflow() {
  return new ConvertToolsError("INPUT_LIMIT_EXCEEDED", "A length or scale of this geodesic exceeds the range of a double.");
}

/** A step of length H, split in halves until the extrapolation converges. */
function step(u, y, H, depth = 0) {
  const result = extrapolatedStep(u, y, H);
  if (result !== null) return result;
  if (depth >= MAX_SPLIT) {
    const last = midpoint(u, y, H, SEQUENCE[SEQUENCE.length - 1]);
    // An overflow never recovers, and every later step would split to the end.
    if (!last.every(Number.isFinite)) throw overflow();
    return last;
  }
  return step(u, step(u, y, H / 2, depth + 1), H / 2, depth + 1);
}

/**
 * Integrates the state over arc length s (unit b), carrying the round-off of
 * each macro step in a compensation term and projecting the state back onto
 * the ellipsoid and the tangent plane after every step.
 */
function integrate(u, y0, s) {
  const count = Math.max(1, Math.ceil(Math.abs(s) / u.step));
  const H = s / count;
  const y = y0.slice();
  const error = new Array(DIM).fill(0);
  const precise = new Array(DIM);
  for (let i = 0; i < count; i += 1) {
    for (let j = 0; j < DIM; j += 1) precise[j] = y[j] + error[j];
    const next = step(u, precise, H);
    // Keep the position on the ellipsoid and the velocity in its tangent plane.
    const [R, V] = projectToSurface(u, [next[0], next[1], next[2]], [next[3], next[4], next[5]]);
    for (let j = 0; j < 3; j += 1) next[j] = R[j];
    for (let j = 0; j < 3; j += 1) next[3 + j] = V[j];
    for (let j = 0; j < 6; j += 1) {
      y[j] = next[j];
      error[j] = 0;
    }
    for (let j = 6; j < DIM; j += 1) {
      const increment = next[j] - precise[j];
      const value = y[j] + increment;
      error[j] += Math.abs(y[j]) >= Math.abs(increment) ? y[j] - value + increment : increment - value + y[j];
      y[j] = value;
    }
  }
  const out = new Array(DIM);
  for (let j = 0; j < DIM; j += 1) out[j] = y[j] + error[j];
  return out;
}

/** The longest direct line, in the unit of the axes: MAX_DIRECT_STEPS macro steps. */
export function maxDirectDistance(model) {
  return MAX_DIRECT_STEPS * unitModel(model).step * model.b;
}

function initialState(u, bet, omg, alp) {
  const R = ellipToCart(u, bet, omg);
  const V = headingToDirection(u, bet, omg, alp);
  return [R[0], R[1], R[2], V[0], V[1], V[2], 0, 1, 1, 0];
}

/** Position, unit tangent and Jacobi values of a final state, on the surface. */
function finish(u, y) {
  const [R, V] = projectToSurface(u, [y[0], y[1], y[2]], [y[3], y[4], y[5]]);
  return { R, V, m: y[6], dm: y[7], M: y[8] };
}

/**
 * Direct problem. Angles are [sin, cos] pairs; s in the unit of the axes.
 * @returns {{ bet2: number[], omg2: number[], alp2: number[], m12: number,
 *   M12: number, M21: number }}
 */
export function solveTriaxialDirect(model, bet1, omg1, alp1, s) {
  const u = unitModel(model);
  const end = finish(u, integrate(u, initialState(u, bet1, omg1, alp1), s / model.b));
  const [bet2, omg2] = cartToEllip(u, end.R);
  const alp2 = directionToHeading(u, bet2, omg2, end.V);
  const m12 = end.m * model.b;
  if (!(Number.isFinite(m12) && Number.isFinite(end.M) && Number.isFinite(end.dm))) throw overflow();
  return { bet2, omg2, alp2, m12, M12: end.M, M21: end.dm };
}

function dot(x, y) {
  return x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
}

function cross(x, y) {
  return [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
}

function unitNormal(u, R) {
  const n = [R[0] * u.ia2, R[1], R[2] * u.ic2];
  const h = Math.sqrt(dot(n, n));
  return [n[0] / h, n[1] / h, n[2] / h];
}

/** (P2 - X) . V, which falls through 0 where the line passes closest to P2. */
function along(y, P2) {
  return (P2[0] - y[0]) * y[3] + (P2[1] - y[1]) * y[4] + (P2[2] - y[2]) * y[5];
}

function alongDerivative(u, y, P2) {
  const dy = new Array(DIM);
  derivative(u, y, dy);
  return -dot([y[3], y[4], y[5]], [y[3], y[4], y[5]]) + (P2[0] - y[0]) * dy[3] + (P2[1] - y[1]) * dy[4] + (P2[2] - y[2]) * dy[5];
}

function distance3(x, y) {
  return Math.sqrt((x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2);
}

/** One classical fourth-order Runge-Kutta step of length h. */
function rk4(u, y, h) {
  const k1 = new Array(DIM);
  const k2 = new Array(DIM);
  const k3 = new Array(DIM);
  const k4 = new Array(DIM);
  const z = new Array(DIM);
  derivative(u, y, k1);
  for (let i = 0; i < DIM; i += 1) z[i] = y[i] + (h / 2) * k1[i];
  derivative(u, z, k2);
  for (let i = 0; i < DIM; i += 1) z[i] = y[i] + (h / 2) * k2[i];
  derivative(u, z, k3);
  for (let i = 0; i < DIM; i += 1) z[i] = y[i] + h * k3[i];
  derivative(u, z, k4);
  const out = new Array(DIM);
  for (let i = 0; i < DIM; i += 1) out[i] = y[i] + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
  return out;
}

/**
 * Closest approaches to P2 of the line from y0, up to arc length sMax. The
 * fan only seeds Newton (which uses the accurate integrator), so the line is
 * traced with fixed RK4 steps of u.step / 2 and each closest approach is
 * located to about 1e-9. An event carries its arc length s, the distance
 * `miss` from P2, and `side`, the offset of P2 across the line (along
 * n x V): its sign tells on which side of the line P2 lies.
 */
function traceRaySeed(u, y0, P2, sMax) {
  const events = [];
  const h = u.step / 2;
  const count = Math.ceil(sMax / h);
  let y = y0;
  let f = along(y, P2);
  for (let i = 0; i < count; i += 1) {
    const next = rk4(u, y, h);
    const fNext = along(next, P2);
    if (f > 0 && fNext <= 0) {
      let d = (h * f) / (f - fNext);
      let at = rk4(u, y, d);
      for (let iteration = 0; iteration < 2; iteration += 1) {
        const correction = -along(at, P2) / alongDerivative(u, at, P2);
        d = Math.min(h, Math.max(0, d + correction));
        at = rk4(u, y, d);
        if (Math.abs(correction) <= 1e-9) break;
      }
      const R = [at[0], at[1], at[2]];
      const W = cross(unitNormal(u, R), [at[3], at[4], at[5]]);
      const side = (P2[0] - R[0]) * W[0] + (P2[1] - R[1]) * W[1] + (P2[2] - R[2]) * W[2];
      events.push({ s: i * h + d, miss: distance3(R, P2), side });
    }
    y = next;
    f = fNext;
  }
  return events;
}

/** The event of `events` whose arc length is nearest to s, or null. */
function nearestEvent(events, s) {
  let best = null;
  for (const event of events) if (best === null || Math.abs(event.s - s) < Math.abs(best.s - s)) best = event;
  return best;
}

/**
 * Newton seeds from a row of rays at a constant azimuth spacing, each ray
 * `{ alpha, events }`. `minima`: events whose miss is a local minimum
 * against the nearest events (in s) of the two neighbouring rays. `brackets`:
 * pairs of nearest events on neighbouring rays k, k + 1 on which `side`
 * changes sign, so that a line between them passes through P2; the seed is
 * interpolated linearly. A cyclic row joins the last ray to the first;
 * otherwise the two end rays only serve as neighbours of minima.
 */
function seedsOf(rows, spacing, cyclic) {
  const n = rows.length;
  const minima = [];
  const brackets = [];
  for (let k = cyclic ? 0 : 1; k < (cyclic ? n : n - 1); k += 1) {
    const left = rows[(k + n - 1) % n].events;
    const right = rows[(k + 1) % n].events;
    for (const event of rows[k].events) {
      const l = nearestEvent(left, event.s);
      const r = nearestEvent(right, event.s);
      if ((l === null || event.miss <= l.miss) && (r === null || event.miss <= r.miss)) {
        minima.push({ k, event, alpha: rows[k].alpha, s: event.s });
      }
    }
  }
  for (let k = 0; k < (cyclic ? n : n - 1); k += 1) {
    const next = rows[(k + 1) % n].events;
    for (const event of rows[k].events) {
      const other = nearestEvent(next, event.s);
      if (other === null || !(event.side * other.side < 0)) continue;
      const t = event.side / (event.side - other.side);
      brackets.push({ k, event, alpha: rows[k].alpha + t * spacing, s: event.s + t * (other.s - event.s) });
    }
  }
  return { minima, brackets };
}

/**
 * The nearest approach to point 2 of every coarse ray when all of them pass
 * within FOCUS of it, else null. Point 2 is then near a focus of the lines from
 * point 1: the opposite umbilic, or the opposite pole of a surface of
 * revolution.
 */
function focalRays(coarseRows) {
  const rays = [];
  for (const { alpha, events } of coarseRows) {
    const nearest = events.reduce((best, event) => (best === null || event.miss < best.miss ? event : best), null);
    if (nearest === null || nearest.miss > FOCUS) return null;
    rays.push({ alpha, s: nearest.s });
  }
  return rays;
}

/**
 * The line at heading alpha, followed with the accurate integrator to its
 * closest approach to point 2 near s = guess; `side` as in traceRaySeed.
 */
function approach(u, bet1, omg1, P2, alpha, guess, tolerance) {
  const start = initialState(u, bet1, omg1, angle(alpha));
  let s = guess;
  for (let pass = 0; ; pass += 1) {
    const end = finish(u, integrate(u, start, s));
    const r = [P2[0] - end.R[0], P2[1] - end.R[1], P2[2] - end.R[2]];
    const ds = dot(r, end.V);
    if (pass === 3 || Math.abs(ds) <= tolerance) {
      return { alpha, s, end, miss: Math.sqrt(dot(r, r)), side: dot(r, cross(unitNormal(u, end.R), end.V)) };
    }
    s += ds;
  }
}

/**
 * The line through point 2 between two that pass it on opposite sides: the
 * secant, with a bisection every third time.
 */
function lineBetween(u, lineAt, left, right) {
  let [a, b] = [left, right];
  let best = Math.abs(a.side) < Math.abs(b.side) ? a : b;
  for (let i = 0; i < 80 && Math.abs(best.side) > NEWTON_MISS * u.a; i += 1) {
    const t = i % 3 === 2 ? 0.5 : a.side / (a.side - b.side);
    const middle = lineAt(a.alpha + t * (b.alpha - a.alpha), a.s + t * (b.s - a.s), 1e-7);
    if (!(middle.alpha > a.alpha && middle.alpha < b.alpha)) break;
    if (Math.abs(middle.side) < Math.abs(best.side)) best = middle;
    if (a.side * middle.side > 0) a = middle;
    else b = middle;
  }
  return best;
}

/**
 * The lines through point 2 near a focus that `known` (converged lines) lacks.
 * There the seed tracer's error is larger than the offsets it should tell
 * apart: the fan starts Newton on almost every ray, or not near the shortest
 * line. The coarse rays are therefore followed with the accurate integrator. A
 * line through point 2 lies wherever point 2 changes sides between neighbouring
 * rays (`side` as in traceRaySeed). When every ray meets point 2 within
 * CLOSURE, every heading is a solution.
 */
function focalLines(u, bet1, omg1, P2, rays, period, known) {
  const lineAt = (alpha, guess, tolerance) => approach(u, bet1, omg1, P2, alpha, guess, tolerance);
  const exact = 1e-15 * u.a;
  const lines = [];
  let drift = 0; // of the seed tracer along the line, nearly the same on all rays
  for (const { alpha, s } of rays) {
    const line = lineAt(alpha, s + drift, 1e-7);
    drift = line.s - s;
    lines.push(line);
  }
  if (lines.every((line) => Math.abs(line.side) <= CLOSURE)) {
    const all = lines.map((line) => lineAt(line.alpha, line.s, exact)).filter((line) => line.miss < CLOSURE);
    const shortest = known.reduce((least, line) => Math.min(least, line.s), Infinity);
    return all.filter((line) => line.s < shortest - EQUAL_LENGTH);
  }
  const found = [];
  const add = (approach) => {
    const line = lineAt(approach.alpha, approach.s, exact);
    if (line.miss < CLOSURE && known.every((other) => differentLines(u, other, line, period))) found.push(line);
  };
  const solve = (left, right) => add(lineBetween(u, lineAt, left, right));
  // Halves an interval `levels` times, and further while the lines at its ends
  // arrive in directions more than 30 degrees apart: from an umbilic a small
  // range of headings can cover most directions at the opposite one.
  const search = (left, right, levels, depth) => {
    if (depth > 0 && (levels > 0 || dot(left.end.V, right.end.V) < 0.87)) {
      const middle = lineAt((left.alpha + right.alpha) / 2, (left.s + right.s) / 2, 1e-7);
      search(left, middle, levels - 1, depth - 1);
      search(middle, right, levels - 1, depth - 1);
    } else if (left.side === 0) add(left);
    else if (left.side * right.side < 0) solve(left, right);
  };
  const n = lines.length;
  const smallest = (k) => {
    const size = (i) => Math.abs(lines[(i + n) % n].side);
    return size(k) <= size(k - 1) && size(k) <= size(k + 1);
  };
  for (let k = 0; k < n; k += 1) {
    const left = lines[k];
    const right = k + 1 < n ? lines[k + 1] : { ...lines[0], alpha: lines[0].alpha + period };
    // Two lines can hide between rays where the offset is smallest; the
    // refinement fan has looked there when it was used.
    search(left, right, known.length === 0 && (smallest(k) || smallest(k + 1)) ? 4 : 0, 40);
  }
  return found;
}

/**
 * Inverse problem: the shortest geodesic from (bet1, omg1) to (bet2, omg2).
 * Angles are [sin, cos] pairs. A fan of lines leaves point 1; each local
 * minimum (over the azimuth) of the distance by which a line misses point 2,
 * and each pair of neighbouring lines that pass point 2 on opposite sides,
 * starts a Newton iteration on (alp1, s); the shortest converged line wins.
 * `tuning` is internal (the conformance tools use it to compare the search
 * with a finer one) and is not part of the public API: `tuning.rays` is the
 * number of coarse rays and `tuning.refineRays` the number of fine intervals
 * per coarse ray spacing in the refinement fan.
 * @param {object} model
 * @param {number[]} bet1
 * @param {number[]} omg1
 * @param {number[]} bet2
 * @param {number[]} omg2
 * @param {{ rays?: number, refineRays?: number }} [tuning]
 * @returns {{ s12: number, alp1: number[], alp2: number[], m12: number,
 *   M12: number, M21: number, ambiguous: boolean } | null}
 */
export function solveTriaxialInverse(model, bet1, omg1, bet2, omg2, tuning = {}) {
  const { rays = RAYS, refineRays = REFINE_RAYS } = tuning;
  const u = unitModel(model);
  const P1 = ellipToCart(u, bet1, omg1);
  const P2 = ellipToCart(u, bet2, omg2);
  if (P1[0] === P2[0] && P1[1] === P2[1] && P1[2] === P2[2]) {
    return { s12: 0, alp1: angle(0), alp2: angle(0), m12: 0, M12: 1, M21: 1, ambiguous: false };
  }
  // At an umbilical point the heading maps to the direction through 2 alp:
  // headings in [-90, 90) cover every direction once.
  const umb1 = u.umbilical && bet1[1] === 0 && omg1[0] === 0;
  const umb2 = u.umbilical && bet2[1] === 0 && omg2[0] === 0;
  const span = umb1 ? 180 : 360;
  const spacing = span / rays;
  const sMax = Math.PI * u.a;
  const trace = (alpha) => traceRaySeed(u, initialState(u, bet1, omg1, angle(alpha)), P2, sMax);
  const coarseRows = [];
  for (let j = 0; j < rays; j += 1) {
    const alpha = -span / 2 + j * spacing;
    coarseRows.push({ alpha, events: trace(alpha) });
  }
  const coarse = seedsOf(coarseRows, spacing, true);
  // Seeds: { alpha, s, step }, step being the largest Newton update of alpha.
  // Every coarse minimum seeds Newton with the coarse spacing as step limit:
  // near the antipodal umbilic of an umbilical start the miss varies by less
  // than the seed tracer's error and only a long Newton step finds the line.
  const starts = coarse.minima.map((seed) => ({ alpha: seed.alpha, s: seed.s, step: spacing }));
  if (refineRays === 0) {
    for (const seed of coarse.brackets) starts.push({ alpha: seed.alpha, s: seed.s, step: spacing });
  } else {
    // Two local minima of the miss can sit closer together than one coarse
    // ray spacing, and the missed one can lie up to two coarse cells from the
    // seed when the coarser line sits exactly on a ray (symmetric pairs do).
    // Every coarse minimum is therefore also refined by a fine fan over its
    // cell and two neighbours on each side (refineRays fine rays per two
    // coarse cells; refineRays is even), whose minima and brackets seed Newton
    // with the fine spacing as step limit. A coarse bracket outside every fine
    // fan seeds Newton directly: near a caustic (m12 close to 0) the miss is
    // small over a wide range of azimuths and its local minimum can lie
    // several cells away from the line through P2.
    const fineSpacing = (2 * spacing) / refineRays;
    const perCell = refineRays / 2;
    const total = rays * perCell;
    const traced = new Map();
    const fineEvents = (g) => {
      const key = ((g % total) + total) % total;
      if (!traced.has(key)) traced.set(key, trace(-span / 2 + key * fineSpacing));
      return traced.get(key);
    };
    const centres = [...new Set(coarse.minima.map((seed) => seed.k))];
    const covered = new Set();
    for (const j of centres) for (let d = -2; d < 2; d += 1) covered.add((((j + d) % rays) + rays) % rays);
    for (const seed of coarse.brackets) {
      if (!covered.has(seed.k)) starts.push({ alpha: seed.alpha, s: seed.s, step: spacing });
    }
    const seenMinima = new Set();
    const seenBrackets = new Set();
    for (const j of centres) {
      const rows = [];
      for (let k = 0; k <= 2 * refineRays; k += 1) {
        const g = j * perCell - refineRays + k;
        rows.push({ alpha: -span / 2 + g * fineSpacing, events: fineEvents(g) });
      }
      const fine = seedsOf(rows, fineSpacing, false);
      for (const seed of fine.minima) {
        if (seenMinima.has(seed.event)) continue;
        seenMinima.add(seed.event);
        starts.push({ alpha: seed.alpha, s: seed.s, step: fineSpacing });
      }
      for (const seed of fine.brackets) {
        if (seenBrackets.has(seed.event)) continue;
        seenBrackets.add(seed.event);
        starts.push({ alpha: seed.alpha, s: seed.s, step: fineSpacing });
      }
    }
  }
  const period = umb1 ? 180 : 360;
  const focal = focalRays(coarseRows);
  const crowded = focal !== null && starts.length > MANY_STARTS;
  let solutions = crowded ? focalLines(u, bet1, omg1, P2, focal, period, []) : [];
  const stalled = [];
  for (const start of crowded ? [] : starts) {
    const solution = newton(u, bet1, omg1, P2, start.alpha, start.s, start.step, stalled);
    if (solution !== null) solutions.push(solution);
  }
  // Near a conjugate point three lines through P2 can leave within a fraction
  // of a degree of each other: two equally short ones on either side of a
  // slightly longer middle one, closer together than the fine fan resolves.
  // Every two distinct converged lines less than two coarse spacings apart
  // seed Newton at the reflection of each about the other, with their
  // separation as step limit: when the pair is the middle line and one outer
  // line, the other outer line lies there. With many equally short lines point
  // 2 is (within round-off) a focus, as opposite poles of a surface of
  // revolution are: a line between two of them has the same length again, and
  // the pairs run into the tens of thousands.
  const distinct = [];
  for (const solution of solutions) {
    if (distinct.every((other) => headingGap(other.alpha, solution.alpha, period) > AMBIGUOUS_HEADING)) {
      distinct.push(solution);
    }
  }
  const shortestSeed = solutions.length === 0 ? Infinity : shortestOf(solutions).s;
  const equal = distinct.filter((solution) => solution.s - shortestSeed <= EQUAL_LENGTH);
  const paired = equal.length < MANY_EQUAL ? distinct : [];
  for (const a of paired) {
    for (const b of paired) {
      let d = (b.alpha - a.alpha) % period;
      if (d > period / 2) d -= period;
      else if (d < -period / 2) d += period;
      const gap = Math.abs(d);
      if (!(gap > AMBIGUOUS_HEADING && gap <= 2 * spacing)) continue;
      const solution = newton(u, bet1, omg1, P2, b.alpha + d, a.s, gap);
      if (solution !== null) solutions.push(solution);
    }
  }
  if (focal !== null && !crowded) solutions.push(...focalLines(u, bet1, omg1, P2, focal, period, solutions));
  if (!umb1 && !umb2) addNearbyLines(u, bet1, omg1, P2, period, solutions, stalled);
  if (solutions.length === 0) return null;
  // A line past its conjugate point is never the shortest. Without a line at
  // least as short beside it the shortest one was missed: better no answer than
  // that one.
  const least = shortestOf(solutions);
  const proper = solutions.filter((solution) => solution.end.m >= -CONJUGATE);
  if (proper.length > 0 && shortestOf(proper).s <= least.s + EQUAL_LENGTH) solutions = proper;
  else if (least.end.m < -UNRESOLVED) return null;
  // The shortest line; between lines whose lengths agree within 1e-13 and
  // whose headings differ (equally short geodesics, reported as ambiguous
  // below) the one with the larger cos(alp1), then the larger sin(alp1), so
  // that round-off does not decide which one is returned. Umbilical ends keep
  // the shortest line: rules R2 and R3 below fix their labels.
  const shortest = shortestOf(solutions);
  let best = shortest;
  for (const solution of solutions) {
    if (umb1 || umb2 || !(Math.abs(solution.s - shortest.s) <= EQUAL_LENGTH)) continue;
    if (!(headingGap(solution.alpha, best.alpha, period) > AMBIGUOUS_HEADING)) continue;
    if (preferredHeading(solution.alpha, best.alpha)) best = solution;
  }
  let alp2 = directionToHeading(u, bet2, omg2, best.end.V);
  let alp1 = umb1
    ? directionToHeading(u, bet1, omg1, headingToDirection(u, bet1, omg1, angle(best.alpha)))
    : angle(best.alpha);
  // GeographicLib's choice between equally short geodesics and between the
  // two heading labels of a direction at an umbilical point
  // (docs/TRIAXIAL_VALIDATION.md, "Eş uzunlukta jeodezikler ve umbilik yön
  // kuralları"). The mirror image in the plane z = 0 and the heading label
  // leave s12, m12, M12 and M21 unchanged.
  const onPlane = (bet, omg) => bet[1] === 0 || omg[0] === 0;
  const side = (omg) => (omg[0] < 0 ? -1 : 1);
  const opposite = umb1 && umb2 && bet1[0] === -bet2[0] && omg1[1] === -omg2[1];
  // The largest Gaussian curvature is a²/(b² c²), so every line shorter than
  // pi b c / a is the only shortest one (Klingenberg's bound of the injectivity
  // radius); 3 instead of pi leaves room for round-off.
  const unique = best.s < (3 * u.c) / u.a;
  // A line leaving the plane bet = 0 has an equally short mirror image.
  let ambiguous =
    !unique &&
    bet1[0] === 0 &&
    bet2[0] === 0 &&
    Math.abs(alp1[1]) > 1e-9 &&
    differentLines(u, best, { ...best, alpha: 180 - best.alpha }, period);
  // R1: both points on the ellipse bet = 0; leave towards negative bet.
  if (bet1[0] === 0 && bet2[0] === 0 && alp1[1] > 0) {
    alp1 = [alp1[0], -alp1[1]];
    alp2 = [alp2[0], -alp2[1]];
  }
  // R2: umbilical start, end on the plane y = 0.
  if (umb1 && !opposite && onPlane(bet2, omg2) && Math.abs(alp1[1]) <= 1e-9) {
    alp1 = [Math.sign(omg1[1]) * side(omg2), 0];
  }
  // R3: umbilical end, start on the plane y = 0.
  if (umb2 && !opposite && onPlane(bet1, omg1) && Math.abs(alp2[1]) <= 1e-9) {
    alp2 = umb1 ? [Math.sign(omg2[1]), 0] : [-Math.sign(omg2[1]) * side(omg1), 0];
  }
  // Every direction from an umbilic reaches the antipodal umbilic with the
  // same length.
  if (opposite) ambiguous = true;
  // Two different converged lines of the same length are equally short
  // geodesics.
  if (!ambiguous && !unique) {
    ambiguous = solutions.some(
      (solution) => Math.abs(solution.s - best.s) <= EQUAL_LENGTH && differentLines(u, solution, best, period),
    );
  }
  const s12 = best.s * model.b;
  const m12 = best.end.m * model.b;
  if (!(Number.isFinite(s12) && Number.isFinite(m12))) throw overflow();
  return {
    s12,
    alp1,
    alp2,
    m12,
    M12: best.end.M,
    M21: best.end.dm,
    ambiguous,
  };
}

/** The shortest of some converged lines, or null when there is none. */
function shortestOf(solutions) {
  return solutions.reduce((least, solution) => (least === null || solution.s < least.s ? solution : least), null);
}

/**
 * Adds the lines that leave close to a shortest line whose reduced length is
 * small or negative. Near the ends of the cut locus of point 1 up to three lines
 * through point 2 leave within a few degrees: the two outer ones, one of which
 * is the shortest, and a middle one past its conjugate point, which never is.
 * Their offsets from point 2 are far below the error of the seed tracer, so the
 * fans can miss any of them, and Newton can stall beside the turning point of
 * the offset where there is no line (`stalled`). Lines at growing distances on
 * both sides are therefore followed with the accurate integrator; a line
 * through point 2 lies wherever point 2 changes sides.
 */
function addNearbyLines(u, bet1, omg1, P2, period, solutions, stalled) {
  const lineAt = (alpha, guess, tolerance) => approach(u, bet1, omg1, P2, alpha, guess, tolerance);
  const centres = [...solutions, ...stalled].filter((line) => line.end.m < NEARLY_CONJUGATE);
  centres.sort((x, y) => x.s - y.s);
  const searched = [];
  for (const { alpha, s } of centres) {
    const shortest = shortestOf(solutions);
    if (searched.length === MOST_CENTRES || (shortest !== null && s > shortest.s + 1e-6)) break;
    if (searched.some((range) => headingGap(range.middle, alpha, period) <= range.half)) continue;
    // To both sides until the fans see the offset themselves.
    const lines = [lineAt(alpha, s, 1e-7)];
    for (const side of [-1, 1]) {
      for (let d = NEAREST_LINE; d <= FARTHEST_LINE; d *= 2) {
        const line = lineAt(alpha + side * d, s, 1e-7);
        if (side < 0) lines.unshift(line);
        else lines.push(line);
        if (Math.abs(line.side) > CHEAP_MISS) break;
      }
    }
    const [first, last] = [lines[0].alpha, lines[lines.length - 1].alpha];
    searched.push({ middle: (first + last) / 2, half: (last - first) / 2 });
    for (let k = 1; k < lines.length; k += 1) {
      if (!(lines[k - 1].side * lines[k].side <= 0)) continue;
      const best = lineBetween(u, lineAt, lines[k - 1], lines[k]);
      const line = lineAt(best.alpha, best.s, 1e-15 * u.a);
      if (line.miss < CLOSURE) solutions.push(line);
    }
  }
}

/** The angle between two headings in degrees, headings being periodic. */
function headingGap(alpha, other, period) {
  const wrapped = Math.abs(alpha - other) % period;
  return Math.min(wrapped, period - wrapped);
}

/**
 * Whether two converged lines are different geodesics rather than two Newton
 * runs on one. Lines leaving at an angle d arrive about |m12| d apart, and each
 * run ends within its miss of point 2; near a conjugate point (m12 close to 0)
 * the heading is therefore loose and an angle alone proves nothing. Lines more
 * than a degree apart are different even where all of them meet.
 */
function differentLines(u, x, y, period) {
  const gap = headingGap(x.alpha, y.alpha, period);
  if (!(gap > AMBIGUOUS_HEADING)) return false;
  const apart = gap * (Math.PI / 180) * Math.max(Math.abs(x.end.m), Math.abs(y.end.m));
  return gap > 1 || apart > x.miss + y.miss + 1e-13 * u.a;
}

/** Whether heading alpha wins the tie with heading other (both in degrees). */
function preferredHeading(alpha, other) {
  const ca = Math.cos(alpha * (Math.PI / 180));
  const co = Math.cos(other * (Math.PI / 180));
  if (Math.abs(ca - co) > 1e-9) return ca > co;
  return Math.sin(alpha * (Math.PI / 180)) > Math.sin(other * (Math.PI / 180));
}

/** The state after arc length s, by fixed RK4 steps of at most u.step / 4. */
function integrateCheap(u, y0, s) {
  const count = Math.max(1, Math.ceil(Math.abs(s) / (u.step / 4)));
  const h = s / count;
  let y = y0;
  for (let i = 0; i < count; i += 1) y = rk4(u, y, h);
  return y;
}

/**
 * Newton's method on (alp1, s) for the line through P2. The first phase
 * follows the line with the cheap RK4 integrator (error about 1e-5 b) until
 * it passes within CHEAP_MISS of P2; the second phase finishes with the
 * accurate integrator. Each phase has up to NEWTON_ITERATIONS iterations and
 * stops after three iterations without a smaller miss. A run that ends close to
 * P2 but not at it goes to `stalled`.
 */
function newton(u, bet1, omg1, P2, alpha0, s0, spacing, stalled = []) {
  // dV1/dalp: the heading turned by 90 degrees (by 45 at an umbilical point,
  // where the direction depends on 2 alp, with twice the speed).
  const umbilic = u.umbilical && bet1[1] === 0 && omg1[0] === 0;
  const speed = umbilic ? 2 : 1;
  const R1 = ellipToCart(u, bet1, omg1);
  let alpha = alpha0;
  let s = s0;
  for (const accurate of [false, true]) {
    let best = null;
    let lastBest = 0;
    let reached = false;
    for (let iteration = 0; iteration < NEWTON_ITERATIONS; iteration += 1) {
      const V1 = headingToDirection(u, bet1, omg1, angle(alpha));
      const turned = headingToDirection(u, bet1, omg1, angle(alpha + (umbilic ? 45 : 90)));
      const sense = Math.sign(dot(cross(unitNormal(u, R1), V1), turned)) || 1;
      const y0 = [R1[0], R1[1], R1[2], V1[0], V1[1], V1[2], 0, 1, 1, 0];
      const end = finish(u, accurate ? integrate(u, y0, s) : integrateCheap(u, y0, s));
      const r = [P2[0] - end.R[0], P2[1] - end.R[1], P2[2] - end.R[2]];
      const miss = Math.sqrt(dot(r, r));
      if (best === null || miss < best.miss) {
        best = { alpha, s, end, miss };
        lastBest = iteration;
      }
      if (!accurate && miss <= CHEAP_MISS) {
        reached = true;
        break;
      }
      // Near an umbilic the reduced length is small and the iteration
      // converges slowly: keep going until the miss itself is well below the
      // distance tolerance, or for three iterations after the last improvement.
      if (accurate && miss <= NEWTON_MISS * u.a) break;
      if (iteration - lastBest >= 3) break;
      const W = cross(unitNormal(u, end.R), end.V);
      const ds = dot(r, end.V);
      let dalpha = (sense * dot(r, W)) / (end.m * speed) / (Math.PI / 180);
      if (!Number.isFinite(dalpha)) dalpha = 0;
      dalpha = Math.max(-spacing, Math.min(spacing, dalpha));
      alpha += dalpha;
      s += ds;
      if (!(s > 0)) return null;
    }
    if (!accurate && !reached) return null;
    if (accurate) {
      if (best.miss < CLOSURE) return best;
      stalled.push(best);
    }
  }
  return null;
}
