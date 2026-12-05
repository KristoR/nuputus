import type { Level } from '../../lib/types';
import { loadPref, savePref } from '../../lib/persist';
import { EMPTY, FILLED, cluesFromSolution, type Grid, type NonogramPuzzle } from './core';
import { PICTURES, type Picture } from './pictures';
import { lineSolve, probeSolve } from './solve';

export const NONOGRAM_LEVELS: Level[] = ['lihtne', 'keskmine', 'raske', 'ekspert'];

interface Rated {
  picture: Picture;
  score: number;
}

/**
 * How demanding a picture is: bigger boards take longer, more row/column
 * sweeps mean more back-and-forth, and every point where line logic runs
 * dry and a cell has to be tested by assumption ("probing") counts a lot.
 * Pictures with no unique solution reachable this way are dropped
 * (pictures.ts is checked during development, so normally none are).
 */
function rate(picture: Picture): Rated | null {
  const solution = toGrid(picture);
  const { rowClues, colClues } = cluesFromSolution(solution);
  const cells = solution.length * solution[0].length;
  const line = lineSolve(rowClues, colClues);
  if (line.complete) return { picture, score: cells / 30 + line.passes };
  const probed = probeSolve(rowClues, colClues);
  if (!probed.complete) return null;
  return { picture, score: cells / 30 + line.passes + 6 * probed.probes };
}

function toGrid(picture: Picture): Grid {
  return picture.rows.map((row) => [...row].map((ch) => (ch === '#' ? FILLED : EMPTY)));
}

let tiers: Record<Level, Rated[]> | null = null;

/** Sorts every picture by score and splits them into four equally sized tiers. */
function getTiers(): Record<Level, Rated[]> {
  if (tiers) return tiers;
  const rated = PICTURES.map(rate)
    .filter((r): r is Rated => r !== null)
    .sort((a, b) => a.score - b.score);
  const result = {} as Record<Level, Rated[]>;
  NONOGRAM_LEVELS.forEach((level, i) => {
    const from = Math.round((rated.length * i) / NONOGRAM_LEVELS.length);
    const to = Math.round((rated.length * (i + 1)) / NONOGRAM_LEVELS.length);
    result[level] = rated.slice(from, to);
  });
  tiers = result;
  return result;
}

const SEEN_KEY = 'nonogram:seen';

function loadSeen(): string[] {
  try {
    const raw = loadPref(SEEN_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Picks a picture from the tier, preferring ones not played yet; once
 * every picture in the tier has been seen, that tier starts over. The
 * picture is mirrored left-right half the time so a repeat has
 * different clues.
 */
export function generateNonogram(level: Level, rng: () => number = Math.random): NonogramPuzzle {
  const pool = getTiers()[level];
  const seen = loadSeen();
  let fresh = pool.filter((r) => !seen.includes(r.picture.name));
  let nextSeen = seen;
  if (fresh.length === 0) {
    const names = new Set(pool.map((r) => r.picture.name));
    nextSeen = seen.filter((n) => !names.has(n));
    fresh = pool;
  }
  const chosen = fresh[Math.floor(rng() * fresh.length)].picture;
  savePref(SEEN_KEY, JSON.stringify([...nextSeen, chosen.name]));

  let solution = toGrid(chosen);
  if (rng() < 0.5) solution = solution.map((row) => row.slice().reverse());
  const { rowClues, colClues } = cluesFromSolution(solution);
  return { rows: solution.length, cols: solution[0].length, rowClues, colClues, solution, name: chosen.name };
}
