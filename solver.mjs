// Two-phase six-axis + single-post-move Rubik's Cube solver (half-turn metric).
// Deterministic node-budgeted IDA* with D2h symmetry-reduced TwistFlip pruning and leaf fast-paths.
// Cubie model matches Kociemba's facelet order (URFDLB) and cubejs's BASIC turns (MIT).

export const FACES = 'URFDLB';

const [URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB] = [0, 1, 2, 3, 4, 5, 6, 7];
const [UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

export const BASIC = Object.freeze([
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
]);

export class Cube {
  constructor(o) {
    this.cp = o ? o.cp.slice() : [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = o ? o.co.slice() : [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = o ? o.ep.slice() : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = o ? o.eo.slice() : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }

  clone() {
    return new Cube(this);
  }

  cornerMultiply(m) {
    const cp = new Array(8);
    const co = new Array(8);
    for (let to = 0; to < 8; to++) {
      const from = m.cp[to];
      cp[to] = this.cp[from];
      co[to] = (this.co[from] + m.co[to]) % 3;
    }
    this.cp = cp;
    this.co = co;
    return this;
  }

  edgeMultiply(m) {
    const ep = new Array(12);
    const eo = new Array(12);
    for (let to = 0; to < 12; to++) {
      const from = m.ep[to];
      ep[to] = this.ep[from];
      eo[to] = (this.eo[from] + m.eo[to]) % 2;
    }
    this.ep = ep;
    this.eo = eo;
    return this;
  }

  turn(m) {
    const face = BASIC[(m / 3) | 0];
    for (let k = 0; k <= m % 3; k++) this.cornerMultiply(face).edgeMultiply(face);
    return this;
  }

  apply(moves) {
    for (const m of moves) this.turn(m);
    return this;
  }

  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }

  invert() {
    const c = new Cube();
    for (let i = 0; i < 8; i++) {
      c.cp[this.cp[i]] = i;
      c.co[this.cp[i]] = (3 - this.co[i]) % 3;
    }
    for (let i = 0; i < 12; i++) {
      c.ep[this.ep[i]] = i;
      c.eo[this.ep[i]] = this.eo[i];
    }
    return c;
  }

  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    return out.join('');
  }

  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new Cube();
    const seenC = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.cp[i] = j;
      c.co[i] = ori;
    }
    const seenE = new Set();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]];
      const b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) {
        j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
        o = 1;
      }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j);
      c.ep[i] = j;
      c.eo[i] = o;
    }
    if (c.toFacelets() !== s) return null;
    return c;
  }
}

export const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---------------------------------------------------------------- 3D facelet geometry & symmetries

const ROT120_FACE_MAP = [1, 2, 0, 4, 5, 3];
const ROT120_INV_FACE_MAP = [2, 0, 1, 5, 3, 4];

const { ROT120_PERM, D2H_SYMS } = (() => {
  const pos = new Array(54);
  const norm = new Array(54);
  const keyToIdx = new Map();
  for (let face = 0; face < 6; face++) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const idx = face * 9 + r * 3 + c;
        let p, n;
        if (face === 0) { p = [c - 1, 1, r - 1]; n = [0, 1, 0]; }
        else if (face === 1) { p = [1, 1 - r, 1 - c]; n = [1, 0, 0]; }
        else if (face === 2) { p = [c - 1, 1 - r, 1]; n = [0, 0, 1]; }
        else if (face === 3) { p = [c - 1, -1, 1 - r]; n = [0, -1, 0]; }
        else if (face === 4) { p = [-1, 1 - r, c - 1]; n = [-1, 0, 0]; }
        else { p = [1 - c, 1 - r, -1]; n = [0, 0, -1]; }
        pos[idx] = p;
        norm[idx] = n;
        keyToIdx.set(`${p[0]},${p[1]},${p[2]}|${n[0]},${n[1]},${n[2]}`, idx);
      }
    }
  }
  const rotPerm = new Uint8Array(54);
  for (let i = 0; i < 54; i++) {
    const [x, y, z] = pos[i];
    const [nx, ny, nz] = norm[i];
    rotPerm[keyToIdx.get(`${y},${z},${x}|${ny},${nz},${nx}`)] = i;
  }

  // 8 D2h symmetries: sign flips (sx, sy, sz) in {1, -1}^3. Every element is self-inverse!
  const nList = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
  const syms = [];
  for (let s = 0; s < 8; s++) {
    const sx = (s & 1) ? -1 : 1;
    const sy = (s & 2) ? -1 : 1;
    const sz = (s & 4) ? -1 : 1;
    const fMap = new Int8Array(6);
    for (let fIdx = 0; fIdx < 6; fIdx++) {
      const [nx, ny, nz] = nList[fIdx];
      fMap[fIdx] = nList.findIndex((v) => v[0] === nx * sx && v[1] === ny * sy && v[2] === nz * sz);
    }
    const perm = new Uint8Array(54);
    for (let i = 0; i < 54; i++) {
      const [x, y, z] = pos[i];
      const [nx, ny, nz] = norm[i];
      perm[keyToIdx.get(`${x * sx},${y * sy},${z * sz}|${nx * sx},${ny * sy},${nz * sz}`)] = i;
    }
    // Note: reflection (det = sx*sy*sz = -1) reverses turn direction (p -> 2 - p).
    const det = sx * sy * sz;
    const moveConj = new Int8Array(18);
    for (let m = 0; m < 18; m++) {
      const nf = fMap[(m / 3) | 0];
      const p = m % 3;
      moveConj[m] = nf * 3 + (det < 0 ? 2 - p : p);
    }
    syms.push({ fMap, perm, det, moveConj });
  }
  return { ROT120_PERM: rotPerm, D2H_SYMS: syms };
})();

function rotateFacelets120(s) {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[i] = FACES[ROT120_FACE_MAP[FACES.indexOf(s[ROT120_PERM[i]])]];
  return out.join('');
}

function applyD2hSymToFacelets(s, symIdx) {
  const { fMap, perm } = D2H_SYMS[symIdx];
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[i] = FACES[fMap[FACES.indexOf(s[perm[i]])]];
  return out.join('');
}

// ---------------------------------------------------------------- coordinates

const Cnk = (n, k) => {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) s = (s * i) / j;
  return s;
};
const factorial = (n) => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};
const rotateLeft = (a, l, r) => {
  const t = a[l];
  for (let i = l; i < r; i++) a[i] = a[i + 1];
  a[r] = t;
};
const rotateRight = (a, l, r) => {
  const t = a[r];
  for (let i = r; i > l; i--) a[i] = a[i - 1];
  a[l] = t;
};

function permutationIndex(corners, start, end, fromEnd = false) {
  const maxOur = end - start;
  const maxB = factorial(maxOur + 1);
  const maxAll = corners ? 7 : 11;
  const name = corners ? 'cp' : 'ep';
  const our = new Int8Array(maxOur + 1);
  return {
    set(cube, index) {
      for (let i = 0; i <= maxOur; i++) our[i] = i + start;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      const perm = cube[name];
      for (let i = 0; i <= maxAll; i++) perm[i] = -1;
      for (let j = 1; j <= maxOur; j++) {
        let k = b % (j + 1);
        b = (b / (j + 1)) | 0;
        while (k > 0) {
          rotateRight(our, 0, j);
          k--;
        }
      }
      let x = maxOur;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) {
          const c = Cnk(maxAll - j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[maxOur - x];
            a -= c;
            x--;
          }
        }
      } else {
        for (let j = maxAll; j >= 0; j--) {
          const c = Cnk(j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[x];
            a -= c;
            x--;
          }
        }
      }
      return cube;
    },
    get(cube) {
      const perm = cube[name];
      for (let i = 0; i <= maxOur; i++) our[i] = -1;
      let a = 0;
      let b = 0;
      let x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(maxAll - j, x + 1);
            our[maxOur - x] = perm[j];
            x++;
          }
        }
      } else {
        for (let j = 0; j <= maxAll; j++) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(j, x + 1);
            our[x] = perm[j];
            x++;
          }
        }
      }
      for (let j = maxOur; j >= 0; j--) {
        let k = 0;
        while (our[j] !== start + j) {
          rotateLeft(our, 0, j);
          k++;
        }
        b = (j + 1) * b + k;
      }
      return a * maxB + b;
    },
  };
}

const COORD = {
  twist: {
    set(cube, twist) {
      let parity = 0;
      for (let i = 6; i >= 0; i--) {
        const ori = twist % 3;
        twist = (twist / 3) | 0;
        cube.co[i] = ori;
        parity += ori;
      }
      cube.co[7] = (3 - (parity % 3)) % 3;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i];
      return v;
    },
  },
  flip: {
    set(cube, flip) {
      let parity = 0;
      for (let i = 10; i >= 0; i--) {
        const ori = flip & 1;
        flip >>>= 1;
        cube.eo[i] = ori;
        parity += ori;
      }
      cube.eo[11] = parity & 1;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 10; i++) v = (v << 1) | cube.eo[i];
      return v;
    },
  },
  URFtoDLF: permutationIndex(true, 0, 5),
  URtoUL: permutationIndex(false, 0, 2),
  UBtoDF: permutationIndex(false, 3, 5),
  URtoDF: permutationIndex(false, 0, 5),
  FRtoBR: permutationIndex(false, 8, 11, true),
};

const cornerParity = (cube) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  return s & 1;
};

// ---------------------------------------------------------------- tables

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRtoBR = 11880;
const N_SLICE1 = 495;
const N_SLICE2 = 24;
const N_URFtoDLF = 20160;
const N_URtoDF = 20160;
const N_URtoUL = 1320;
const N_UBtoDF = 1320;

const PARITY_MOVE = [
  Int8Array.from([1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1]),
  Int8Array.from([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
];

const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

const NEXT1 = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let face = 0; face < 6; face++) {
    if (last === 6 || (face !== last && face !== last - 3)) {
      for (let p = 0; p < 3; p++) out.push(face * 3 + p);
    }
  }
  return Int8Array.from(out);
});
const NEXT2 = Array.from({ length: 7 }, (_, last) =>
  Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))),
);

let T_twist, T_flip, T_FRtoBR, T_slice1, T_URFtoDLF, T_URtoDF, T_URtoUL, T_UBtoDF, T_merge;
let P_st, P_sf, P_c2, P_e2;
let T_twistToSym, T_flipSym, T_symTF;
let tablesReady = false;

function moveTable(corners, coord, size) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  const apply = corners ? 'cornerMultiply' : 'edgeMultiply';
  for (let i = 0; i < size; i++) {
    COORD[coord].set(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        cube[apply](BASIC[j]);
        table[i * 18 + j * 3 + k] = COORD[coord].get(cube);
      }
      cube[apply](BASIC[j]);
    }
  }
  return table;
}

function prunePhase1(nA, moveA, moveS) {
  const size = nA * N_SLICE1;
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let done = 1;
  for (let depth = 0; done < size; depth++) {
    for (let a = 0, idx = 0; a < nA; a++) {
      const aB = a * 18;
      for (let s = 0; s < N_SLICE1; s++, idx++) {
        if (table[idx] !== depth) continue;
        const sB = s * 18;
        for (let m = 0; m < 18; m++) {
          const j = moveA[aB + m] * N_SLICE1 + moveS[sB + m];
          if (table[j] === 255) {
            table[j] = depth + 1;
            done++;
          }
        }
      }
    }
  }
  return table;
}

function prunePhase2(nC, moveC, moveS) {
  const size = nC * N_SLICE2 * 2;
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let done = 1;
  for (let depth = 0; done < size; depth++) {
    for (let c = 0, idx = 0; c < nC; c++) {
      const cB = c * 18;
      for (let s = 0; s < N_SLICE2; s++) {
        const sB = s * 18;
        for (let par = 0; par < 2; par++, idx++) {
          if (table[idx] !== depth) continue;
          const pR = PARITY_MOVE[par];
          for (let k = 0; k < 10; k++) {
            const m = MOVES2[k];
            const j = ((moveC[cB + m] * N_SLICE2 + moveS[sB + m]) << 1) | pR[m];
            if (table[j] === 255) {
              table[j] = depth + 1;
              done++;
            }
          }
        }
      }
    }
  }
  return table;
}

function buildD2hSymTwistFlip() {
  // Compute corner slot & edge slot permutations for the 3 D2h generators: s=1 (sx=-1), s=2 (sy=-1), s=4 (sz=-1).
  // Actually we only need twistSym[tw * 8 + s] and flipSym[fl * 8 + s] via generator composition!
  // Compute twistGen[tw * 3 + g] and flipGen[fl * 3 + g] for g in {0->s=1, 1->s=2, 2->s=4} directly from facelets.
  const genSyms = [1, 2, 4];
  const twistGen = new Int16Array(N_TWIST * 3);
  const flipGen = new Int16Array(N_FLIP * 3);
  {
    const c = new Cube();
    for (let i = 0; i < N_TWIST; i++) {
      COORD.twist.set(c, i);
      const s = c.toFacelets();
      for (let g = 0; g < 3; g++) {
        const cs = Cube.fromFacelets(applyD2hSymToFacelets(s, genSyms[g]));
        twistGen[i * 3 + g] = COORD.twist.get(cs);
      }
    }
  }
  {
    const c = new Cube();
    for (let i = 0; i < N_FLIP; i++) {
      COORD.flip.set(c, i);
      const s = c.toFacelets();
      for (let g = 0; g < 3; g++) {
        const cs = Cube.fromFacelets(applyD2hSymToFacelets(s, genSyms[g]));
        flipGen[i * 3 + g] = COORD.flip.get(cs);
      }
    }
  }

  const twistSym = new Int16Array(N_TWIST * 8);
  const flipSym = new Int16Array(N_FLIP * 8);
  for (let i = 0; i < N_TWIST; i++) {
    for (let s = 0; s < 8; s++) {
      let v = i;
      if (s & 1) v = twistGen[v * 3 + 0];
      if (s & 2) v = twistGen[v * 3 + 1];
      if (s & 4) v = twistGen[v * 3 + 2];
      twistSym[i * 8 + s] = v;
    }
  }
  for (let i = 0; i < N_FLIP; i++) {
    for (let s = 0; s < 8; s++) {
      let v = i;
      if (s & 1) v = flipGen[v * 3 + 0];
      if (s & 2) v = flipGen[v * 3 + 1];
      if (s & 4) v = flipGen[v * 3 + 2];
      flipSym[i * 8 + s] = v;
    }
  }

  const twistToSym = new Int32Array(N_TWIST).fill(-1);
  const repTwist = [];
  const selfSym = [];
  for (let tw = 0; tw < N_TWIST; tw++) {
    if (twistToSym[tw] !== -1) continue;
    const cls = repTwist.length;
    repTwist.push(tw);
    let mask = 0;
    for (let s = 0; s < 8; s++) {
      const tw2 = twistSym[tw * 8 + s];
      if (tw2 === tw) mask |= 1 << s;
      if (twistToSym[tw2] === -1) twistToSym[tw2] = (cls << 3) | s;
    }
    selfSym.push(mask);
  }

  const nCls = repTwist.length;
  const size = nCls * N_FLIP;
  const table = new Uint8Array(size).fill(255);
  const q = new Int32Array(size);
  let head = 0;
  let tail = 0;
  table[0] = 0;
  q[tail++] = 0;
  while (head < tail) {
    const idx = q[head++];
    const d = table[idx] + 1;
    const cls = idx >>> 11;
    const fl = idx & 2047;
    const twRep = repTwist[cls];
    const tB = twRep * 18;
    const fB = fl * 18;
    for (let m = 0; m < 18; m++) {
      const tw2 = T_twist[tB + m];
      const fl2 = T_flip[fB + m];
      const ts = twistToSym[tw2];
      const cls2 = ts >>> 3;
      const s2 = ts & 7;
      const flCanon = flipSym[(fl2 << 3) | s2];
      const base = cls2 << 11;
      if (table[base | flCanon] === 255) {
        const mask = selfSym[cls2];
        for (let ss = 0; ss < 8; ss++) {
          if ((mask >>> ss) & 1) {
            const flEq = flipSym[(flCanon << 3) | ss];
            const nidx = base | flEq;
            if (table[nidx] === 255) {
              table[nidx] = d;
              q[tail++] = nidx;
            }
          }
        }
      }
    }
  }

  T_twistToSym = twistToSym;
  T_flipSym = flipSym;
  T_symTF = table;
}

export function initTables() {
  if (tablesReady) return;
  T_twist = moveTable(true, 'twist', N_TWIST);
  T_flip = moveTable(false, 'flip', N_FLIP);
  T_FRtoBR = moveTable(false, 'FRtoBR', N_FRtoBR);
  T_slice1 = new Int16Array(N_SLICE1 * 18);
  for (let s = 0; s < N_SLICE1; s++) {
    const src = s * 24 * 18;
    const dst = s * 18;
    for (let m = 0; m < 18; m++) T_slice1[dst + m] = (T_FRtoBR[src + m] / 24) | 0;
  }
  T_URFtoDLF = moveTable(true, 'URFtoDLF', N_URFtoDLF);
  T_URtoDF = moveTable(false, 'URtoDF', N_URtoDF);
  T_URtoUL = moveTable(false, 'URtoUL', N_URtoUL);
  T_UBtoDF = moveTable(false, 'UBtoDF', N_UBtoDF);
  T_merge = new Int32Array(336 * 336);
  const a = new Cube();
  const b = new Cube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORD.URtoUL.set(a, x);
      COORD.UBtoDF.set(b, y);
      let v = 0;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) {
            v = -1;
            break;
          }
          b.ep[i] = a.ep[i];
        }
      }
      T_merge[x * 336 + y] = v === -1 ? -1 : COORD.URtoDF.get(b);
    }
  }

  P_st = prunePhase1(N_TWIST, T_twist, T_slice1);
  P_sf = prunePhase1(N_FLIP, T_flip, T_slice1);
  P_c2 = prunePhase2(N_URFtoDLF, T_URFtoDLF, T_FRtoBR);
  P_e2 = prunePhase2(N_URtoDF, T_URtoDF, T_FRtoBR);
  buildD2hSymTwistFlip();
  tablesReady = true;
}

export function lookupSymTF(tw, fl) {
  const ts = T_twistToSym[tw];
  return T_symTF[((ts >>> 3) << 11) | T_flipSym[(fl << 3) | (ts & 7)]];
}

// ---------------------------------------------------------------- move simplification & variants

function simplifyMoves(moves) {
  let arr = moves.slice();
  let changed = true;
  while (changed) {
    changed = false;
    const out = [];
    for (let i = 0; i < arr.length; i++) {
      const m = arr[i];
      if (out.length > 0) {
        const prev = out[out.length - 1];
        if (((prev / 3) | 0) === ((m / 3) | 0)) {
          const pSum = ((prev % 3) + 1 + (m % 3) + 1) % 4;
          out.pop();
          if (pSum !== 0) out.push(((m / 3) | 0) * 3 + (pSum - 1));
          changed = true;
          continue;
        }
        // Check opposite face commuting: e.g. U D U' -> D
        if (out.length >= 2) {
          const prev2 = out[out.length - 2];
          const f0 = (prev2 / 3) | 0;
          const f1 = (prev / 3) | 0;
          const f2 = (m / 3) | 0;
          if (f0 === f2 && Math.abs(f0 - f1) === 3) {
            const pSum = ((prev2 % 3) + 1 + (m % 3) + 1) % 4;
            out.splice(out.length - 2, 2);
            if (pSum !== 0) out.push(f0 * 3 + (pSum - 1));
            out.push(prev);
            changed = true;
            continue;
          }
        }
      }
      out.push(m);
    }
    arr = out;
  }
  return arr;
}

function mapMovesBack(moves, rotPow, inv, tailMoves) {
  let out = tailMoves.length ? [...moves, ...tailMoves] : moves.slice();
  if (inv) {
    const rev = new Array(out.length);
    for (let i = 0; i < out.length; i++) {
      const m = out[out.length - 1 - i];
      rev[i] = ((m / 3) | 0) * 3 + (2 - (m % 3));
    }
    out = rev;
  }
  if (rotPow === 1) {
    for (let i = 0; i < out.length; i++) out[i] = ROT120_INV_FACE_MAP[(out[i] / 3) | 0] * 3 + (out[i] % 3);
  } else if (rotPow === 2) {
    for (let i = 0; i < out.length; i++) out[i] = ROT120_FACE_MAP[(out[i] / 3) | 0] * 3 + (out[i] % 3);
  }
  return simplifyMoves(out);
}

function makeVariant(c, rotPow, inv, tailMoves, origIdx) {
  const frtobr = COORD.FRtoBR.get(c);
  const flip0 = COORD.flip.get(c);
  const twist0 = COORD.twist.get(c);
  const slice0 = (frtobr / 24) | 0;
  const h1 = Math.max(P_sf[flip0 * N_SLICE1 + slice0], P_st[twist0 * N_SLICE1 + slice0], lookupSymTF(twist0, flip0));
  return {
    rotPow,
    inv,
    tailMoves,
    origIdx,
    h1,
    flip0,
    twist0,
    frtobr0: frtobr,
    slice0,
    parity0: cornerParity(c),
    urftodlf0: COORD.URFtoDLF.get(c),
    urtoul0: COORD.URtoUL.get(c),
    ubtodf0: COORD.UBtoDF.get(c),
  };
}

// ---------------------------------------------------------------- module-level search

const path = new Int8Array(64);
let gCube = null;
let gBest = null;
let gBestLen = 99;
let gStopLen = 14;
let gV = null;
let gVSpent = 0;
let gVBudget = 0;
let gMaxD2Cap = 99;

function phase2(depth, togo, u, c, f, par, last) {
  if (++gVSpent > gVBudget) return false;
  if (P_e2[((u * N_SLICE2 + f) << 1) | par] > togo) return false;
  if (P_c2[((c * N_SLICE2 + f) << 1) | par] > togo) return false;
  if (togo === 0) return true;
  const nx = NEXT2[last];
  const uB = u * 18;
  const cB = c * 18;
  const fB = f * 18;
  const pR = PARITY_MOVE[par];
  if (togo === 1) {
    for (let k = 0; k < nx.length; k++) {
      const m = nx[k];
      if (pR[m] === 0 && T_FRtoBR[fB + m] === 0 && T_URFtoDLF[cB + m] === 0 && T_URtoDF[uB + m] === 0) {
        path[depth] = m;
        return true;
      }
    }
    return false;
  }
  for (let k = 0; k < nx.length; k++) {
    const m = nx[k];
    path[depth] = m;
    if (phase2(depth + 1, togo - 1, T_URtoDF[uB + m], T_URFtoDLF[cB + m], T_FRtoBR[fB + m], pR[m], (m / 3) | 0)) return true;
    if (gVSpent > gVBudget) return false;
  }
  return false;
}

function startPhase2(d) {
  const v = gV;
  const extra = v.tailMoves.length;
  let c = v.urftodlf0;
  let f = v.frtobr0;
  let par = v.parity0;
  let ul = v.urtoul0;
  let df = v.ubtodf0;
  for (let i = 0; i < d; i++) {
    const m = path[i];
    c = T_URFtoDLF[c * 18 + m];
    f = T_FRtoBR[f * 18 + m];
    par = PARITY_MOVE[par][m];
    ul = T_URtoUL[ul * 18 + m];
    df = T_UBtoDF[df * 18 + m];
  }
  const u = T_merge[ul * 336 + df];
  const h2 = Math.max(P_e2[((u * N_SLICE2 + f) << 1) | par], P_c2[((c * N_SLICE2 + f) << 1) | par]);
  const maxD2 = Math.min(gBestLen - 1 - d - extra, gMaxD2Cap);
  if (h2 > maxD2) return;
  const last = d === 0 ? 6 : (path[d - 1] / 3) | 0;
  for (let d2 = h2; d2 <= maxD2 && d + d2 + extra < gBestLen; d2++) {
    if (phase2(d, d2, u, c, f, par, last)) {
      const cand = mapMovesBack(path.subarray(0, d + d2), v.rotPow, v.inv, v.tailMoves);
      if (gCube.clone().apply(cand).isSolved() && (gBest === null || cand.length < gBest.length)) {
        gBest = cand;
        gBestLen = cand.length;
      }
      return;
    }
    if (gVSpent > gVBudget) return;
  }
}

function phase1(depth, togo, fl, tw, sl, last) {
  if (++gVSpent > gVBudget) return;
  if (P_sf[fl * N_SLICE1 + sl] > togo) return;
  if (P_st[tw * N_SLICE1 + sl] > togo) return;
  const ts = T_twistToSym[tw];
  if (T_symTF[((ts >>> 3) << 11) | T_flipSym[(fl << 3) | (ts & 7)]] > togo) return;

  if (togo === 0) {
    if (depth === 0 || !IN_MOVES2[path[depth - 1]]) startPhase2(depth);
    return;
  }
  const nx = NEXT1[last];
  const flB = fl * 18;
  const twB = tw * 18;
  const slB = sl * 18;
  if (togo === 1) {
    for (let k = 0; k < nx.length; k++) {
      const m = nx[k];
      if (!IN_MOVES2[m] && T_slice1[slB + m] === 0 && T_flip[flB + m] === 0 && T_twist[twB + m] === 0) {
        path[depth] = m;
        startPhase2(depth + 1);
        if (gVSpent > gVBudget || gBestLen <= gStopLen) return;
      }
    }
    return;
  }
  for (let k = 0; k < nx.length; k++) {
    const m = nx[k];
    path[depth] = m;
    phase1(depth + 1, togo - 1, T_flip[flB + m], T_twist[twB + m], T_slice1[slB + m], (m / 3) | 0);
    if (gVSpent > gVBudget || gBestLen <= gStopLen) return;
  }
}

const POST_1 = [3, 5, 6, 8, 12, 14, 15, 17];

export function solveCube(cube, { maxNodes = 15000000, stopLen = 14, baseShare = 0.4 } = {}) {
  initTables();
  if (cube.isSolved()) return { moves: [], nodes: 0 };

  gCube = cube;
  gBest = null;
  gBestLen = 23;
  gStopLen = stopLen;

  const s0 = cube.toFacelets();
  const s1 = rotateFacelets120(s0);
  const s2 = rotateFacelets120(s1);
  const bases = [
    { c: cube, rotPow: 0, inv: false },
    { c: cube.invert(), rotPow: 0, inv: true },
    { c: Cube.fromFacelets(s1), rotPow: 1, inv: false },
    { c: Cube.fromFacelets(s1).invert(), rotPow: 1, inv: true },
    { c: Cube.fromFacelets(s2), rotPow: 2, inv: false },
    { c: Cube.fromFacelets(s2).invert(), rotPow: 2, inv: true },
  ];

  const baseV = bases.map((b, i) => makeVariant(b.c, b.rotPow, b.inv, [], i));
  const post1V = [];
  for (let bi = 0; bi < bases.length; bi++) {
    const b = bases[bi];
    for (let pi = 0; pi < POST_1.length; pi++) {
      const pm = POST_1[pi];
      const mc = new Cube().turn(pm).cornerMultiply(b.c).edgeMultiply(b.c);
      post1V.push(makeVariant(mc, b.rotPow, b.inv, [pm], bi * 8 + pi));
    }
  }
  post1V.sort((a, b) => a.h1 - b.h1 || a.origIdx - b.origIdx);

  let spent = 0;

  function runLayer(list, d1Start, d1End, perVBudget, d2Cap, stopOnFirst = false) {
    gMaxD2Cap = d2Cap;
    for (let d1 = d1Start; d1 <= d1End && gBestLen > gStopLen; d1++) {
      for (let i = 0; i < list.length && gBestLen > gStopLen; i++) {
        const v = list[i];
        if (d1 < v.h1) continue;
        if (d1 + v.tailMoves.length >= gBestLen) continue;
        if (spent >= maxNodes && gBest !== null) return;
        const allowed = gBest !== null ? Math.min(perVBudget, maxNodes - spent) : perVBudget;
        if (allowed <= 0) return;
        gV = v;
        gVSpent = 0;
        gVBudget = allowed;
        phase1(0, d1, v.flip0, v.twist0, v.slice0, 6);
        spent += gVSpent;
        if (stopOnFirst && gBest !== null) return;
      }
    }
  }

  // Layer 0: Quick bound on base 6
  runLayer(baseV, 0, 11, 150000, 10, true);
  if (gBest === null) runLayer(baseV, 0, 12, 400000, 12, true);

  // Layer 1: Full shallow search across base 6 (d1<=10) and post1 48 (d1<=9)
  if (gBestLen > gStopLen && spent < maxNodes) runLayer(baseV, 0, 10, 500000, 99);
  if (gBestLen > gStopLen && spent < maxNodes) runLayer(post1V, 0, 9, 100000, 99);

  // Layer 2: Medium depth — base 6 at d1=11, post1 48 at d1=10
  if (gBestLen > gStopLen && spent < maxNodes) {
    const rem = maxNodes - spent;
    const perBase11 = Math.max(10000, Math.floor(Math.min(rem * 0.5, rem) / 6));
    runLayer(baseV, 11, 11, perBase11, 99);
  }
  if (gBestLen > gStopLen && spent < maxNodes) {
    const rem = maxNodes - spent;
    const perPost10 = Math.max(10000, Math.floor(Math.min(rem * 0.5, 48 * 150000) / post1V.length));
    runLayer(post1V, 10, 10, perPost10, 99);
  }

  // Layer 3: Deepening with remaining budget (baseV d1=12 + post1V d1=11)
  if (gBestLen > gStopLen && spent < maxNodes) {
    const rem = maxNodes - spent;
    const baseBudget = Math.floor(rem * baseShare);
    if (baseBudget >= 6000) {
      runLayer(baseV, 12, 12, Math.floor(baseBudget / 6), 99);
    }
  }
  if (gBestLen > gStopLen && spent < maxNodes) {
    const rem = maxNodes - spent;
    const perPost11 = Math.floor(rem / post1V.length);
    if (perPost11 >= 500) {
      runLayer(post1V, 11, 11, perPost11, 99);
    }
  }

  // Fallback if still unsolved
  if (gBest === null) {
    gBestLen = 25;
    runLayer(baseV, 0, 24, Infinity, 99, true);
  }

  return { moves: gBest, nodes: spent };
}
