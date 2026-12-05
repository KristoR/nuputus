import { EMPTY, FILLED, UNKNOWN, emptyGrid, getCol, getRow, type Grid } from './core';

/**
 * Exact single-line deduction: considers every placement of the clue's
 * blocks that agrees with the cells already known, and returns the line
 * with every cell that is the same in all of them filled in. Returns null
 * if no placement fits (the line contradicts its clue).
 *
 * ok(b, p) memoizes "blocks b.. can be placed in cells p.. consistently";
 * a second pass walks only the valid choices and records, per cell,
 * whether some placement makes it filled and whether some makes it empty.
 */
export function solveLine(clue: number[], line: number[]): number[] | null {
  const n = line.length;
  const k = clue.length;
  const memo = new Map<number, boolean>();
  const key = (b: number, p: number) => b * (n + 2) + p;

  function noFilled(from: number, to: number): boolean {
    for (let i = from; i < to; i++) if (line[i] === FILLED) return false;
    return true;
  }
  function noEmpty(from: number, to: number): boolean {
    for (let i = from; i < to; i++) if (line[i] === EMPTY) return false;
    return true;
  }

  /** Valid start positions for block b given the free run begins at p. */
  function starts(b: number, p: number): number[] {
    const len = clue[b];
    const out: number[] = [];
    for (let s = p; s + len <= n; s++) {
      if (s > p && line[s - 1] === FILLED) break; // can't skip past a filled cell
      if (!noEmpty(s, s + len)) continue;
      if (s + len < n && line[s + len] === FILLED) continue;
      const next = s + len < n ? s + len + 1 : n;
      if (ok(b + 1, next)) out.push(s);
    }
    return out;
  }

  function ok(b: number, p: number): boolean {
    const kk = key(b, p);
    const cached = memo.get(kk);
    if (cached !== undefined) return cached;
    const result = b === k ? noFilled(p, n) : starts(b, p).length > 0;
    memo.set(kk, result);
    return result;
  }

  if (!ok(0, 0)) return null;

  const canFill = Array(n).fill(false);
  const canEmpty = Array(n).fill(false);
  const visited = new Set<number>();

  function mark(b: number, p: number) {
    const kk = key(b, p);
    if (visited.has(kk)) return;
    visited.add(kk);
    if (b === k) {
      for (let i = p; i < n; i++) canEmpty[i] = true;
      return;
    }
    const len = clue[b];
    for (const s of starts(b, p)) {
      for (let i = p; i < s; i++) canEmpty[i] = true;
      for (let i = s; i < s + len; i++) canFill[i] = true;
      if (s + len < n) canEmpty[s + len] = true;
      mark(b + 1, s + len < n ? s + len + 1 : n);
    }
  }
  mark(0, 0);

  return line.map((v, i) => {
    if (v !== UNKNOWN) return v;
    if (canFill[i] && !canEmpty[i]) return FILLED;
    if (canEmpty[i] && !canFill[i]) return EMPTY;
    return UNKNOWN;
  });
}

/**
 * Repeated line-by-line deduction until nothing changes. Line deductions
 * are always sound, so if this fills the whole grid, that grid is the one
 * and only solution and it's reachable without guessing. `passes` counts
 * full sweeps over all lines, a rough measure of how much back-and-forth
 * between rows and columns the puzzle needs.
 */
export function lineSolve(
  rowClues: number[][],
  colClues: number[][],
  start?: Grid,
): { grid: Grid; complete: boolean; contradiction: boolean; passes: number; badLine?: { kind: 'row' | 'col'; index: number } } {
  const rows = rowClues.length;
  const cols = colClues.length;
  const grid = start ? start.map((row) => row.slice()) : emptyGrid(rows, cols);
  const rowDirty = Array(rows).fill(true);
  const colDirty = Array(cols).fill(true);
  let passes = 0;
  let changed = true;
  while (changed) {
    changed = false;
    passes++;
    for (let r = 0; r < rows; r++) {
      if (!rowDirty[r]) continue;
      rowDirty[r] = false;
      const next = solveLine(rowClues[r], getRow(grid, r));
      if (!next) return { grid, complete: false, contradiction: true, passes, badLine: { kind: 'row', index: r } };
      for (let c = 0; c < cols; c++) {
        if (next[c] !== grid[r][c]) {
          grid[r][c] = next[c];
          colDirty[c] = true;
          changed = true;
        }
      }
    }
    for (let c = 0; c < cols; c++) {
      if (!colDirty[c]) continue;
      colDirty[c] = false;
      const next = solveLine(colClues[c], getCol(grid, c));
      if (!next) return { grid, complete: false, contradiction: true, passes, badLine: { kind: 'col', index: c } };
      for (let r = 0; r < rows; r++) {
        if (next[r] !== grid[r][c]) {
          grid[r][c] = next[r];
          rowDirty[r] = true;
          changed = true;
        }
      }
    }
  }
  const complete = grid.every((row) => row.every((v) => v !== UNKNOWN));
  return { grid, complete, contradiction: false, passes };
}

/**
 * One probing step: for some undecided cell, assume each value in turn and
 * run line logic; if one assumption breaks a line, the cell must take the
 * other value. Returns the first such cell (most constrained lines first),
 * or null if no single assumption leads to a contradiction.
 */
export function findProbe(
  rowClues: number[][],
  colClues: number[][],
  grid: Grid,
): { r: number; c: number; value: number; assumed: number; badLine: { kind: 'row' | 'col'; index: number } } | null {
  const rows = rowClues.length;
  const cols = colClues.length;
  const cells: [number, number, number][] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (grid[r][c] !== UNKNOWN) continue;
      let open = 0;
      for (let i = 0; i < cols; i++) if (grid[r][i] === UNKNOWN) open++;
      for (let i = 0; i < rows; i++) if (grid[i][c] === UNKNOWN) open++;
      cells.push([r, c, open]);
    }
  }
  cells.sort((a, b) => a[2] - b[2]);
  for (const [r, c] of cells) {
    for (const assumed of [FILLED, EMPTY]) {
      const trial = grid.map((row) => row.slice());
      trial[r][c] = assumed;
      const res = lineSolve(rowClues, colClues, trial);
      if (res.contradiction && res.badLine) {
        return { r, c, value: assumed === FILLED ? EMPTY : FILLED, assumed, badLine: res.badLine };
      }
    }
  }
  return null;
}

/**
 * Line logic plus single-cell probing, repeated until solved or stuck.
 * `probes` counts how many times line logic alone ran dry, which is what
 * makes a puzzle "expert" level.
 */
export function probeSolve(rowClues: number[][], colClues: number[][]): { complete: boolean; probes: number } {
  let res = lineSolve(rowClues, colClues);
  let probes = 0;
  while (!res.complete && !res.contradiction) {
    const p = findProbe(rowClues, colClues, res.grid);
    if (!p) return { complete: false, probes };
    probes++;
    const next = res.grid.map((row) => row.slice());
    next[p.r][p.c] = p.value;
    res = lineSolve(rowClues, colClues, next);
  }
  return { complete: res.complete, probes };
}

/** Full search (line logic + branching) for up to `limit` solutions. Used to check pictures for uniqueness. */
export function findSolutions(rowClues: number[][], colClues: number[][], limit = 2): Grid[] {
  const found: Grid[] = [];
  function search(start?: Grid) {
    if (found.length >= limit) return;
    const res = lineSolve(rowClues, colClues, start);
    if (res.contradiction) return;
    if (res.complete) {
      found.push(res.grid);
      return;
    }
    for (let r = 0; r < res.grid.length; r++) {
      const c = res.grid[r].indexOf(UNKNOWN);
      if (c === -1) continue;
      for (const v of [FILLED, EMPTY]) {
        const next = res.grid.map((row) => row.slice());
        next[r][c] = v;
        search(next);
      }
      return;
    }
  }
  search();
  return found;
}
