/**
 * Checkers (American rules) on the dark squares of an 8 × 8 board. Side 0 starts on rows 5–7 and moves up
 * the board (toward row 0) and moves first; side 1 starts on rows 0–2 and moves down. Pieces move one square
 * diagonally forward; kings move either way. Jumping an enemy piece captures it, and a piece that can keep
 * jumping must. If any capture is possible, you must capture. A piece reaching the far row is crowned, which
 * ends its move. You lose when you have no move left. Eighty turns in a row with no capture and no plain
 * piece moving is a draw.
 *
 * Self-contained and pure: the arcade worker's `checkers` rooms run a copy of this file.
 */

export const SIZE = 8
export const QUIET_LIMIT = 80
export type Side = 0 | 1
export type Square = readonly [number, number]
/** A piece. `id` stays with it for the whole game, so a screen can follow it from square to square. */
export type Piece = { id: number; side: Side; king: boolean }
export type Cell = Piece | null
export type Board = ReadonlyArray<ReadonlyArray<Cell>>

/** A move: the squares the piece visits, from start to finish, and the squares of the pieces it takes. */
export type Move = { path: Square[]; captures: Square[] }

export type CheckersState = {
	board: Cell[][]
	turn: Side
	last: {
		side: Side
		path: Square[]
		captures: Square[]
		crowned: boolean
	} | null
	winner: Side | "draw" | null
	/** Turns since the last capture or plain-piece move. */
	quiet: number
	moves: number
}

export const other = (s: Side): Side => (s === 0 ? 1 : 0)
export const isDark = (r: number, c: number) => (r + c) % 2 === 1
const inside = (r: number, c: number) => r >= 0 && r < SIZE && c >= 0 && c < SIZE

export const newCheckers = (): CheckersState => {
	const board: Cell[][] = Array.from({ length: SIZE }, () => Array<Cell>(SIZE).fill(null))
	let id = 0
	for (let r = 0; r < SIZE; r++)
		for (let c = 0; c < SIZE; c++) {
			if (!isDark(r, c)) continue
			if (r <= 2) board[r]![c] = { id: id++, side: 1, king: false }
			else if (r >= 5) board[r]![c] = { id: id++, side: 0, king: false }
		}
	return { board, turn: 0, last: null, winner: null, quiet: 0, moves: 0 }
}

const forward = (side: Side) => (side === 0 ? -1 : 1)
const crownRow = (side: Side) => (side === 0 ? 0 : SIZE - 1)
const dirsFor = (p: Piece): Square[] =>
	p.king
		? [
				[-1, -1],
				[-1, 1],
				[1, -1],
				[1, 1]
			]
		: [
				[forward(p.side), -1],
				[forward(p.side), 1]
			]

/** Every jump sequence the piece at `from` can make, followed to its end. */
const jumpsFrom = (b: Board, from: Square): Move[] => {
	const piece = b[from[0]]![from[1]]!
	const out: Move[] = []
	const walk = (at: Square, path: Square[], captures: Square[]) => {
		let extended = false
		// A man that reaches the far row is crowned and stops there.
		if (!piece.king && at[0] === crownRow(piece.side) && captures.length) {
			out.push({ path, captures })
			return
		}
		for (const [dr, dc] of dirsFor(piece)) {
			const mid: Square = [at[0] + dr, at[1] + dc]
			const land: Square = [at[0] + dr * 2, at[1] + dc * 2]
			if (!inside(land[0], land[1])) continue
			const victim = b[mid[0]]![mid[1]]
			if (!victim || victim.side === piece.side) continue
			if (captures.some(([r, c]) => r === mid[0] && c === mid[1])) continue
			const landing = b[land[0]]![land[1]]
			// The jumping piece has left its start square, so it may land there again.
			if (landing && !(land[0] === from[0] && land[1] === from[1])) continue
			extended = true
			walk(land, [...path, land], [...captures, mid])
		}
		if (!extended && captures.length) out.push({ path, captures })
	}
	walk(from, [from], [])
	return out
}

export const legalMoves = (b: Board, side: Side): Move[] => {
	const jumps: Move[] = []
	const steps: Move[] = []
	for (let r = 0; r < SIZE; r++)
		for (let c = 0; c < SIZE; c++) {
			const p = b[r]![c]
			if (!p || p.side !== side) continue
			jumps.push(...jumpsFrom(b, [r, c]))
			if (jumps.length) continue
			for (const [dr, dc] of dirsFor(p)) {
				const rr = r + dr
				const cc = c + dc
				if (inside(rr, cc) && !b[rr]![cc])
					steps.push({
						path: [
							[r, c],
							[rr, cc]
						],
						captures: []
					})
			}
		}
	return jumps.length ? jumps : steps
}

const samePath = (a: readonly Square[], z: readonly Square[]) => a.length === z.length && a.every(([r, c], i) => r === z[i]![0] && c === z[i]![1])

/** The board after `move` (assumed legal), and whether the piece was crowned. */
export const applyMove = (b: Board, move: Move): { board: Cell[][]; crowned: boolean } => {
	const board = b.map((row) => row.slice())
	const [fr, fc] = move.path[0]!
	const [tr, tc] = move.path.at(-1)!
	const piece = board[fr]![fc]!
	board[fr]![fc] = null
	for (const [r, c] of move.captures) board[r]![c] = null
	const crowned = !piece.king && tr === crownRow(piece.side)
	board[tr]![tc] = crowned ? { ...piece, king: true } : piece
	return { board, crowned }
}

export type Result = { ok: true; state: CheckersState } | { ok: false; error: string }

export const play = (s: CheckersState, side: Side, path: readonly Square[]): Result => {
	if (s.winner !== null) return { ok: false, error: "The game is over" }
	if (s.turn !== side) return { ok: false, error: "It's not your turn" }
	const move = legalMoves(s.board, side).find((m) => samePath(m.path, path))
	if (!move) return { ok: false, error: "That move isn't allowed" }
	const mover = s.board[move.path[0]![0]]![move.path[0]![1]]!
	const { board, crowned } = applyMove(s.board, move)
	const quiet = move.captures.length || !mover.king ? 0 : s.quiet + 1
	const next = other(side)
	const winner = !legalMoves(board, next).length ? side : quiet >= QUIET_LIMIT ? "draw" : null
	return {
		ok: true,
		state: {
			board,
			turn: next,
			last: { side, path: move.path, captures: move.captures, crowned },
			winner,
			quiet,
			moves: s.moves + 1
		}
	}
}

/** Gives the game up: the other side wins. */
export const resign = (s: CheckersState, side: Side): CheckersState | null => (s.winner !== null ? null : { ...s, winner: other(side) })

export const pieceCount = (b: Board, side: Side) => b.flat().filter((p) => p?.side === side).length
