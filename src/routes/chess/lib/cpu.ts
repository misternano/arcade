/**
 * The chess CPU. The real legal moves come from the rules (`legalMoves`); below them it searches with its own
 * quick board: 64 numbers, White positive (1 pawn … 6 king), Black negative. That inner search skips castling
 * and en passant and always promotes to a queen, which is plenty for judging positions.
 */
import { SIZE, applyMove, legalMoves, type ChessState, type Kind, type Move, type Side } from "./game"

export type CpuLevel = "easy" | "hard"

const VALUE = [0, 100, 320, 330, 500, 900, 20000]
const KIND_CODE: Record<Kind, number> = { p: 1, n: 2, b: 3, r: 4, q: 5, k: 6 }
const MATE = 100000

// Piece-square tables from White's side, square 0 = a8. Black reads them mirrored.
// prettier-ignore
const PST: number[][] = [
	[],
	[ 0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5, 0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0 ],
	[ -50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30, -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50 ],
	[ -20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10, -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20 ],
	[ 0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0 ],
	[ -20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5, 0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20 ],
	[ -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10, 20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20 ]
]

const N_STEPS = [-17, -15, -10, -6, 6, 10, 15, 17]
const K_STEPS = [-9, -8, -7, -1, 1, 7, 8, 9]
const fileOf = (sq: number) => sq & 7
// A step's file change must stay small, or it wrapped around the board's edge.
const ok = (from: number, to: number, maxFile: number) => to >= 0 && to < 64 && Math.abs(fileOf(to) - fileOf(from)) <= maxFile

class Engine {
	b = new Int8Array(64)
	nodes = 0
	deadline = Infinity
	stopped = false

	load(board: ChessState["board"]) {
		for (let r = 0; r < SIZE; r++)
			for (let c = 0; c < SIZE; c++) {
				const p = board[r]![c]
				this.b[r * 8 + c] = p ? KIND_CODE[p.kind] * (p.side === 0 ? 1 : -1) : 0
			}
	}

	attacked(sq: number, white: boolean): boolean {
		const b = this.b
		const s = white ? 1 : -1
		// Pawns of the attacking side sit one row behind the square, from their point of view.
		const pr = white ? sq + 8 : sq - 8
		for (const d of [-1, 1]) {
			const t = pr + d
			if (ok(pr, t, 1) && pr >= 0 && pr < 64 && b[t] === s) return true
		}
		for (const d of N_STEPS) if (ok(sq, sq + d, 2) && b[sq + d] === 2 * s) return true
		for (const d of K_STEPS) if (ok(sq, sq + d, 1) && b[sq + d] === 6 * s) return true
		for (const d of [-9, -7, 7, 9, -8, 8, -1, 1]) {
			const diag = d === -9 || d === -7 || d === 7 || d === 9
			let at = sq
			for (;;) {
				const to = at + d
				if (!ok(at, to, 1)) break
				const p = b[to]!
				if (p) {
					if (p === 5 * s || p === (diag ? 3 : 4) * s) return true
					break
				}
				at = to
			}
		}
		return false
	}

	inCheck(white: boolean) {
		const k = this.b.indexOf(white ? 6 : -6)
		return k >= 0 && this.attacked(k, !white)
	}

	/** Moves as from * 64 + to, captures only when `captures` is set. */
	gen(white: boolean, captures: boolean): number[] {
		const b = this.b
		const s = white ? 1 : -1
		const out: number[] = []
		for (let from = 0; from < 64; from++) {
			const p = b[from]! * s
			if (p <= 0) continue
			const add = (to: number) => {
				const t = b[to]! * s
				if (t > 0) return false
				if (!captures || t < 0) out.push(from * 64 + to)
				return t === 0
			}
			if (p === 1) {
				const f = white ? -8 : 8
				const one = from + f
				if (one >= 0 && one < 64 && !b[one] && !captures) {
					out.push(from * 64 + one)
					const startRow = white ? 6 : 1
					if (from >> 3 === startRow && !b[one + f]) out.push(from * 64 + one + f)
				}
				for (const d of [-1, 1]) {
					const to = one + d
					if (ok(one, to, 1) && b[to]! * s < 0) out.push(from * 64 + to)
				}
			} else if (p === 2) {
				for (const d of N_STEPS) if (ok(from, from + d, 2)) add(from + d)
			} else if (p === 6) {
				for (const d of K_STEPS) if (ok(from, from + d, 1)) add(from + d)
			} else {
				const dirs = p === 3 ? [-9, -7, 7, 9] : p === 4 ? [-8, 8, -1, 1] : [-9, -7, 7, 9, -8, 8, -1, 1]
				for (const d of dirs) {
					let at = from
					for (;;) {
						const to = at + d
						if (!ok(at, to, 1) || !add(to)) break
						at = to
					}
				}
			}
		}
		return out
	}

	/** Makes a move; returns what it needs to be undone. */
	make(m: number): number {
		const from = m >> 6
		const to = m & 63
		const piece = this.b[from]!
		const captured = this.b[to]!
		const row = to >> 3
		this.b[to] = Math.abs(piece) === 1 && (row === 0 || row === 7) ? 5 * Math.sign(piece) : piece
		this.b[from] = 0
		return (captured + 8) * 16 + (piece + 8)
	}

	unmake(m: number, undo: number) {
		this.b[m >> 6] = (undo & 15) - 8
		this.b[m & 63] = (undo >> 4) - 8
	}

	evaluate(white: boolean): number {
		let v = 0
		for (let sq = 0; sq < 64; sq++) {
			const p = this.b[sq]!
			if (!p) continue
			const k = Math.abs(p)
			if (p > 0) v += VALUE[k]! + PST[k]![sq]!
			else v -= VALUE[k]! + PST[k]![(7 - (sq >> 3)) * 8 + (sq & 7)]!
		}
		return white ? v : -v
	}

	/** Captures first, biggest victim by smallest attacker. */
	order(moves: number[]) {
		const b = this.b
		const key = (m: number) => {
			const victim = Math.abs(b[m & 63]!)
			return victim ? victim * 10 - Math.abs(b[m >> 6]!) : -100
		}
		return moves.sort((a, z) => key(z) - key(a))
	}

	tick() {
		if (++this.nodes % 2048 === 0 && performance.now() > this.deadline) this.stopped = true
	}

	quiesce(white: boolean, alpha: number, beta: number, depth: number): number {
		this.tick()
		const stand = this.evaluate(white)
		if (stand >= beta) return stand
		if (stand > alpha) alpha = stand
		if (depth <= -6) return stand
		for (const m of this.order(this.gen(white, true))) {
			const undo = this.make(m)
			if (!this.inCheck(white)) {
				const v = -this.quiesce(!white, -beta, -alpha, depth - 1)
				if (v > alpha) alpha = v
			}
			this.unmake(m, undo)
			if (this.stopped || alpha >= beta) break
		}
		return alpha
	}

	search(white: boolean, depth: number, alpha: number, beta: number, ply: number): number {
		if (depth <= 0) return this.quiesce(white, alpha, beta, 0)
		this.tick()
		let legal = 0
		let best = -Infinity
		for (const m of this.order(this.gen(white, false))) {
			const undo = this.make(m)
			if (!this.inCheck(white)) {
				legal++
				const v = -this.search(!white, depth - 1, -beta, -alpha, ply + 1)
				if (v > best) best = v
				if (v > alpha) alpha = v
			}
			this.unmake(m, undo)
			if (this.stopped || alpha >= beta) break
		}
		if (!legal) return this.inCheck(white) ? -MATE + ply : 0
		return best
	}
}

/**
 * The CPU's move. Easy looks a move ahead (plus any trades) and plays loosely; hard deepens its search
 * until about a second has passed.
 */
export const cpuMove = (s: ChessState, side: Side, level: CpuLevel, random: () => number = Math.random): Move | null => {
	const moves = legalMoves(s, side)
	if (!moves.length) return null
	if (moves.length === 1) return moves[0]!
	// Only queen promotions at the root: the rest are almost never better.
	const roots = moves.filter((m) => !m.promo || m.promo === "q")
	const engine = new Engine()
	const white = side === 0
	const maxDepth = level === "hard" ? 5 : 1
	const noise = level === "hard" ? 4 : 140
	engine.deadline = performance.now() + (level === "hard" ? 1100 : 400)

	let best = roots[0]!
	let ranked = roots.map((m) => ({ m, v: 0 }))
	for (let depth = 0; depth < maxDepth; depth++) {
		const scored: { m: Move; v: number }[] = []
		for (const { m } of ranked) {
			engine.load(applyMove(s.board, m))
			const v = -engine.search(!white, depth, -Infinity, Infinity, 1)
			if (engine.stopped) break
			scored.push({ m, v })
		}
		if (engine.stopped && (depth > 0 || !scored.length)) break
		ranked = scored.sort((a, z) => z.v - a.v)
		best = ranked[0]!.m
		if (Math.abs(ranked[0]!.v) > MATE - 100) break
	}
	// A little randomness among near-equal moves, more on easy.
	const top = ranked[0]?.v ?? 0
	const pool = ranked.filter((x) => x.v >= top - noise)
	return pool.length ? pool[Math.floor(random() * pool.length)]!.m : best
}
