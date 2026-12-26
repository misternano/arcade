<script lang="ts">
	import { Move, State, evaluateBoard, opponentOf } from "./lib/util"
	import {
		MAX_PLAYERS,
		ROOM_CODE_LENGTH,
		emptyBoard,
		normalizeRoomCode,
		parseServerMessage,
		roomUrl,
		type CursorEvent,
		type Mark,
		type Player,
		type ServerEvent
	} from "./lib/protocol"
	import { cpuMove, outlooks, type CpuLevel, type Outlook } from "./lib/cpu"
	import { Icon } from "./components"
	import { onDestroy, onMount, tick, untrack } from "svelte"
	import { Circle, X } from "@lucide/svelte"
	import { browser } from "$app/env"
	import { incrementAchievementProgress, unlockAchievement } from "#lib/achievements.ts"
	import { STORAGE_KEYS, readJsonStorage, writeJsonStorage } from "#lib/storage.ts"
	import { debugFlag } from "#lib/debugFlag.svelte.ts"
	import { Choice, CoinGate, DebugPanel, GameFrame, OPPONENTS, PeerCursor, Players, ResultCard, VersusOptions } from "../components"
	import { coinSlot } from "#lib/coinSlot.svelte.ts"
	import type { RoomControls } from "#lib/gameRoom.svelte.ts"
	import { ECONOMY } from "#lib/economy.ts"
	import { playerName } from "#lib/profile.ts"
	import { earn } from "#lib/wallet.ts"
	import Scene3D from "#lib/three/Scene3D.svelte"
	import type { TicTacToeData } from "./lib/scene3d"

	const WS_OPEN = 1

	// ----------------------------
	// Mode: vs CPU, two players on one screen, or online rooms
	// ----------------------------
	type Mode = "cpu" | "local" | "online"
	type Side = "X" | "O"
	type Settings = { mode: Mode; level: CpuLevel; side: Side }

	const SETTINGS_KEY = STORAGE_KEYS.games.tictactoe.settings
	const DEFAULTS: Settings = { mode: "cpu", level: "easy", side: "X" }
	const CPU_DELAY_MS = 450

	const sanitize = (raw: Partial<Settings> | null): Settings => ({
		mode: raw?.mode === "local" || raw?.mode === "online" ? raw.mode : "cpu",
		level: raw?.level === "hard" ? "hard" : "easy",
		side: raw?.side === "O" ? "O" : "X"
	})

	let settings = $state<Settings>({ ...DEFAULTS })
	const vsCpu = $derived(settings.mode === "cpu")
	const local = $derived(settings.mode === "local")
	const online = $derived(settings.mode === "online")
	const cpuSide = $derived<Side>(settings.side === "X" ? "O" : "X")
	// Tokens: a game against the CPU takes an entry fee by level and pays out for a win (or a draw). Two
	// players on one screen play free; beating someone online pays a flat bonus.
	const slot = coinSlot("Tic-Tac-Toe")
	const stakes = $derived(ECONOMY.tictactoe[settings.level])
	/** True once the human has placed a mark this round; before that a settings change refunds the fee. */
	let movedThisRound = false
	/** What the last finished online game paid, for the result card. */
	let onlineBonus = $state(0)

	/** True when the human's last move came from the keyboard, so focus should follow the CPU's reply. */
	let keyboardPlay = false

	onMount(() => {
		settings = sanitize(readJsonStorage<Partial<Settings> | null>(SETTINGS_KEY, null))
		window.addEventListener("resize", onResize)
		console.info(`%c> Mounted`, "background-color:#1c68d4;color:white;padding:4rem;padding-block:0.5rem");
	})

	let boardEl = $state<HTMLElement | undefined>()
	/** Debug mode (localStorage `tictactoe:debug` or `arcade:debug` = "1") marks how each open square plays out. */
	const debug = debugFlag("tictactoe")

	const focusNextAvailableTile = () => {
		const nextTile = boardEl?.querySelector?.(
			"button[aria-disabled='false'],button:not([aria-disabled])"
		) as HTMLElement | null
		nextTile?.focus()
	}

	const isEmptyBoard = (b: Move[][]) => b.every((row) => row.every((cell) => cell === Move.Empty))

	const safeEvaluate = (b: Move[][]) => {
		try {
			return evaluateBoard(b)
		} catch {
			return {
				state: State.Playing,
				winner: null as Mark | null,
				winningCells: [] as [number, number][]
			}
		}
	}

	let board = $state<Move[][]>(emptyBoard())
	/** Online, the mark that gave the round up, if one did: the other mark wins. */
	let forfeitMark = $state<Mark | null>(null)
	// Online, the room says whose turn it is (each new round after a played one swaps who starts).
	let turn = $state<Move>(Move.X)
	let pendingFocus = false

	let awaitingStateAfterReset = $state(false)
	let opponentThreatSeen = false
	let cornerOpeningThisRound = false
	let finishedBoardKey = ""


	const resetRoundTracking = () => {
		opponentThreatSeen = false
		cornerOpeningThisRound = false
		finishedBoardKey = ""
	}

	// Runs once per finished board. Win achievements only go to the player who actually won.
	const recordRoundResult = (s: State, w: Mark | null, b: Move[][], me: "X" | "O" | undefined) => {
		if (s === State.Playing) return
		const key = b.flat().map((cell) => cell || "-").join("") + (forfeitMark ?? "")
		if (key === finishedBoardKey) return
		finishedBoardKey = key

		if (local) unlockAchievement("tictactoe-hot-seat")
		if (vsCpu) slot.settle(s === State.Draw ? (stakes.draw ?? 0) : w === me ? stakes.prize : 0)
		onlineBonus = 0
		if (online && s === State.Won && me && w === me) {
			onlineBonus = ECONOMY.onlineWin
			earn(onlineBonus, "Online win")
		}
		if (s === State.Won && me && w === me) {
			unlockAchievement("win-tictactoe")
			if (opponentThreatSeen) unlockAchievement("tictactoe-comeback-line")
			if (cornerOpeningThisRound) unlockAchievement("tictactoe-corner-pocket")
		}
		if (s === State.Draw) {
			unlockAchievement("draw-tictactoe")
			if (vsCpu && settings.level === "hard") unlockAchievement("tictactoe-hard-draw")
			incrementAchievementProgress("tictactoe-draws", 3, "tictactoe-cats-game-3")
		}
	}




	const isWinningCell = (r: number, c: number) => winningKeySet.has(`${r}:${c}`)
	const winDelayMs = (r: number, c: number) => (winIndexByKey.get(`${r}:${c}`) ?? 0) * 90

	const winLines: Array<Array<[number, number]>> = [
		[[0, 0], [0, 1], [0, 2]],
		[[1, 0], [1, 1], [1, 2]],
		[[2, 0], [2, 1], [2, 2]],
		[[0, 0], [1, 0], [2, 0]],
		[[0, 1], [1, 1], [2, 1]],
		[[0, 2], [1, 2], [2, 2]],
		[[0, 0], [1, 1], [2, 2]],
		[[0, 2], [1, 1], [2, 0]]
	]

	const boardMoveCount = (b: Move[][]) => b.flat().filter((cell) => cell !== Move.Empty).length
	const isCorner = (r: number, c: number) => (r === 0 || r === 2) && (c === 0 || c === 2)

	const lineThreats = (b: Move[][], mark: Mark) => {
		return winLines.filter((line) => {
			const cells = line.map(([r, c]) => b[r][c])
			return cells.filter((cell) => cell === mark).length === 2 && cells.includes(Move.Empty)
		})
	}

	const blocksImmediateWin = (b: Move[][], r: number, c: number, mark: Mark) => {
		const opponent = opponentOf(mark)
		return lineThreats(b, opponent).some((line) =>
			line.some(([lr, lc]) => lr === r && lc === c)
		)
	}

	/**
	 * Move achievements are scored when the server confirms the move (it shows up in a `state`),
	 * so a rejected move ("not your turn", "occupied", ...) can never unlock anything.
	 */
	const noteConfirmedMove = (before: Move[][], after: Move[][], mark: Mark) => {
		const placed: [number, number][] = []
		for (let r = 0; r < after.length; r++) {
			for (let c = 0; c < after[r].length; c++) {
				if (before[r]?.[c] === Move.Empty && after[r][c] !== Move.Empty) placed.push([r, c])
			}
		}
		if (placed.length !== 1) return
		const [r, c] = placed[0]
		if (after[r][c] !== mark) return

		const count = boardMoveCount(before)
		if (count === 0 && r === 1 && c === 1) unlockAchievement("tictactoe-center-stage")
		if (count === 0 && isCorner(r, c)) cornerOpeningThisRound = true
		if (blocksImmediateWin(before, r, c, mark)) unlockAchievement("tictactoe-block-party")
		if (lineThreats(before, opponentOf(mark)).length > 0) opponentThreatSeen = true
		if (lineThreats(after, mark).length >= 2) unlockAchievement("tictactoe-forklift")
	}

	type Point = { x: number; y: number }
	let showWinLine = $state(false)
	let winLine = $state({ x1: 0, y1: 0, x2: 0, y2: 0 })
	let winLineNonce = 0

	const cellCenter = (r: number, c: number): Point => {
		if (!boardEl) return { x: 0, y: 0 }
		const tile = boardEl.querySelector(`[data-rc="${r}:${c}"]`) as HTMLElement | null
		if (!tile) return { x: 0, y: 0 }
		const b = boardEl.getBoundingClientRect()
		const t = tile.getBoundingClientRect()
		return { x: t.left - b.left + t.width / 2, y: t.top - b.top + t.height / 2 }
	}

	const computeWinLine = async () => {
		const nonce = ++winLineNonce

		if (!boardEl || gameState !== State.Won || evaluation.winningCells.length !== 3) {
			showWinLine = false
			return
		}

		await tick()
		if (nonce !== winLineNonce) return

		const [a, , c] = evaluation.winningCells
		const p1 = cellCenter(a[0], a[1])
		const p2 = cellCenter(c[0], c[1])

		winLine = { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y }
		showWinLine = true
	}


	const onResize = () => {
		void computeWinLine()
	}

	let players = $state<Player[]>([])
	let ws = $state<WebSocket | null>(null)

	let roomCode = $state("")
	let youAre = $state<"X" | "O" | undefined>()
	/** Your mark: your side vs the CPU, or the seat the room gave you online. */
	const myMark = $derived<Side | undefined>(vsCpu ? settings.side : youAre)
	let youId: string | undefined
	let error = $state("")
	let connected = $state(false)

	const generateRoomCode = (len = ROOM_CODE_LENGTH) => {
		const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ123456789"
		const bytes = new Uint8Array(len)
		crypto.getRandomValues(bytes)
		let out = ""
		for (let i = 0; i < len; i++) out += chars[bytes[i] % chars.length]
		return out
	}


	// ----------------------------
	// Cursor tracking (opponent)
	// ----------------------------
	const CURSOR_STALE_MS = 1500

	let opponentCursor = $state<CursorEvent | null>(null)
	let staleTimer: ReturnType<typeof setTimeout> | null = null

	const setOpponentCursor = (m: CursorEvent) => {
		opponentCursor = m
		if (staleTimer) clearTimeout(staleTimer)
		staleTimer = setTimeout(() => {
			if (opponentCursor && Date.now() - opponentCursor.ts > CURSOR_STALE_MS) opponentCursor = null
		}, CURSOR_STALE_MS + 100)
	}

	const clearOpponentCursor = (id?: string) => {
		if (!opponentCursor) return
		if (!id || opponentCursor.id === id) opponentCursor = null
	}


	const canSendCursor = () =>
		Boolean(
			ws &&
			ws.readyState === WS_OPEN &&
			roomCode &&
			youAre &&
			opponentPresent &&
			gameState === State.Playing &&
			!awaitingStateAfterReset
		)

	let raf = 0
	let lastCursor = { x: 0, y: 0 }

	const sendCursor = () => {
		if (!canSendCursor()) return
		if (raf) return
		raf = requestAnimationFrame(() => {
			raf = 0
			if (!canSendCursor()) return
			try {
				ws?.send(JSON.stringify({ type: "cursor", x: lastCursor.x, y: lastCursor.y }))
			} catch {}
		})
	}

	const sendCursorLeave = () => {
		if (!ws || ws.readyState !== WS_OPEN) return
		if (!roomCode) return
		try {
			ws.send(JSON.stringify({ type: "cursor_leave" }))
		} catch {}
	}

	const onBoardPointerMove = (e: PointerEvent) => {
		if (!canSendCursor()) return
		if (!boardEl) return
		const rect = boardEl.getBoundingClientRect()
		if (rect.width <= 0 || rect.height <= 0) return
		const nx = (e.clientX - rect.left) / rect.width
		const ny = (e.clientY - rect.top) / rect.height
		lastCursor.x = Math.min(1, Math.max(0, nx))
		lastCursor.y = Math.min(1, Math.max(0, ny))
		sendCursor()
	}

	const onBoardPointerLeave = () => {
		sendCursorLeave()
	}

	const markTone = (mark: "X" | "O") => (mark === "X" ? "tone-pink" : "tone-cyan")

	// ----------------------------
	// WebSocket
	// ----------------------------
	const RECONNECT_DELAYS_MS = [500, 1500, 3000]
	let reconnectAttempt = 0
	let reconnectTimer: ReturnType<typeof setTimeout> | null = null

	const clearReconnect = () => {
		if (reconnectTimer) clearTimeout(reconnectTimer)
		reconnectTimer = null
	}

	const resetSessionState = () => {
		connected = false
		youAre = undefined
		youId = undefined
		players = []
		opponentCursor = null
		awaitingStateAfterReset = false
		pendingFocus = false
	}

	const handleServerEvent = async (ev: ServerEvent) => {
		switch (ev.type) {
			case "joined":
				roomCode = ev.room
				youAre = ev.mark
				youId = ev.id
				reconnectAttempt = 0
				error = ""
				return

			case "state": {
				const previous = board
				if (youAre) noteConfirmedMove(previous, ev.board, youAre === "X" ? Move.X : Move.O)

				if (isEmptyBoard(ev.board)) resetRoundTracking()

				board = ev.board
				turn = ev.turn
				forfeitMark = ev.forfeit
				players = ev.players
				awaitingStateAfterReset = false
				error = ""

				if (pendingFocus) {
					await tick()
					focusNextAvailableTile()
					pendingFocus = false
				}
				return
			}

			case "cursor":
				if (youId && ev.id === youId) return
				setOpponentCursor(ev)
				return

			case "cursor_leave":
				if (youId && ev.id === youId) return
				clearOpponentCursor(ev.id)
				return

			case "error":
				error = ev.message
				pendingFocus = false
				awaitingStateAfterReset = false
				return
		}
	}

	/** Closes the current socket without triggering the reconnect path. */
	const closeSocket = () => {
		const socket = ws
		ws = null
		if (socket) {
			try {
				socket.close()
			} catch {}
		}
		resetSessionState()
	}

	/**
	 * Opens a socket for `code` and resolves once it is open. Every handler is bound to its own socket,
	 * so a late `close` from a previous room can never wipe the state of the current one.
	 */
	const openSocket = (code: string) =>
		new Promise<void>((resolve, reject) => {
			clearReconnect()
			closeSocket()

			const socket = new WebSocket(roomUrl(code))
			ws = socket
			let opened = false

			socket.addEventListener("open", () => {
				if (ws !== socket) return
				opened = true
				connected = true
				resolve()
			})

			socket.addEventListener("message", (ev) => {
				if (ws !== socket) return
				const parsed = parseServerMessage((ev as MessageEvent).data)
				if (parsed) void handleServerEvent(parsed)
			})

			// `error` is always followed by `close`; all teardown happens there.
			socket.addEventListener("close", () => {
				if (!opened) reject(new Error("socket closed before open"))
				if (ws !== socket) return
				ws = null
				resetSessionState()
				if (opened) scheduleReconnect(code)
			})
		})

	const scheduleReconnect = (code: string) => {
		if (!browser) return
		const delay = RECONNECT_DELAYS_MS[reconnectAttempt]
		if (delay === undefined) {
			reconnectAttempt = 0
			roomCode = ""
			board = emptyBoard()
			turn = Move.X
			error = "Lost connection to the room"
			return
		}
		reconnectAttempt++
		error = "Connection lost, reconnecting…"
		clearReconnect()
		reconnectTimer = setTimeout(() => {
			reconnectTimer = null
			openSocket(code).catch(() => scheduleReconnect(code))
		}, delay)
	}

	const connectToRoom = async (code: string) => {
		const c = normalizeRoomCode(code)
		if (c.length !== ROOM_CODE_LENGTH) throw new Error("bad code")
		if (ws?.readyState === WS_OPEN && roomCode === c) return
		reconnectAttempt = 0
		await openSocket(c)
	}

	const sendJson = (payload: unknown) => {
		if (!ws || ws.readyState !== WS_OPEN) throw new Error("not open")
		ws.send(JSON.stringify(payload))
	}

	const createRoom = async () => {
		error = ""
		try {
			await connectToRoom(generateRoomCode())
			return true
		} catch {
			error = "Could not connect to server"
			return false
		}
	}

	const joinRoom = async (input: string) => {
		error = ""
		const code = normalizeRoomCode(input)
		if (code.length !== ROOM_CODE_LENGTH) {
			error = `Enter a ${ROOM_CODE_LENGTH}-character code`
			return false
		}
		try {
			await connectToRoom(code)
			return true
		} catch {
			// The worker answers a full room with HTTP 409, which the browser only reports as a failed socket.
			error = "Could not join — the room may be full or the server unreachable"
			return false
		}
	}

	/**
	 * A fresh board. Against the CPU, a finished game rolls straight into the next paid (or free) one, a
	 * game abandoned part-way is lost, and an untouched board keeps its coin. `fromSettings` skips that:
	 * a settings change sorts out the slot itself.
	 */
	const newRound = (fromSettings = false) => {
		if (vsCpu && !fromSettings) {
			if (safeEvaluate(board).state !== State.Playing) slot.again(stakes.fee)
			else if (movedThisRound) {
				slot.settle(0)
				slot.reset()
			}
		}
		movedThisRound = false
		onlineBonus = 0
		board = emptyBoard()
		turn = Move.X
		forfeitMark = null
		resetRoundTracking()
		error = ""
	}

	const leaveRoom = () => {
		clearReconnect()
		closeSocket()
		roomCode = ""
		error = ""
		reconnectAttempt = 0
		newRound()
	}

	const updateSettings = (change: Partial<Settings>) => {
		const next = { ...settings, ...change }
		if (next.mode !== "online" && roomCode) leaveRoom()
		// Leaving a CPU game: an untouched board gets its fee back; one in play is forfeit.
		if (vsCpu) {
			if (slot.paid && !movedThisRound) slot.cancel()
			else {
				slot.settle(0)
				slot.reset()
			}
		}
		settings = next
		writeJsonStorage(SETTINGS_KEY, settings)
		newRound(true)
	}

	/** Places a mark on the on-screen board (vs CPU or 2 players), scoring move achievements for human moves. */
	const playLocal = (r: number, c: number, mark: Mark) => {
		if (board[r]?.[c] !== Move.Empty || safeEvaluate(board).state !== State.Playing) return
		const before = board
		const after = board.map((row, i) => (i === r ? row.map((cell, j) => (j === c ? mark : cell)) : row.slice()))
		if (local || mark === settings.side) noteConfirmedMove(before, after, mark)
		if (vsCpu && mark === settings.side) movedThisRound = true
		board = after
		turn = opponentOf(mark)
	}

	// The CPU answers after a short pause; a new round or mode change cancels a pending reply.
	$effect(() => {
		if (!vsCpu || slot.waiting || gameState !== State.Playing || turn !== cpuSide) return
		const snapshot = board
		const mark = cpuSide === "X" ? Move.X : Move.O
		const level = settings.level
		const timer = setTimeout(async () => {
			const spot = cpuMove(snapshot, mark, level)
			if (!spot) return
			playLocal(spot[0], spot[1], mark)
			if (keyboardPlay) {
				await tick()
				focusNextAvailableTile()
			}
		}, CPU_DELAY_MS)
		return () => clearTimeout(timer)
	})

	const onTile = (r: number, c: number, e: MouseEvent) => {
		if (local) {
			playLocal(r, c, turn === Move.O ? Move.O : Move.X)
			// The pressed tile turns into a mark, so keyboard focus moves on to the next open one.
			if (e.detail === 0) void tick().then(focusNextAvailableTile)
			return
		}
		if (vsCpu) {
			if (turn !== settings.side) return
			keyboardPlay = e.detail === 0
			playLocal(r, c, settings.side === "X" ? Move.X : Move.O)
			return
		}
		sendMove(r, c)
	}

	const playAgain = () => (online ? sendReset() : newRound())

	const sendMove = (r: number, c: number) => {
		if (!roomCode) return
		if (!yourTurn) return
		if (board[r]?.[c] !== Move.Empty) return
		try {
			pendingFocus = true
			sendJson({ type: "move", r, c })
		} catch {
			pendingFocus = false
			error = "Could not send move"
		}
	}

	const sendReset = () => {
		if (!roomCode || awaitingStateAfterReset) return
		try {
			awaitingStateAfterReset = true
			pendingFocus = true
			opponentCursor = null
			sendJson({ type: "reset" })
		} catch {
			pendingFocus = false
			awaitingStateAfterReset = false
			error = "Could not reset"
		}
	}

	onDestroy(() => {
		if (!browser) return

		window.removeEventListener("resize", onResize)

		clearReconnect()
		if (staleTimer) clearTimeout(staleTimer)
		staleTimer = null
		if (raf) cancelAnimationFrame(raf)
		raf = 0

		closeSocket()
	})
	const evaluation = $derived(
		forfeitMark
			? { state: State.Won, winner: opponentOf(forfeitMark) as Mark, winningCells: [] as [number, number][] }
			: safeEvaluate(board)
	)
	const winner = $derived(evaluation.winner ?? undefined)
	const gameState: State = $derived(evaluation.state)

	/** Perfect-play result of each open square for the player to move, while debugging. */
	const debugOutlooks = $derived(debug.on && gameState === State.Playing ? outlooks(board, turn === Move.O ? Move.O : Move.X) : new Map<string, Outlook>())
	const bestOutlook = $derived.by(() => {
		const all = [...debugOutlooks.values()]
		return all.includes("win") ? "win" : all.includes("draw") ? "draw" : all.length ? "loss" : "-"
	})
	const outlookBadge: Record<Outlook, string> = { win: "text-neon-lime", draw: "text-neon-violet", loss: "text-neon-red" }

	const winningKeys = $derived(evaluation.winningCells.map(([r, c]) => `${r}:${c}`))

	// The 3D layer draws the pieces once three.js is running; the flat icons step aside.
	let solid = $state(false)
	const sceneData: TicTacToeData = $derived({ board, winning: gameState === State.Won ? winningKeys : [], over: gameState !== State.Playing })
	const loadScene = () => import("./lib/scene3d").then((m) => m.createTicTacToeScene)

	const winningKeySet = $derived(new Set(winningKeys))
	const winIndexByKey = $derived(new Map(winningKeys.map((k, i) => [k, i])))

	$effect.pre(() => {
		const s = gameState
		const w = evaluation.winner
		const b = board
		const me = myMark
		untrack(() => recordRoundResult(s, w, b, me))
	})

	$effect(() => {
		// Re-measure whenever the result or the board element changes.
		void gameState
		void evaluation
		void boardEl
		untrack(() => void computeWinLine())
	})

	const opponentPresent = $derived(players.length >= MAX_PLAYERS)
	/** An online round both players are in and someone has moved in: its options stay shut until it ends. */
	const inMatch = $derived(online && opponentPresent && gameState === State.Playing && !isEmptyBoard(board))
	const sendForfeit = () => {
		try {
			sendJson({ type: "forfeit" })
			return true
		} catch {
			error = "Could not forfeit"
			return false
		}
	}

	// Drop the ghost cursor as soon as its owner is no longer in the room.
	$effect(() => {
		if (opponentCursor && players.length && !players.some((p) => !p.id || p.id === opponentCursor?.id)) {
			opponentCursor = null
		}
	})
	let yourTurn = $derived(Boolean(
		roomCode &&
		youAre &&
		opponentPresent &&
		!awaitingStateAfterReset &&
		gameState === State.Playing &&
		((turn === Move.X && youAre === "X") || (turn === Move.O && youAre === "O"))
	))
	const opponent = $derived(players.find((p) => p.mark !== youAre))

	/** This page's own room, as the shared controls know one. */
	const room: RoomControls = {
		get code() {
			return roomCode
		},
		get opponent() {
			return opponent ? { id: opponent.id ?? "", name: opponent.name, seat: opponent.mark } : null
		},
		get error() {
			return error
		},
		get connecting() {
			return ws !== null && !connected
		},
		create: createRoom,
		join: joinRoom,
		leave: leaveRoom,
		forfeit: sendForfeit
	}

	// ----------------------------
	// Words
	// ----------------------------
	/** The side on the left of the score bar: yours, once you have one. */
	const near = $derived<Side>(myMark ?? "X")
	const nameFor = (mark: Side) =>
		local ? `Player ${mark === "X" ? 1 : 2}` : mark === near ? "You" : vsCpu ? "CPU" : (opponent?.name ?? "Waiting…")

	const seats = $derived(
		(near === "X" ? (["X", "O"] as const) : (["O", "X"] as const)).map((mark) => ({
			id: mark,
			name: (!local && mark === near && $playerName) || nameFor(mark),
			tag: vsCpu ? (mark === cpuSide ? "CPU" : "1P") : mark === "X" ? "1P" : "2P",
			tone: markTone(mark),
			active: gameState === State.Playing && turn === mark && !(online && !opponentPresent),
			out: gameState === State.Won && winner !== mark
		}))
	)

	const status = $derived.by(() => {
		if (online && !roomCode) return "Create or join a room"
		if (online && !opponentPresent) return "Waiting for opponent…"
		if (forfeitMark) return forfeitMark === youAre ? "You forfeited" : `${nameFor(forfeitMark)} forfeited`
		if (gameState === State.Draw) return "It's a draw"
		if (winner) return local ? `${nameFor(winner)} wins!` : winner === near ? "Three in a line — you win!" : `${nameFor(winner)} wins`
		const next: Side = turn === Move.O ? "O" : "X"
		if (local) return `${nameFor(next)} to play`
		return next === near ? "Your move" : vsCpu ? "CPU is thinking…" : `${nameFor(next)}'s move`
	})

	const result = $derived.by(() => {
		if (gameState === State.Playing) return null
		if (!winner) return { title: "Draw", tone: "tone-violet", line: "Nobody blinks." }
		const won = local || winner === near
		return {
			title: won && !local ? "You win" : `${nameFor(winner)} wins`,
			tone: markTone(winner),
			line: forfeitMark ? (forfeitMark === youAre ? "You forfeited." : `${nameFor(forfeitMark)} forfeited.`) : won ? "In your face!" : vsCpu ? "Beep boop. Again?" : "So close. Again?"
		}
	})

	const SIDES = [
		{ value: "X", label: "Play X" },
		{ value: "O", label: "Play O" }
	] as const
</script>


{#if debug.on}
	<DebugPanel
		status={`state: ${State[gameState].toLowerCase()}`}
		rows={[
			["mode", vsCpu ? `cpu · ${settings.level} · you ${settings.side}` : settings.mode],
			["turn", turn || "-"],
			["winner", winner ?? "-"],
			["room", roomCode ? `${roomCode} · you ${youAre ?? "?"}` : "-"],
			["players", players.length],
			["best result", bestOutlook]
		]}
		onReset={playAgain}
	>
		<p class="pt-1 text-base text-faint">Squares: W win · D draw · L loss, with perfect play from here.</p>
	</DebugPanel>
{/if}

<GameFrame game="tictactoe" kicker={roomCode ? `Room ${roomCode}` : "Noughts & crosses"} moreRows={1}>
	{#snippet top()}
		<Players {seats} {status}>
			{#snippet emblem(seat)}
				<span class="arc-glow text-(--tone)">
					{#if seat.id === "X"}<X size={30} strokeWidth={3} />{:else}<Circle size={26} strokeWidth={3} />{/if}
				</span>
			{/snippet}
		</Players>
	{/snippet}

	<div
		class="relative grid aspect-square w-(--board) grid-cols-3 grid-rows-3 gap-2 p-1 sm:gap-3"
		bind:this={boardEl}
		role="presentation"
		onpointermove={onBoardPointerMove}
		onpointerleave={onBoardPointerLeave}
	>
		{#each board as row, r}
			{#each row as col, c}
				<div
					data-rc={`${r}:${c}`}
					style={`--win-delay:${winDelayMs(r, c)}ms;`}
					class={`tile relative grid place-items-center border-2
						${gameState === State.Won && isWinningCell(r, c)
							? "win-tile border-neon-yellow bg-neon-yellow/15"
							: gameState === State.Won
								? "border-line bg-panel opacity-50"
								: "border-line bg-panel shadow-[inset_3px_3px_0_0_rgb(0_0_0/0.45)]"}`}
				>
					{#if debugOutlooks.has(`${r}:${c}`)}
						{@const o = debugOutlooks.get(`${r}:${c}`)!}
						<span class={`font-pixel pointer-events-none absolute top-1 left-1.5 z-10 text-[0.55rem] ${outlookBadge[o]}`} data-outlook={o}>
							{o === "win" ? "W" : o === "draw" ? "D" : "L"}
						</span>
					{/if}
					{#if col !== Move.Empty && solid}
						<span class="hidden">{col}</span>
					{:else if col !== Move.Empty}
						<Icon move={col} />
					{:else if gameState === State.Playing}
						{@const locked = local ? false : vsCpu ? turn !== settings.side : !roomCode || Boolean(youAre && !yourTurn)}
						<button
							type="button"
							onclick={(e) => onTile(r, c, e)}
							disabled={locked}
							aria-disabled={locked}
							aria-label={`Row ${r + 1}, column ${c + 1}`}
							class={`group grid h-full w-full place-items-center transition-colors
								${locked ? "cursor-not-allowed" : `hover:bg-(--tone)/10 focus-visible:bg-(--tone)/10 ${markTone(turn === Move.X ? "X" : "O")}`}`}
						>
							{#if !locked}
								<span class="grid h-full w-full place-items-center text-(--tone) opacity-0 group-hover:opacity-35 group-focus-visible:opacity-35" aria-hidden="true">
									{#if turn === Move.X}<X class="size-[70%]" strokeWidth={2.75} />{:else}<Circle class="size-[58%]" strokeWidth={2.75} />{/if}
								</span>
							{/if}
						</button>
					{/if}
				</div>
			{/each}
		{/each}

		{#if boardEl}
			<!-- The pieces in 3D; reaches above the board for their height. -->
			<Scene3D load={loadScene} data={sceneData} anchor={boardEl} class="absolute z-20" style="inset: -60px -24px 0 0;" onReady={(ok) => (solid = ok)} />
		{/if}

		{#if showWinLine && !solid}
			<svg class="winline" aria-hidden="true">
				<line x1={winLine.x1} y1={winLine.y1} x2={winLine.x2} y2={winLine.y2} class="winline-stroke" />
			</svg>
		{/if}

		{#if opponentCursor}
			<PeerCursor x={opponentCursor.x} y={opponentCursor.y} name={opponentCursor.name} tag={opponentCursor.mark} tone={markTone(opponentCursor.mark)} />
		{/if}
	</div>

	{#snippet overlay()}
		{#if vsCpu}
			<CoinGate coin={slot} fee={stakes.fee} prize={`Win ${stakes.prize} · draw ${stakes.draw}`} tone="tone-pink" />
		{/if}
		{#if result}
			<ResultCard {...result} coin={slot} fee={stakes.fee} bonus={onlineBonus} onagain={playAgain} disabled={awaitingStateAfterReset} />
		{/if}
	{/snippet}

	{#snippet controls()}
		<VersusOptions
			mode={settings.mode}
			modes={Object.values(OPPONENTS)}
			onmode={(mode) => updateSettings({ mode })}
			level={settings.level}
			onlevel={(level) => updateSettings({ level })}
			onnew={playAgain}
			{room}
			{inMatch}
		>
			{#if vsCpu}
				<Choice label="Play as" options={SIDES} value={settings.side} onpick={(side) => updateSettings({ side })} class="grow sm:basis-1/3" />
			{/if}
		</VersusOptions>
	{/snippet}

	{#snippet rules()}
		<p>Take turns to mark a square. Three in a line wins: across, down or diagonal.</p>
	{/snippet}
</GameFrame>

<style>
	.winline {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
		z-index: 30;
	}

	.winline-stroke {
		stroke: var(--color-neon-yellow);
		stroke-width: 8;
		stroke-linecap: square;
		vector-effect: non-scaling-stroke;
		filter: drop-shadow(3px 3px 0 #000) drop-shadow(0 0 10px rgb(255 212 59 / 0.6));
		stroke-dasharray: 1000;
		stroke-dashoffset: 1000;
		animation: draw-line 420ms steps(8, end) forwards, pulse-line 1.1s steps(1, end) 450ms infinite;
	}

	@keyframes draw-line {
		to {
			stroke-dashoffset: 0;
		}
	}

	@keyframes pulse-line {
		50% {
			opacity: 0.6;
		}
	}

	.win-tile {
		animation: win-pop 360ms steps(4, end) var(--win-delay, 0ms) both;
	}

	@keyframes win-pop {
		35% {
			transform: scale(1.08);
		}
	}
</style>
