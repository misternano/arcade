/**
 * Battleship rules and CPU gunner. Pure functions over immutable data.
 *
 * Each player owns a `Sea`: their fleet's placements plus the shots the opponent has fired into it.
 * Ships may touch but not overlap. Players alternate single shots.
 */

export const SIZE = 10;
export const ROWS = "ABCDEFGHIJ";

export const SHIPS = [
	{ id: "carrier", name: "Carrier", length: 5 },
	{ id: "battleship", name: "Battleship", length: 4 },
	{ id: "cruiser", name: "Cruiser", length: 3 },
	{ id: "submarine", name: "Submarine", length: 3 },
	{ id: "destroyer", name: "Destroyer", length: 2 }
] as const;

export type ShipId = (typeof SHIPS)[number]["id"];
export type Orientation = "h" | "v";
export type Cell = readonly [r: number, c: number];
export type Placement = Readonly<{ id: ShipId; r: number; c: number; o: Orientation }>;
export type Mark = "hit" | "miss";

export type Sea = Readonly<{
	fleet: ReadonlyArray<Placement>;
	shots: ReadonlyArray<ReadonlyArray<Mark | null>>;
}>;

export type ShotResult = Readonly<{ sea: Sea; mark: Mark; sunk: ShipId | null }>;

export const shipById = (id: ShipId) => SHIPS.find((s) => s.id === id)!;
export const TOTAL_SHIP_CELLS = SHIPS.reduce((n, s) => n + s.length, 0);

export const coord = (r: number, c: number) => `${ROWS[r]}${c + 1}`;

const inBounds = (r: number, c: number) => r >= 0 && r < SIZE && c >= 0 && c < SIZE;

export const cellsOf = (p: Omit<Placement, "id">, length: number): Cell[] =>
	Array.from({ length }, (_, i) => (p.o === "h" ? [p.r, p.c + i] : [p.r + i, p.c]) as Cell);

export const placementCells = (p: Placement) => cellsOf(p, shipById(p.id).length);

/** The ship occupying a cell, if any. */
export const shipAt = (fleet: ReadonlyArray<Placement>, r: number, c: number): Placement | null =>
	fleet.find((p) => placementCells(p).some(([pr, pc]) => pr === r && pc === c)) ?? null;

/** True if `p` fits on the board without overlapping any other ship in `fleet` (a ship with the same id is ignored). */
export const canPlace = (fleet: ReadonlyArray<Placement>, p: Placement): boolean => {
	const others = fleet.filter((q) => q.id !== p.id);
	return placementCells(p).every(([r, c]) => inBounds(r, c) && !shipAt(others, r, c));
};

export const place = (fleet: ReadonlyArray<Placement>, p: Placement): Placement[] => [
	...fleet.filter((q) => q.id !== p.id),
	p
];

export const randomFleet = (rand: () => number = Math.random): Placement[] => {
	let fleet: Placement[] = [];
	for (const ship of SHIPS) {
		for (;;) {
			const p: Placement = {
				id: ship.id,
				o: rand() < 0.5 ? "h" : "v",
				r: Math.floor(rand() * SIZE),
				c: Math.floor(rand() * SIZE)
			};
			if (canPlace(fleet, p)) {
				fleet = place(fleet, p);
				break;
			}
		}
	}
	return fleet;
};

export const isFleetComplete = (fleet: ReadonlyArray<Placement>) => SHIPS.every((s) => fleet.some((p) => p.id === s.id));

export const emptyShots = (): (Mark | null)[][] =>
	Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => null));

export const newSea = (fleet: ReadonlyArray<Placement>): Sea => ({ fleet, shots: emptyShots() });

export const isSunk = (sea: Sea, p: Placement) => placementCells(p).every(([r, c]) => sea.shots[r][c] === "hit");

export const sunkShips = (sea: Sea) => sea.fleet.filter((p) => isSunk(sea, p));

export const allSunk = (sea: Sea) => sea.fleet.every((p) => isSunk(sea, p));

/** Fires at (r, c). Throws if the cell was already targeted. */
export const fire = (sea: Sea, r: number, c: number): ShotResult => {
	if (!inBounds(r, c)) throw new Error(`Shot out of bounds: ${r},${c}`);
	if (sea.shots[r][c] !== null) throw new Error(`Already fired at ${coord(r, c)}`);

	const ship = shipAt(sea.fleet, r, c);
	const mark: Mark = ship ? "hit" : "miss";
	const shots = sea.shots.map((row) => row.slice());
	shots[r][c] = mark;
	const next: Sea = { fleet: sea.fleet, shots };
	return { sea: next, mark, sunk: ship && isSunk(next, ship) ? ship.id : null };
};

// ---------- CPU ----------

export type CpuLevel = "easy" | "hard";

/** What a shooter legitimately knows about an enemy sea: its shot marks and the ships already sunk. */
export type Intel = Readonly<{
	shots: ReadonlyArray<ReadonlyArray<Mark | null>>;
	sunkCells: ReadonlySet<string>;
	remaining: number[];
}>;

const key = (r: number, c: number) => `${r},${c}`;

export const intelOf = (sea: Sea): Intel => {
	const sunk = sunkShips(sea);
	return {
		shots: sea.shots,
		sunkCells: new Set(sunk.flatMap((p) => placementCells(p).map(([r, c]) => key(r, c)))),
		remaining: sea.fleet.filter((p) => !sunk.includes(p)).map((p) => shipById(p.id).length)
	};
};

const openCells = (intel: Intel): Cell[] => {
	const out: Cell[] = [];
	for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) if (intel.shots[r][c] === null) out.push([r, c]);
	return out;
};

const pick = <T>(items: T[], rand: () => number): T => items[Math.floor(rand() * items.length)];

const NEIGHBOURS: Cell[] = [[-1, 0], [1, 0], [0, -1], [0, 1]];

/** Hits that belong to ships not yet sunk. */
const liveHits = (intel: Intel): Cell[] => {
	const out: Cell[] = [];
	for (let r = 0; r < SIZE; r++)
		for (let c = 0; c < SIZE; c++) if (intel.shots[r][c] === "hit" && !intel.sunkCells.has(key(r, c))) out.push([r, c]);
	return out;
};

/**
 * Easy fires at random, but follows up a fresh hit about half the time.
 * Hard scores every cell by how many ways the remaining ships could cover it; with live hits on the board
 * it only counts placements through those hits, weighted toward ones that line several up.
 */
export const cpuTarget = (intel: Intel, level: CpuLevel = "hard", rand: () => number = Math.random): Cell | null => {
	const open = openCells(intel);
	if (!open.length) return null;
	const hits = liveHits(intel);

	if (level === "easy") {
		if (hits.length && rand() < 0.5) {
			const follow = hits.flatMap(([r, c]) =>
				NEIGHBOURS.map(([dr, dc]) => [r + dr, c + dc] as Cell).filter(
					([nr, nc]) => inBounds(nr, nc) && intel.shots[nr][nc] === null
				)
			);
			if (follow.length) return pick(follow, rand);
		}
		return pick(open, rand);
	}

	const score = Array.from({ length: SIZE }, () => Array<number>(SIZE).fill(0));
	const targeting = hits.length > 0;
	for (const length of intel.remaining) {
		for (const o of ["h", "v"] as const) {
			for (let r = 0; r < SIZE; r++) {
				for (let c = 0; c < SIZE; c++) {
					const cells = cellsOf({ r, c, o }, length);
					let covered = 0;
					let blocked = false;
					for (const [cr, cc] of cells) {
						if (!inBounds(cr, cc) || intel.shots[cr][cc] === "miss" || intel.sunkCells.has(key(cr, cc))) {
							blocked = true;
							break;
						}
						if (intel.shots[cr][cc] === "hit") covered++;
					}
					if (blocked || (targeting && covered === 0)) continue;
					const weight = targeting ? covered * covered : 1;
					for (const [cr, cc] of cells) if (intel.shots[cr][cc] === null) score[cr][cc] += weight;
				}
			}
		}
	}

	let best: Cell[] = [];
	let top = 0;
	for (const [r, c] of open) {
		if (score[r][c] > top) {
			top = score[r][c];
			best = [[r, c]];
		} else if (score[r][c] === top && top > 0) best.push([r, c]);
	}
	return best.length ? pick(best, rand) : pick(open, rand);
};
