import type { GameId } from "#lib/game.ts"

/**
 * The ncc-api arcade worker (`workers/arcade`) serves every online game at one URL shape:
 * `wss://api.ncc.dev/arcade/<game>/ws?room=CODE`. Each game and room code gets its own room.
 */
export const ARCADE_WS_ORIGIN = "wss://api.ncc.dev"

export const gameSocketUrl = (game: GameId, room: string) =>
	`${ARCADE_WS_ORIGIN}/arcade/${game}/ws?room=${encodeURIComponent(room)}`
