/**
 * Exact 3×3 projective homography solver for Photoshop-style
 * Free Distort (Ctrl+Drag) and Symmetrical Perspective Transform (Ctrl+Shift+Alt+Drag).
 * Converts a rectangle (0,0)-(w,h) mapped to 4 arbitrary corner points into a CSS matrix3d().
 */

export interface Point2D {
  x: number;
  y: number;
}

function solveLinear8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    // Partial pivoting
    let maxRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxVal) {
        maxVal = v;
        maxRow = r;
      }
    }
    if (maxVal < 1e-10) return null;
    if (maxRow !== col) {
      const tmp = M[col];
      M[col] = M[maxRow];
      M[maxRow] = tmp;
    }

    const pivot = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= pivot;

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (factor === 0) continue;
      for (let j = col; j <= n; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }
  return M.map((row) => row[n]);
}

/**
 * Computes CSS `matrix3d(...)` mapping source rectangle (0,0), (w,0), (w,h), (0,h)
 * to destination quadrilateral [nw, ne, se, sw] in local layer space (origin 0 0).
 */
export function computePerspectiveMatrix3d(
  w: number,
  h: number,
  nw: Point2D,
  ne: Point2D,
  se: Point2D,
  sw: Point2D
): string | null {
  if (w < 1 || h < 1) return null;
  const src: Point2D[] = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];
  const dst: Point2D[] = [nw, ne, se, sw];

  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const sx = src[i].x;
    const sy = src[i].y;
    const dx = dst[i].x;
    const dy = dst[i].y;
    A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
    b.push(dx);
    A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
    b.push(dy);
  }

  const sol = solveLinear8(A, b);
  if (!sol) return null;
  const [h0, h1, h2, h3, h4, h5, h6, h7] = sol;

  // CSS matrix3d is column-major 4x4:
  // [ h0 h3 0 h6 ]
  // [ h1 h4 0 h7 ]
  // [  0  0 1  0 ]
  // [ h2 h5 0  1 ]
  const fmt = (n: number) => (Number.isFinite(n) ? n.toFixed(7) : '0');
  return `matrix3d(${fmt(h0)}, ${fmt(h3)}, 0, ${fmt(h6)}, ${fmt(h1)}, ${fmt(h4)}, 0, ${fmt(h7)}, 0, 0, 1, 0, ${fmt(h2)}, ${fmt(h5)}, 0, 1)`;
}

export function isPerspectiveIdentity(
  w: number,
  h: number,
  corners?: { nw: Point2D; ne: Point2D; se: Point2D; sw: Point2D } | null
): boolean {
  if (!corners) return true;
  const eps = 0.5;
  return (
    Math.abs(corners.nw.x) < eps &&
    Math.abs(corners.nw.y) < eps &&
    Math.abs(corners.ne.x - w) < eps &&
    Math.abs(corners.ne.y) < eps &&
    Math.abs(corners.se.x - w) < eps &&
    Math.abs(corners.se.y - h) < eps &&
    Math.abs(corners.sw.x) < eps &&
    Math.abs(corners.sw.y - h) < eps
  );
}
