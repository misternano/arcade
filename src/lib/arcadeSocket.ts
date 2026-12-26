import type { GameId } from "#lib/game.ts"

/**
 * The ncc-api arcade worker (`workers/arcade`) serves every online game at one URL shape:
 * `wss://api.ncc.dev/arcade/<game>/ws?room=CODE`. Each game and room code gets its own room.
 */
export const ARCADE_WS_ORIGIN = "wss://api.ncc.dev"

/**
 * Tells the worker a reconnect from this page apart from a second player, so it gives the seat back. Kept
 * in memory, not storage: a duplicated tab must not share it. Never shown or sent to the other player.
 */
let clientKey = ""
const getClientKey = () => (clientKey ||= Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join(""))

export const gameSocketUrl = (game: GameId, room: string) =>
	`${ARCADE_WS_ORIGIN}/arcade/${game}/ws?room=${encodeURIComponent(room)}&client=${getClientKey()}`
