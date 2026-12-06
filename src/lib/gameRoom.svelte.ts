import { browser } from "$app/env"
import type { GameId } from "#lib/game.ts"
import { gameSocketUrl } from "#lib/arcadeSocket.ts"

/**
 * A two-player room on the ncc-api arcade worker. The worker owns the game; this client sends moves,
 * keeps the latest `state` the worker sent for this player's seat, and reconnects after a dropped socket.
 */

export const ROOM_CODE_LENGTH = 6
const ROOM_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ123456789"
const RECONNECT_DELAYS_MS = [500, 1500, 3000]

export type RoomPlayer = { id: string; name: string; seat: string }

export const normalizeRoomCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, ROOM_CODE_LENGTH)

const generateRoomCode = () => {
	const bytes = crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH))
	return Array.from(bytes, (b) => ROOM_CHARS[b % ROOM_CHARS.length]).join("")
}

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)

const parsePlayers = (v: unknown): RoomPlayer[] =>
	Array.isArray(v)
		? v.filter(isRecord).map((p) => ({ id: String(p.id ?? ""), name: String(p.name ?? "Player"), seat: String(p.seat ?? "") }))
		: []

export class GameRoom<View> {
	code = $state("")
	/** This player's id and name in the room. */
	id = $state("")
	name = $state("")
	players = $state.raw<RoomPlayer[]>([])
	view = $state.raw<View | null>(null)
	connecting = $state(false)
	error = $state("")

	readonly full = $derived(this.players.length >= 2)
	readonly opponent = $derived(this.players.find((p) => p.id !== this.id) ?? null)

	#ws: WebSocket | null = null
	#retry = 0
	#timer: ReturnType<typeof setTimeout> | null = null

	/**
	 * @param parse turns a `state` message into this game's view, or null if it is malformed
	 * @param onView runs for every new view, with the one before it
	 */
	constructor(
		readonly game: GameId,
		readonly parse: (message: Record<string, unknown>) => View | null,
		readonly onView?: (next: View, previous: View | null) => void
	) {}

	/** Opens a new room. Resolves true once the room is open. */
	async create() {
		this.error = ""
		try {
			await this.#open(generateRoomCode())
			return true
		} catch {
			this.error = "Could not connect to server"
			return false
		}
	}

	async join(input: string) {
		this.error = ""
		const code = normalizeRoomCode(input)
		if (code.length !== ROOM_CODE_LENGTH) {
			this.error = `Enter a ${ROOM_CODE_LENGTH}-character code`
			return false
		}
		try {
			await this.#open(code)
			return true
		} catch {
			// The worker answers a full room with HTTP 409, which the browser only reports as a failed socket.
			this.error = "Could not join — the room may be full or the server unreachable"
			return false
		}
	}

	/** Sends a message to the room; false if the socket is not open. */
	send(payload: Record<string, unknown>) {
		if (this.#ws?.readyState !== WebSocket.OPEN) {
			this.error = "Not connected"
			return false
		}
		this.#ws.send(JSON.stringify(payload))
		return true
	}

	leave() {
		this.#clearTimer()
		this.#close()
		this.code = ""
		this.error = ""
		this.view = null
	}

	#clearTimer() {
		if (this.#timer) clearTimeout(this.#timer)
		this.#timer = null
	}

	/** Closes the socket without triggering a reconnect. */
	#close() {
		const socket = this.#ws
		this.#ws = null
		try {
			socket?.close()
		} catch {}
		this.players = []
		this.connecting = false
	}

	#open(code: string) {
		return new Promise<void>((resolve, reject) => {
			this.#clearTimer()
			this.#close()
			this.connecting = true

			const socket = new WebSocket(gameSocketUrl(this.game, code))
			this.#ws = socket
			let opened = false

			socket.addEventListener("open", () => {
				if (this.#ws !== socket) return
				opened = true
				this.connecting = false
				this.#retry = 0
				this.code = code
				resolve()
			})

			socket.addEventListener("message", (event) => {
				if (this.#ws !== socket) return
				let message: unknown
				try {
					message = JSON.parse(String((event as MessageEvent).data))
				} catch {
					return
				}
				if (isRecord(message)) this.#receive(message)
			})

			// `error` is always followed by `close`, so all teardown happens here.
			socket.addEventListener("close", () => {
				if (this.#ws !== socket) return
				this.#ws = null
				this.connecting = false
				this.players = []
				if (opened) this.#reconnect(code)
				else reject(new Error("socket closed before open"))
			})
		})
	}

	#receive(message: Record<string, unknown>) {
		switch (message.type) {
			case "joined":
				this.id = String(message.id ?? "")
				this.name = String(message.name ?? "")
				this.error = ""
				return
			case "state": {
				const view = this.parse(message)
				if (!view) return
				const previous = this.view
				this.players = parsePlayers(message.players)
				this.view = view
				this.error = ""
				this.onView?.(view, previous)
				return
			}
			case "error":
				this.error = String(message.message ?? "Something went wrong")
				return
		}
	}

	#reconnect(code: string) {
		if (!browser) return
		const delay = RECONNECT_DELAYS_MS[this.#retry]
		if (delay === undefined) {
			this.#retry = 0
			this.code = ""
			this.view = null
			this.error = "Lost connection to the room"
			return
		}
		this.#retry++
		this.error = "Connection lost, reconnecting…"
		this.#timer = setTimeout(() => {
			this.#timer = null
			this.#open(code).catch(() => this.#reconnect(code))
		}, delay)
	}
}

/** What a room panel needs from a room, whatever its game. */
export type RoomControls = Pick<GameRoom<unknown>, "code" | "name" | "opponent" | "error" | "connecting" | "create" | "join" | "leave">
