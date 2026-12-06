/**
 * Dots & Boxes rules and CPU opponent. Pure functions over an immutable board.
 *
 * A board of `size` × `size` boxes has (size + 1)² dots. Horizontal line `h[r][c]` joins dot (r, c) to
 * (r, c + 1); vertical line `v[r][c]` joins dot (r, c) to (r + 1, c). Each cell holds the player who drew it.
 */

export type Player = 0 | 1;
export type LineKind = "h" | "v";
export type Line = Readonly<{ kind: LineKind; r: number; c: number }>;
export type BoxPos = readonly [r: number, c: number];

export type Board = Readonly<{
	size: number;
	h: ReadonlyArray<ReadonlyArray<Player | null>>;
	v: ReadonlyArray<ReadonlyArray<Player | null>>;
	boxes: ReadonlyArray<ReadonlyArray<Player | null>>;
}>;

export const BOARD_SIZES = [3, 4, 5] as const;
export type BoardSize = (typeof BOARD_SIZES)[number];

const grid = <T>(rows: number, cols: number, value: T): T[][] =>
	Array.from({ length: rows }, () => Array.from({ length: cols }, () => value));

export const newBoard = (size: number): Board => ({
	size,
	h: grid<Player | null>(size + 1, size, null),
	v: grid<Player | null>(size, size + 1, null),
	boxes: grid<Player | null>(size, size, null)
});

export const lineKey = (l: Line) => `${l.kind}${l.r}-${l.c}`;

export const lineOwner = (b: Board, l: Line): Player | null => (l.kind === "h" ? b.h[l.r][l.c] : b.v[l.r][l.c]);

export const isDrawn = (b: Board, l: Line) => lineOwner(b, l) !== null;

export const allLines = (size: number): Line[] => {
	const out: Line[] = [];
	for (let r = 0; r <= size; r++) for (let c = 0; c < size; c++) out.push({ kind: "h", r, c });
	for (let r = 0; r < size; r++) for (let c = 0; c <= size; c++) out.push({ kind: "v", r, c });
	return out;
};

export const openLines = (b: Board): Line[] => allLines(b.size).filter((l) => !isDrawn(b, l));

/** The one or two boxes a line borders. */
export const boxesOf = (size: number, l: Line): BoxPos[] => {
	const out: BoxPos[] = [];
	if (l.kind === "h") {
		if (l.r > 0) out.push([l.r - 1, l.c]);
		if (l.r < size) out.push([l.r, l.c]);
	} else {
		if (l.c > 0) out.push([l.r, l.c - 1]);
		if (l.c < size) out.push([l.r, l.c]);
	}
	return out;
};

export const sidesDrawn = (b: Board, r: number, c: number): number =>
	(b.h[r][c] !== null ? 1 : 0) +
	(b.h[r + 1][c] !== null ? 1 : 0) +
	(b.v[r][c] !== null ? 1 : 0) +
	(b.v[r][c + 1] !== null ? 1 : 0);

export type MoveResult = Readonly<{ board: Board; completed: BoxPos[] }>;

/** Draws a line for `player`; boxes it closes go to that player. Throws if the line is already drawn. */
export const drawLine = (b: Board, l: Line, player: Player): MoveResult => {
	if (isDrawn(b, l)) throw new Error(`Line ${lineKey(l)} is already drawn`);

	const h = b.h.map((row) => row.slice());
	const v = b.v.map((row) => row.slice());
	if (l.kind === "h") h[l.r][l.c] = player;
	else v[l.r][l.c] = player;

	const boxes = b.boxes.map((row) => row.slice());
	const next: Board = { size: b.size, h, v, boxes };
	const completed: BoxPos[] = [];
	for (const [r, c] of boxesOf(b.size, l)) {
		if (sidesDrawn(next, r, c) === 4) {
			boxes[r][c] = player;
			completed.push([r, c]);
		}
	}
	return { board: next, completed };
};

export const scores = (b: Board): [number, number] => {
	let a = 0;
	let z = 0;
	for (const row of b.boxes) for (const owner of row) if (owner === 0) a++;
	else if (owner === 1) z++;
	return [a, z];
};

export const isOver = (b: Board) => b.boxes.every((row) => row.every((owner) => owner !== null));

// ---------- CPU ----------

const pick = <T>(items: T[], rand: () => number): T => items[Math.floor(rand() * items.length)];

/** How many boxes this line would close right now. */
const closes = (b: Board, l: Line) => boxesOf(b.size, l).filter(([r, c]) => sidesDrawn(b, r, c) === 3).length;

/** True if the line leaves no box with three sides for the opponent to take. */
const isSafe = (b: Board, l: Line) => boxesOf(b.size, l).every(([r, c]) => sidesDrawn(b, r, c) < 2);

/** Boxes the opponent collects by greedily closing boxes after `l` is drawn (the chain this move gives away). */
const giveaway = (b: Board, l: Line, me: Player): number => {
	const them: Player = me === 0 ? 1 : 0;
	let board = drawLine(b, l, me).board;
	let taken = 0;
	for (;;) {
		const next = openLines(board).find((x) => closes(board, x) > 0);
		if (!next) return taken;
		const res = drawLine(board, next, them);
		taken += res.completed.length;
		board = res.board;
	}
};

export type CpuLevel = "easy" | "hard";

/**
 * Both levels close any box they can (two at once first). Easy then plays any line; hard plays a line that
 * hands nothing over, otherwise sacrifices the smallest chain.
 */
export const cpuMove = (b: Board, me: Player, level: CpuLevel = "hard", rand: () => number = Math.random): Line | null => {
	const open = openLines(b);
	if (!open.length) return null;

	const closing = open.filter((l) => closes(b, l) > 0);
	if (closing.length) {
		const doubles = closing.filter((l) => closes(b, l) === 2);
		return pick(doubles.length ? doubles : closing, rand);
	}

	if (level === "easy") return pick(open, rand);

	const safe = open.filter((l) => isSafe(b, l));
	if (safe.length) return pick(safe, rand);

	let best: Line[] = [];
	let fewest = Infinity;
	for (const l of open) {
		const cost = giveaway(b, l, me);
		if (cost < fewest) {
			fewest = cost;
			best = [l];
		} else if (cost === fewest) best.push(l);
	}
	return pick(best, rand);
};

/** What drawing a line does for the player who draws it: closes boxes, is safe, or hands over `boxes`. */
export type LineOutlook = Readonly<{ kind: "scores" | "safe" | "gives"; boxes: number }>;

export const lineOutlook = (b: Board, l: Line, me: Player): LineOutlook => {
	const closed = closes(b, l);
	if (closed) return { kind: "scores", boxes: closed };
	if (isSafe(b, l)) return { kind: "safe", boxes: 0 };
	return { kind: "gives", boxes: giveaway(b, l, me) };
};
