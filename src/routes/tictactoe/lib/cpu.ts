import { Move, opponentOf, type Board } from "./util"

export type CpuLevel = "easy" | "hard"
type Mark = Move.X | Move.O
type Spot = [r: number, c: number]

const LINES: ReadonlyArray<ReadonlyArray<Spot>> = [
	[[0, 0], [0, 1], [0, 2]],
	[[1, 0], [1, 1], [1, 2]],
	[[2, 0], [2, 1], [2, 2]],
	[[0, 0], [1, 0], [2, 0]],
	[[0, 1], [1, 1], [2, 1]],
	[[0, 2], [1, 2], [2, 2]],
	[[0, 0], [1, 1], [2, 2]],
	[[0, 2], [1, 1], [2, 0]]
]

const winnerOf = (b: Board): Mark | null => {
	for (const [[ar, ac], [br, bc], [cr, cc]] of LINES) {
		const first = b[ar][ac]
		if (first !== Move.Empty && first === b[br][bc] && first === b[cr][cc]) return first
	}
	return null
}

const openSpots = (b: Board): Spot[] => {
	const out: Spot[] = []
	for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) if (b[r][c] === Move.Empty) out.push([r, c])
	return out
}

const play = (b: Board, [r, c]: Spot, mark: Mark): Board =>
	b.map((row, i) => (i === r ? row.map((cell, j) => (j === c ? mark : cell)) : row))

const pick = <T>(items: T[], rand: () => number): T => items[Math.floor(rand() * items.length)]

/** Spots where `mark` would complete a line right away. */
const winningSpots = (b: Board, mark: Mark) => openSpots(b).filter((spot) => winnerOf(play(b, spot, mark)) === mark)

/** Scores by position: who moves next and how deep the game is both follow from the board. */
const memo = new Map<string, number>()

/** Minimax score from `me`'s side: quicker wins and slower losses score further from zero. */
const score = (b: Board, me: Mark, toMove: Mark): number => {
	const key = `${me}${b.flat().map((cell) => cell || "-").join("")}`
	const known = memo.get(key)
	if (known !== undefined) return known

	let result: number
	const w = winnerOf(b)
	const open = openSpots(b)
	const filled = 9 - open.length
	if (w) result = w === me ? 10 - filled : filled - 10
	else if (!open.length) result = 0
	else {
		const scores = open.map((spot) => score(play(b, spot, toMove), me, opponentOf(toMove)))
		result = toMove === me ? Math.max(...scores) : Math.min(...scores)
	}
	memo.set(key, result)
	return result
}

/**
 * The CPU's next square, or null if the board is full or already won.
 * Hard never loses. Easy always takes a win, blocks about half the time and otherwise plays anywhere.
 */
export const cpuMove = (b: Board, me: Mark, level: CpuLevel = "hard", rand: () => number = Math.random): Spot | null => {
	const open = openSpots(b)
	if (!open.length || winnerOf(b)) return null

	if (level === "easy") {
		const wins = winningSpots(b, me)
		if (wins.length) return pick(wins, rand)
		const blocks = winningSpots(b, opponentOf(me))
		if (blocks.length && rand() < 0.5) return pick(blocks, rand)
		return pick(open, rand)
	}

	let best: Spot[] = []
	let top = -Infinity
	for (const spot of open) {
		const s = score(play(b, spot, me), me, opponentOf(me))
		if (s > top) {
			top = s
			best = [spot]
		} else if (s === top) best.push(spot)
	}
	return pick(best, rand)
}

export type Outlook = "win" | "draw" | "loss"

/** For each open square: how the game ends for `mover` if they take it and both sides then play perfectly. */
export const outlooks = (b: Board, mover: Mark): Map<string, Outlook> => {
	const out = new Map<string, Outlook>()
	if (winnerOf(b)) return out
	for (const spot of openSpots(b)) {
		const s = score(play(b, spot, mover), mover, opponentOf(mover))
		out.set(`${spot[0]}:${spot[1]}`, s > 0 ? "win" : s < 0 ? "loss" : "draw")
	}
	return out
}
