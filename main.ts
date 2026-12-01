import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, initTables, moveName, solveCube } from './solver.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const TOTAL_NODE_BUDGET = 100000000;

initTables();

const ids = readdirSync(I).sort();
let remainingBudget = TOTAL_NODE_BUDGET;

for (let i = 0; i < ids.length; i++) {
  const id = ids[i];
  const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const remainingCubes = ids.length - i;
  const cubeBudget = Math.floor(remainingBudget / remainingCubes);
  const { moves, nodes } = solveCube(cube, { maxNodes: cubeBudget, stopLen: 14, baseShare: 0.4 });
  remainingBudget = Math.max(0, remainingBudget - nodes);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
