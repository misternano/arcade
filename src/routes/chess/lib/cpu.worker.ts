/// <reference lib="webworker" />
/**
 * Runs the chess CPU off the main thread, so the board keeps animating while it thinks (hard can take a second).
 * Each request carries an id, sent back with the move, so the page can drop answers to a game that moved on.
 */
import { cpuMove, type CpuLevel } from "./cpu"
import type { ChessState, Side } from "./game"

type Ask = { id: number; state: ChessState; side: Side; level: CpuLevel }

self.onmessage = (e: MessageEvent<Ask>) => {
	const { id, state, side, level } = e.data
	self.postMessage({ id, move: cpuMove(state, side, level) })
}
