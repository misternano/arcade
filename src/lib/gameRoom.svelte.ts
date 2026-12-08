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

/** Where the other player's pointer is, as a fraction (0–1) of the board both screens share. */
export type PeerCursor = { id: string; name: string; seat: string; x: number; y: number }

/** A pointer that stops moving stays shown this long; a lost "leave" can't strand it for longer. */
const CURSOR_STALE_MS = 4000

/** The pointer's spot inside `el`, as fractions of its size (clamped to 0–1); null if `el` has no size. */
export const pointerWithin = (e: PointerEvent, el: Element) => {
	const rect = el.getBoundingClientRect()
	if (rect.width <= 0 || rect.height <= 0) return null
	const clamp = (n: number) => Math.min(1, Math.max(0, n))
	return { x: clamp((e.clientX - rect.left) / rect.width), y: clamp((e.clientY - rect.top) / rect.height) }
}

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
	/** The opponent's pointer over the board, while they are pointing at it. */
	peerCursor = $state.raw<PeerCursor | null>(null)

	#ws: WebSocket | null = null
	#retry = 0
	#timer: ReturnType<typeof setTimeout> | null = null
	#staleTimer: ReturnType<typeof setTimeout> | null = null
	#aimFrame = 0
	#aimAt: { x: number; y: number } | null = null
	#aiming = false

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

	/**
	 * Shares this player's pointer with the opponent, at most once a frame. `x` and `y` are fractions of the
	 * shared board; nothing is sent while the room has no opponent.
	 */
	aim(x: number, y: number) {
		if (!browser || !this.full) return
		this.#aimAt = { x, y }
		if (this.#aimFrame) return
		this.#aimFrame = requestAnimationFrame(() => {
			this.#aimFrame = 0
			const at = this.#aimAt
			if (!at || !this.full || this.#ws?.readyState !== WebSocket.OPEN) return
			this.#ws.send(JSON.stringify({ type: "cursor", x: at.x, y: at.y }))
			this.#aiming = true
		})
	}

	/** Gives up the match under way: the opponent wins, and both players can then start a new one. */
	forfeit() {
		return this.send({ type: "forfeit" })
	}

	/** Tells the opponent this player's pointer has left the board. */
	unaim() {
		this.#aimAt = null
		if (this.#aimFrame) cancelAnimationFrame(this.#aimFrame)
		this.#aimFrame = 0
		if (!this.#aiming) return
		this.#aiming = false
		if (this.#ws?.readyState === WebSocket.OPEN) this.#ws.send(JSON.stringify({ type: "cursor_leave" }))
	}

	#dropPeerCursor() {
		if (this.#staleTimer) clearTimeout(this.#staleTimer)
		this.#staleTimer = null
		this.peerCursor = null
	}

	leave() {
		this.unaim()
		this.#dropPeerCursor()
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
		this.#aiming = false
		this.#dropPeerCursor()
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
				this.#aiming = false
				this.#dropPeerCursor()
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
				// A pointer whose owner has left the room goes with them.
				if (this.peerCursor && !this.players.some((p) => p.id === this.peerCursor?.id)) this.#dropPeerCursor()
				this.view = view
				this.error = ""
				this.onView?.(view, previous)
				return
			}
			case "cursor": {
				const id = String(message.id ?? "")
				const x = Number(message.x)
				const y = Number(message.y)
				if (!id || id === this.id || !Number.isFinite(x) || !Number.isFinite(y)) return
				if (x < 0 || x > 1 || y < 0 || y > 1) return
				const seat = String(message.seat ?? message.mark ?? "")
				this.peerCursor = { id, name: String(message.name ?? "Opponent"), seat, x, y }
				if (this.#staleTimer) clearTimeout(this.#staleTimer)
				this.#staleTimer = setTimeout(() => this.#dropPeerCursor(), CURSOR_STALE_MS)
				return
			}
			case "cursor_leave":
				if (this.peerCursor?.id === String(message.id ?? "")) this.#dropPeerCursor()
				return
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
export type RoomControls = Pick<GameRoom<unknown>, "code" | "name" | "opponent" | "error" | "connecting" | "create" | "join" | "leave" | "forfeit">
