import { SIZE, flipsFor, legalMoves, other, type Board, type Cell, type Side, type Square } from "./game"

export type CpuLevel = "easy" | "hard"

/**
 * Square values: corners are gold, the squares next to them hand corners away, edges are good.
 * Mirrored into every quarter of the board.
 */
// prettier-ignore
const WEIGHTS = [
	[120, -20, 20,  5,  5, 20, -20, 120],
	[-20, -40, -5, -5, -5, -5, -40, -20],
	[ 20,  -5, 15,  3,  3, 15,  -5,  20],
	[  5,  -5,  3,  3,  3,  3,  -5,   5],
	[  5,  -5,  3,  3,  3,  3,  -5,   5],
	[ 20,  -5, 15,  3,  3, 15,  -5,  20],
	[-20, -40, -5, -5, -5, -5, -40, -20],
	[120, -20, 20,  5,  5, 20, -20, 120]
]

const apply = (b: Board, side: Side, [r, c]: Square): Cell[][] => {
	const next = b.map((row) => row.slice())
	next[r]![c] = side
	for (const [rr, cc] of flipsFor(b, side, r, c)) next[rr]![cc] = side
	return next
}

/** How good `b` is for `side`: square values, plus room to move, plus the raw count late on. */
const score = (b: Board, side: Side) => {
	let pos = 0
	let mine = 0
	let theirs = 0
	for (let r = 0; r < SIZE; r++)
		for (let c = 0; c < SIZE; c++) {
			const cell = b[r]![c]
			if (cell === side) {
				pos += WEIGHTS[r]![c]!
				mine++
			} else if (cell !== null) {
				pos -= WEIGHTS[r]![c]!
				theirs++
			}
		}
	const empty = SIZE * SIZE - mine - theirs
	const mobility = legalMoves(b, side).length - legalMoves(b, other(side)).length
	return pos + mobility * 8 + (empty < 14 ? (mine - theirs) * 12 : 0)
}

const search = (b: Board, side: Side, depth: number, alpha: number, beta: number, passed: boolean): number => {
	const moves = legalMoves(b, side)
	if (!moves.length) {
		if (passed) {
			// Game over: a win is worth more than any position.
			let d = 0
			for (const row of b) for (const cell of row) d += cell === side ? 1 : cell === null ? 0 : -1
			return d > 0 ? 10000 + d : d < 0 ? -10000 + d : 0
		}
		return -search(b, other(side), depth, -beta, -alpha, true)
	}
	if (depth === 0) return score(b, side)
	let best = -Infinity
	for (const m of moves) {
		const v = -search(apply(b, side, m), other(side), depth - 1, -beta, -alpha, false)
		if (v > best) best = v
		if (v > alpha) alpha = v
		if (alpha >= beta) break
	}
	return best
}

/** The CPU's square. Easy looks one move ahead with some slack; hard searches five. */
export const cpuMove = (b: Board, side: Side, level: CpuLevel, random: () => number = Math.random): Square | null => {
	const moves = legalMoves(b, side)
	if (!moves.length) return null
	const depth = level === "hard" ? 4 : 0
	let best: Square = moves[0]!
	let bestValue = -Infinity
	// Corners first, so pruning bites sooner.
	const ordered = [...moves].sort((a, z) => WEIGHTS[z[0]]![z[1]]! - WEIGHTS[a[0]]![a[1]]!)
	for (const m of ordered) {
		const v = -search(apply(b, side, m), other(side), depth, -Infinity, Infinity, false) + (level === "easy" ? random() * 60 : random())
		if (v > bestValue) {
			bestValue = v
			best = m
		}
	}
	return best
}
