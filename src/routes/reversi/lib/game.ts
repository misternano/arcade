/**
 * Reversi on an 8 × 8 board. Side 0 (dark) moves first. A move places a disc so that it traps one or more
 * straight lines of the other side's discs between it and another of yours; every trapped disc flips. A
 * player with no such move passes; when neither can move the game ends and the most discs wins.
 *
 * Self-contained and pure: the arcade worker's `reversi` rooms run a copy of this file.
 */

export const SIZE = 8
export type Side = 0 | 1
export type Cell = Side | null
export type Board = ReadonlyArray<ReadonlyArray<Cell>>
export type Square = readonly [number, number]

export type ReversiState = {
	board: Cell[][]
	turn: Side
	/** The last move: where the disc went (null for a pass) and the discs it flipped. */
	last: { side: Side; at: Square | null; flipped: Square[] } | null
	/** Side 0's and side 1's disc counts. */
	counts: [number, number]
	winner: Side | "draw" | null
	moves: number
}

export const other = (s: Side): Side => (s === 0 ? 1 : 0)

const DIRS: ReadonlyArray<Square> = [
	[-1, -1],
	[-1, 0],
	[-1, 1],
	[0, -1],
	[0, 1],
	[1, -1],
	[1, 0],
	[1, 1]
]

const inside = (r: number, c: number) => r >= 0 && r < SIZE && c >= 0 && c < SIZE

export const newReversi = (): ReversiState => {
	const board: Cell[][] = Array.from({ length: SIZE }, () => Array<Cell>(SIZE).fill(null))
	board[3]![3] = 1
	board[4]![4] = 1
	board[3]![4] = 0
	board[4]![3] = 0
	return { board, turn: 0, last: null, counts: [2, 2], winner: null, moves: 0 }
}

/** The discs a disc of `side` at (r, c) would flip; empty if the move isn't allowed. */
export const flipsFor = (b: Board, side: Side, r: number, c: number): Square[] => {
	if (!inside(r, c) || b[r]![c] !== null) return []
	const out: Square[] = []
	for (const [dr, dc] of DIRS) {
		const line: Square[] = []
		let rr = r + dr
		let cc = c + dc
		while (inside(rr, cc) && b[rr]![cc] === other(side)) {
			line.push([rr, cc])
			rr += dr
			cc += dc
		}
		if (line.length && inside(rr, cc) && b[rr]![cc] === side) out.push(...line)
	}
	return out
}

export const legalMoves = (b: Board, side: Side): Square[] => {
	const out: Square[] = []
	for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) if (flipsFor(b, side, r, c).length) out.push([r, c])
	return out
}

const count = (b: Board): [number, number] => {
	let a = 0
	let z = 0
	for (const row of b)
		for (const cell of row) {
			if (cell === 0) a++
			else if (cell === 1) z++
		}
	return [a, z]
}

/** Moves on to whoever can play next, or ends the game. A side with no move is passed over. */
const advance = (s: ReversiState, mover: Side): ReversiState => {
	const next = other(mover)
	if (legalMoves(s.board, next).length) return { ...s, turn: next }
	if (legalMoves(s.board, mover).length) return { ...s, turn: mover }
	const [a, z] = s.counts
	return { ...s, winner: a === z ? "draw" : a > z ? 0 : 1 }
}

export type Result = { ok: true; state: ReversiState } | { ok: false; error: string }

export const play = (s: ReversiState, side: Side, r: number, c: number): Result => {
	if (s.winner !== null) return { ok: false, error: "The game is over" }
	if (s.turn !== side) return { ok: false, error: "It's not your turn" }
	const flipped = flipsFor(s.board, side, r, c)
	if (!flipped.length) return { ok: false, error: "That square doesn't flip anything" }
	const board = s.board.map((row) => row.slice())
	board[r]![c] = side
	for (const [rr, cc] of flipped) board[rr]![cc] = side
	return {
		ok: true,
		state: advance(
			{
				...s,
				board,
				counts: count(board),
				last: { side, at: [r, c], flipped },
				moves: s.moves + 1
			},
			side
		)
	}
}

/** Gives the game up: the other side wins. */
export const resign = (s: ReversiState, side: Side): ReversiState | null => (s.winner !== null ? null : { ...s, winner: other(side) })
