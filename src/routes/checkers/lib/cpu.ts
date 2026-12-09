import { SIZE, applyMove, legalMoves, other, type Board, type Move, type Side } from "./game"

export type CpuLevel = "easy" | "hard"

/** Material (kings count more), a push toward crowning, and a bonus for holding the back row. */
const score = (b: Board, side: Side) => {
	let v = 0
	for (let r = 0; r < SIZE; r++)
		for (let c = 0; c < SIZE; c++) {
			const p = b[r]![c]
			if (!p) continue
			let w = p.king ? 175 : 100
			if (!p.king) {
				const advance = p.side === 0 ? SIZE - 1 - r : r
				w += advance * 4
				if ((p.side === 0 && r === SIZE - 1) || (p.side === 1 && r === 0)) w += 12
			}
			// Centre squares are worth a little more than the edges.
			if (c >= 2 && c <= 5 && r >= 2 && r <= 5) w += 6
			v += p.side === side ? w : -w
		}
	return v
}

const search = (b: Board, side: Side, depth: number, alpha: number, beta: number): number => {
	const moves = legalMoves(b, side)
	if (!moves.length) return -100000 - depth
	// Keep looking while captures are on the board, so a trade isn't cut off halfway.
	if (depth <= 0 && !moves[0]!.captures.length) return score(b, side)
	if (depth < -6) return score(b, side)
	let best = -Infinity
	for (const m of moves) {
		const v = -search(applyMove(b, m).board, other(side), depth - 1, -beta, -alpha)
		if (v > best) best = v
		if (v > alpha) alpha = v
		if (alpha >= beta) break
	}
	return best
}

/** The CPU's move. Easy looks two turns ahead and is sloppy; hard looks six. */
export const cpuMove = (b: Board, side: Side, level: CpuLevel, random: () => number = Math.random): Move | null => {
	const moves = legalMoves(b, side)
	if (!moves.length) return null
	if (moves.length === 1) return moves[0]!
	const depth = level === "hard" ? 6 : 1
	let best = moves[0]!
	let bestValue = -Infinity
	for (const m of moves) {
		const v = -search(applyMove(b, m).board, other(side), depth, -Infinity, Infinity) + (level === "easy" ? random() * 90 : random())
		if (v > bestValue) {
			bestValue = v
			best = m
		}
	}
	return best
}
