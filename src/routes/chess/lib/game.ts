/**
 * Chess with the full rules: castling, en passant, promotion, check, checkmate and stalemate, and draws by
 * the fifty-move rule, threefold repetition and too little material to mate. Row 0 is Black's back rank (rank
 * 8); side 0 is White, at the bottom, and moves first.
 *
 * Self-contained and pure: the arcade worker's `chess` rooms run a copy of this file.
 */

export const SIZE = 8
export type Side = 0 | 1
export type Kind = "p" | "n" | "b" | "r" | "q" | "k"
export type Square = readonly [number, number]
/** A piece. `id` stays with it all game, so a screen can follow it; `moved` matters for castling. */
export type Piece = { id: number; side: Side; kind: Kind; moved: boolean }
export type Cell = Piece | null
export type Board = ReadonlyArray<ReadonlyArray<Cell>>
export type Promotion = "q" | "r" | "b" | "n"

export type Move = {
	from: Square
	to: Square
	promo?: Promotion
	/** The square of the piece taken, when it isn't `to` (en passant). */
	takes?: Square
	/** For castling, the rook's move. */
	rook?: { from: Square; to: Square }
}

export type End = "checkmate" | "stalemate" | "resign" | "fifty" | "repetition" | "material"

export type ChessState = {
	board: Cell[][]
	turn: Side
	/** The square a pawn just skipped over, which an enemy pawn may take into (en passant). */
	ep: Square | null
	/** Half-moves since the last capture or pawn move, for the fifty-move rule. */
	halfmove: number
	/** How often each position has come up, for threefold repetition. */
	seen: Record<string, number>
	last: { side: Side; move: Move; captured: Kind | null; san: string } | null
	check: boolean
	winner: Side | "draw" | null
	end: End | null
	moves: number
}

export const other = (s: Side): Side => (s === 0 ? 1 : 0)
const inside = (r: number, c: number) => r >= 0 && r < SIZE && c >= 0 && c < SIZE
const same = (a: Square, z: Square) => a[0] === z[0] && a[1] === z[1]
const forward = (side: Side) => (side === 0 ? -1 : 1)

const BACK: Kind[] = ["r", "n", "b", "q", "k", "b", "n", "r"]

export const newChess = (): ChessState => {
	const board: Cell[][] = Array.from({ length: SIZE }, () => Array<Cell>(SIZE).fill(null))
	let id = 0
	for (let c = 0; c < SIZE; c++) {
		board[0]![c] = { id: id++, side: 1, kind: BACK[c]!, moved: false }
		board[1]![c] = { id: id++, side: 1, kind: "p", moved: false }
		board[6]![c] = { id: id++, side: 0, kind: "p", moved: false }
		board[7]![c] = { id: id++, side: 0, kind: BACK[c]!, moved: false }
	}
	const s: ChessState = {
		board,
		turn: 0,
		ep: null,
		halfmove: 0,
		seen: {},
		last: null,
		check: false,
		winner: null,
		end: null,
		moves: 0
	}
	s.seen[positionKey(s)] = 1
	return s
}

const KNIGHT: Square[] = [
	[-2, -1],
	[-2, 1],
	[-1, -2],
	[-1, 2],
	[1, -2],
	[1, 2],
	[2, -1],
	[2, 1]
]
const DIAG: Square[] = [
	[-1, -1],
	[-1, 1],
	[1, -1],
	[1, 1]
]
const ORTHO: Square[] = [
	[-1, 0],
	[1, 0],
	[0, -1],
	[0, 1]
]
const ALL = [...DIAG, ...ORTHO]

/** Whether `by` attacks the square (r, c). */
export const attacked = (b: Board, r: number, c: number, by: Side): boolean => {
	// Pawns attack diagonally forward, so look one row back from the square, toward the attacker's side.
	const pr = r - forward(by)
	for (const dc of [-1, 1]) {
		const p = inside(pr, c + dc) ? b[pr]![c + dc] : null
		if (p && p.side === by && p.kind === "p") return true
	}
	for (const [dr, dc] of KNIGHT) {
		const p = inside(r + dr, c + dc) ? b[r + dr]![c + dc] : null
		if (p && p.side === by && p.kind === "n") return true
	}
	for (const [dr, dc] of ALL) {
		const p = inside(r + dr, c + dc) ? b[r + dr]![c + dc] : null
		if (p && p.side === by && p.kind === "k") return true
	}
	const ray = (dirs: Square[], kinds: Kind[]) => {
		for (const [dr, dc] of dirs) {
			let rr = r + dr
			let cc = c + dc
			while (inside(rr, cc)) {
				const p = b[rr]![cc]
				if (p) {
					if (p.side === by && kinds.includes(p.kind)) return true
					break
				}
				rr += dr
				cc += dc
			}
		}
		return false
	}
	return ray(DIAG, ["b", "q"]) || ray(ORTHO, ["r", "q"])
}

export const kingSquare = (b: Board, side: Side): Square | null => {
	for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) if (b[r]![c]?.kind === "k" && b[r]![c]!.side === side) return [r, c]
	return null
}

export const inCheck = (b: Board, side: Side) => {
	const k = kingSquare(b, side)
	return k ? attacked(b, k[0], k[1], other(side)) : false
}

/** The board after `m`, which is assumed to be at least pseudo-legal. */
export const applyMove = (b: Board, m: Move): Cell[][] => {
	const board = b.map((row) => row.slice())
	const piece = board[m.from[0]]![m.from[1]]!
	board[m.from[0]]![m.from[1]] = null
	if (m.takes) board[m.takes[0]]![m.takes[1]] = null
	board[m.to[0]]![m.to[1]] = {
		...piece,
		kind: m.promo ?? piece.kind,
		moved: true
	}
	if (m.rook) {
		const rook = board[m.rook.from[0]]![m.rook.from[1]]!
		board[m.rook.from[0]]![m.rook.from[1]] = null
		board[m.rook.to[0]]![m.rook.to[1]] = { ...rook, moved: true }
	}
	return board
}

const PROMOS: Promotion[] = ["q", "r", "b", "n"]

/** Every move that follows the pieces' rules, before checking it leaves the king safe. */
const pseudoMoves = (s: Pick<ChessState, "board" | "ep">, side: Side): Move[] => {
	const b = s.board
	const out: Move[] = []
	for (let r = 0; r < SIZE; r++)
		for (let c = 0; c < SIZE; c++) {
			const p = b[r]![c]
			if (!p || p.side !== side) continue
			const from: Square = [r, c]
			const add = (to: Square, extra: Partial<Move> = {}) => out.push({ from, to, ...extra })
			const target = (rr: number, cc: number) => (inside(rr, cc) ? b[rr]![cc] : undefined)
			if (p.kind === "p") {
				const f = forward(side)
				const last = side === 0 ? 0 : SIZE - 1
				const push = (to: Square, extra: Partial<Move> = {}) => {
					if (to[0] === last) for (const promo of PROMOS) add(to, { ...extra, promo })
					else add(to, extra)
				}
				if (target(r + f, c) === null) {
					push([r + f, c])
					const start = side === 0 ? 6 : 1
					if (r === start && target(r + 2 * f, c) === null) add([r + 2 * f, c])
				}
				for (const dc of [-1, 1]) {
					const t = target(r + f, c + dc)
					if (t && t.side !== side) push([r + f, c + dc])
					else if (t === null && s.ep && same(s.ep, [r + f, c + dc])) add([r + f, c + dc], { takes: [r, c + dc] })
				}
				continue
			}
			const leaper = (dirs: Square[]) => {
				for (const [dr, dc] of dirs) {
					const t = target(r + dr, c + dc)
					if (t === null || (t && t.side !== side)) add([r + dr, c + dc])
				}
			}
			const slider = (dirs: Square[]) => {
				for (const [dr, dc] of dirs) {
					let rr = r + dr
					let cc = c + dc
					while (inside(rr, cc)) {
						const t = b[rr]![cc]
						if (t && t.side === side) break
						add([rr, cc])
						if (t) break
						rr += dr
						cc += dc
					}
				}
			}
			if (p.kind === "n") leaper(KNIGHT)
			else if (p.kind === "b") slider(DIAG)
			else if (p.kind === "r") slider(ORTHO)
			else if (p.kind === "q") slider(ALL)
			else {
				leaper(ALL)
				// Castling: king and rook unmoved, the squares between empty, and the king not in, through or into check.
				if (!p.moved && !attacked(b, r, c, other(side))) {
					for (const [rookCol, step] of [
						[7, 1],
						[0, -1]
					] as const) {
						const rook = b[r]![rookCol]
						if (!rook || rook.kind !== "r" || rook.side !== side || rook.moved) continue
						let clear = true
						for (let cc = c + step; cc !== rookCol; cc += step) if (b[r]![cc]) clear = false
						if (!clear || attacked(b, r, c + step, other(side))) continue
						add([r, c + 2 * step], {
							rook: { from: [r, rookCol], to: [r, c + step] }
						})
					}
				}
			}
		}
	return out
}

export const legalMoves = (s: Pick<ChessState, "board" | "ep">, side: Side): Move[] => pseudoMoves(s, side).filter((m) => !inCheck(applyMove(s.board, m), side))

export const movesFrom = (s: ChessState, from: Square): Move[] => (s.winner !== null ? [] : legalMoves(s, s.turn).filter((m) => same(m.from, from)))

/** Who can castle which way, for the repetition key. */
const castling = (b: Board) => {
	const can = (r: number, kc: number, rc: number) => {
		const k = b[r]![kc]
		const rook = b[r]![rc]
		return Boolean(k && k.kind === "k" && !k.moved && rook && rook.kind === "r" && !rook.moved)
	}
	return `${can(7, 4, 7) ? "K" : ""}${can(7, 4, 0) ? "Q" : ""}${can(0, 4, 7) ? "k" : ""}${can(0, 4, 0) ? "q" : ""}`
}

const positionKey = (s: Pick<ChessState, "board" | "turn" | "ep">) =>
	s.board.map((row) => row.map((p) => (p ? (p.side === 0 ? p.kind.toUpperCase() : p.kind) : ".")).join("")).join("/") +
	` ${s.turn} ${castling(s.board)} ${s.ep && legalMoves(s, s.turn).some((m) => m.takes) ? s.ep.join("") : "-"}`

const insufficient = (b: Board) => {
	const rest: { kind: Kind; dark: boolean }[] = []
	for (let r = 0; r < SIZE; r++)
		for (let c = 0; c < SIZE; c++) {
			const p = b[r]![c]
			if (p && p.kind !== "k") rest.push({ kind: p.kind, dark: (r + c) % 2 === 1 })
		}
	if (!rest.length) return true
	if (rest.length === 1) return rest[0]!.kind === "b" || rest[0]!.kind === "n"
	// Only bishops, all on one colour of square.
	return rest.every((p) => p.kind === "b") && rest.every((p) => p.dark === rest[0]!.dark)
}

const FILES = "abcdefgh"
export const squareName = ([r, c]: Square) => `${FILES[c]}${SIZE - r}`

/** The move in standard notation, such as "Nf3", "exd5", "O-O" or "e8=Q+". */
const notation = (s: ChessState, m: Move, mated: boolean, check: boolean) => {
	const piece = s.board[m.from[0]]![m.from[1]]!
	const suffix = mated ? "#" : check ? "+" : ""
	if (m.rook) return (m.to[1] === 6 ? "O-O" : "O-O-O") + suffix
	const capture = Boolean(s.board[m.to[0]]![m.to[1]] || m.takes)
	if (piece.kind === "p") return `${capture ? `${FILES[m.from[1]]}x` : ""}${squareName(m.to)}${m.promo ? `=${m.promo.toUpperCase()}` : ""}${suffix}`
	// Name the starting file or rank when another piece of the same kind could also go there.
	const rivals = legalMoves(s, piece.side).filter((o) => same(o.to, m.to) && !same(o.from, m.from) && s.board[o.from[0]]![o.from[1]]!.kind === piece.kind)
	let from = ""
	if (rivals.length) {
		if (rivals.every((o) => o.from[1] !== m.from[1])) from = FILES[m.from[1]]!
		else if (rivals.every((o) => o.from[0] !== m.from[0])) from = String(SIZE - m.from[0])
		else from = squareName(m.from)
	}
	return `${piece.kind.toUpperCase()}${from}${capture ? "x" : ""}${squareName(m.to)}${suffix}`
}

export type Result = { ok: true; state: ChessState } | { ok: false; error: string }

export const play = (s: ChessState, side: Side, from: Square, to: Square, promo?: Promotion): Result => {
	if (s.winner !== null) return { ok: false, error: "The game is over" }
	if (s.turn !== side) return { ok: false, error: "It's not your turn" }
	const options = legalMoves(s, side).filter((m) => same(m.from, from) && same(m.to, to))
	if (!options.length) return { ok: false, error: "That move isn't allowed" }
	const move = options.find((m) => (m.promo ?? null) === (promo ?? (options[0]!.promo ? "q" : null)))
	if (!move) return { ok: false, error: "Pick a piece to promote to" }

	const mover = s.board[from[0]]![from[1]]!
	const taken = move.takes ? s.board[move.takes[0]]![move.takes[1]] : s.board[to[0]]![to[1]]
	const board = applyMove(s.board, move)
	const next = other(side)
	const ep: Square | null = mover.kind === "p" && Math.abs(to[0] - from[0]) === 2 ? [(from[0] + to[0]) / 2, from[1]] : null
	const halfmove = mover.kind === "p" || taken ? 0 : s.halfmove + 1
	const check = inCheck(board, next)
	const replies = legalMoves({ board, ep }, next).length
	const key = positionKey({ board, turn: next, ep })
	const seen = { ...s.seen, [key]: (s.seen[key] ?? 0) + 1 }

	let winner: ChessState["winner"] = null
	let end: End | null = null
	if (!replies) {
		winner = check ? side : "draw"
		end = check ? "checkmate" : "stalemate"
	} else if (insufficient(board)) {
		winner = "draw"
		end = "material"
	} else if (seen[key]! >= 3) {
		winner = "draw"
		end = "repetition"
	} else if (halfmove >= 100) {
		winner = "draw"
		end = "fifty"
	}

	const san = notation(s, move, end === "checkmate", check)
	return {
		ok: true,
		state: {
			board,
			turn: next,
			ep,
			halfmove,
			seen,
			last: { side, move, captured: taken?.kind ?? null, san },
			check,
			winner,
			end,
			moves: s.moves + 1
		}
	}
}

/** Gives the game up: the other side wins. */
export const resign = (s: ChessState, side: Side): ChessState | null => (s.winner !== null ? null : { ...s, winner: other(side), end: "resign" })

export const KIND_NAME: Record<Kind, string> = {
	p: "Pawn",
	n: "Knight",
	b: "Bishop",
	r: "Rook",
	q: "Queen",
	k: "King"
}
