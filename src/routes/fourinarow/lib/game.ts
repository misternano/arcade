/**
 * Four in a Row: two players drop discs into a 7 × 6 rack; a disc falls to the lowest empty slot of its
 * column. Four of yours in a line (across, down or diagonal) wins; a full rack is a draw. Row 0 is the top.
 * The arcade worker's `fourinarow` rooms play by the same rules.
 */

export const COLS = 7
export const ROWS = 6
export type Player = 0 | 1
export type Cell = Player | null
export type Board = ReadonlyArray<ReadonlyArray<Cell>>
export type CpuLevel = "easy" | "hard"

export const other = (p: Player): Player => (p === 0 ? 1 : 0)

export const emptyBoard = (): Cell[][] => Array.from({ length: ROWS }, () => Array<Cell>(COLS).fill(null))

/** The row a disc dropped in column `c` lands on, or -1 if the column is full. */
export const landingRow = (b: Board, c: number) => {
	for (let r = ROWS - 1; r >= 0; r--) if (b[r]![c] === null) return r
	return -1
}

export const isFull = (b: Board) => b[0]!.every((cell) => cell !== null)

/** Drops a disc; null if the column is full or out of range. */
export const drop = (b: Board, c: number, p: Player): { board: Cell[][]; row: number } | null => {
	if (c < 0 || c >= COLS) return null
	const row = landingRow(b, c)
	if (row < 0) return null
	const board = b.map((r) => r.slice())
	board[row]![c] = p
	return { board, row }
}

const DIRS: ReadonlyArray<readonly [number, number]> = [
	[0, 1],
	[1, 0],
	[1, 1],
	[1, -1]
]

/** The winning line through (r, c), four or more cells, if the disc there makes one. */
export const lineThrough = (b: Board, r: number, c: number): [number, number][] | null => {
	const p = b[r]?.[c]
	if (p === null || p === undefined) return null
	for (const [dr, dc] of DIRS) {
		const cells: [number, number][] = [[r, c]]
		for (const sign of [1, -1]) {
			let rr = r + dr * sign
			let cc = c + dc * sign
			while (b[rr]?.[cc] === p) {
				cells.push([rr, cc])
				rr += dr * sign
				cc += dc * sign
			}
		}
		if (cells.length >= 4) return cells.sort((a, z) => a[1] - z[1] || a[0] - z[0])
	}
	return null
}

/** The first winning line anywhere on the board, and whose it is. */
export const findWin = (b: Board): { player: Player; cells: [number, number][] } | null => {
	for (let r = 0; r < ROWS; r++)
		for (let c = 0; c < COLS; c++) {
			const cells = lineThrough(b, r, c)
			if (cells) return { player: b[r]![c] as Player, cells }
		}
	return null
}

export const discCount = (b: Board) => b.reduce((n, row) => n + row.filter((x) => x !== null).length, 0)

// ---------- CPU ----------

const ORDER = [3, 2, 4, 1, 5, 0, 6]
const WIN = 1_000_000

/** Scores every run of four cells for `p`: more of yours and none of theirs is better. */
const evaluate = (b: Cell[][], p: Player) => {
	const q = other(p)
	let score = 0
	for (let r = 0; r < ROWS; r++) if (b[r]![3] === p) score += 4
	for (const [dr, dc] of DIRS)
		for (let r = 0; r < ROWS; r++)
			for (let c = 0; c < COLS; c++) {
				const er = r + dr * 3
				const ec = c + dc * 3
				if (er < 0 || er >= ROWS || ec < 0 || ec >= COLS) continue
				let mine = 0
				let theirs = 0
				for (let i = 0; i < 4; i++) {
					const v = b[r + dr * i]![c + dc * i]
					if (v === p) mine++
					else if (v === q) theirs++
				}
				if (mine && theirs) continue
				if (mine === 3) score += 40
				else if (mine === 2) score += 6
				if (theirs === 3) score -= 48
				else if (theirs === 2) score -= 6
			}
	return score
}

/** Negamax with alpha-beta pruning; the board is changed in place and put back. */
const search = (b: Cell[][], p: Player, depth: number, alpha: number, beta: number, ply: number): number => {
	let any = false
	for (const c of ORDER) {
		const r = landingRow(b, c)
		if (r < 0) continue
		any = true
		b[r]![c] = p
		const won = lineThrough(b, r, c) !== null
		b[r]![c] = null
		if (won) return WIN - ply
	}
	if (!any) return 0
	if (depth === 0) return evaluate(b, p)
	let best = -Infinity
	for (const c of ORDER) {
		const r = landingRow(b, c)
		if (r < 0) continue
		b[r]![c] = p
		const v = -search(b, other(p), depth - 1, -beta, -alpha, ply + 1)
		b[r]![c] = null
		if (v > best) best = v
		if (v > alpha) alpha = v
		if (alpha >= beta) break
	}
	return best
}

/**
 * The CPU's column. Easy looks two moves ahead and sometimes slips; hard looks seven ahead and never
 * misses a win or a block.
 */
export const cpuMove = (board: Board, p: Player, level: CpuLevel, random = Math.random): number => {
	const b = board.map((r) => r.slice())
	const open = ORDER.filter((c) => landingRow(b, c) >= 0)
	if (!open.length) return -1
	const depth = level === "hard" ? 7 : 2
	let scored: { c: number; v: number }[] = []
	for (const c of open) {
		const r = landingRow(b, c)
		b[r]![c] = p
		const v = lineThrough(b, r, c) ? WIN : -search(b, other(p), depth - 1, -Infinity, Infinity, 1)
		b[r]![c] = null
		scored.push({ c, v })
	}
	scored = scored.sort((a, z) => z.v - a.v)
	const best = scored[0]!
	if (level === "easy" && best.v < WIN - 10 && random() < 0.3) return open[Math.floor(random() * open.length)]!
	// Among equally good columns, pick at random so games differ.
	const ties = scored.filter((s) => s.v === best.v)
	return ties[Math.floor(random() * ties.length)]!.c
}
