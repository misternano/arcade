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
	import { ArrowBigRight, Circle, Copy, Cpu, Crown, Flag, Globe, LoaderCircle, LogOut, RotateCcw, Users, X } from "@lucide/svelte"
	import { browser } from "$app/env"
	import { incrementAchievementProgress, unlockAchievement } from "#lib/achievements.ts"
	import { STORAGE_KEYS, readJsonStorage, writeJsonStorage } from "#lib/storage.ts"
	import { debugFlag } from "#lib/debugFlag.svelte.ts"
	import { Token, CoinGate, DebugPanel, PeerCursor } from "../components"
	import { coinSlot } from "#lib/coinSlot.svelte.ts"
	import { ECONOMY } from "#lib/economy.ts"
	import { earn } from "#lib/wallet.ts"
	import Scene3D from "#lib/three/Scene3D.svelte"
	import type { TicTacToeData } from "./lib/scene3d"

	const WS_CONNECTING = 0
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
	let statusEl = $state<HTMLElement | undefined>()

	const focusNextAvailableTile = () => {
		const nextTile = boardEl?.querySelector?.(
			"button[aria-disabled='false'],button:not([aria-disabled])"
		) as HTMLElement | null
		if (nextTile) nextTile.focus()
		else statusEl?.focus?.()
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

	let userName = $state("")
	const rnd3 = () => String(Math.floor(100 + Math.random() * 900))
	const newUserName = () => `User #${rnd3()}`

	let roomCode = $state("")
	let joinCode = $state("")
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
				if (ev.name) userName = ev.name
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

	const ensureUser = () => {
		if (!userName) userName = newUserName()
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
		try {
			ensureUser()
			error = ""
			await connectToRoom(generateRoomCode())
		} catch {
			error = "Could not connect to server"
		}
	}

	const joinRoom = async () => {
		error = ""
		ensureUser()
		const code = normalizeRoomCode(joinCode)
		joinCode = code
		if (code.length !== ROOM_CODE_LENGTH) {
			error = `Enter a ${ROOM_CODE_LENGTH}-character code`
			return
		}
		try {
			await connectToRoom(code)
		} catch {
			// The worker answers a full room with HTTP 409, which the browser only reports as a failed socket.
			error = "Could not join — the room may be full or the server unreachable"
		}
	}

	const copyRoomCode = async () => {
		try {
			await navigator.clipboard.writeText(roomCode)
		} catch {}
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
		forfeitAsk = false
		resetRoundTracking()
		error = ""
	}

	const leaveRoom = () => {
		clearReconnect()
		closeSocket()
		roomCode = ""
		joinCode = ""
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
	const cpuGateNote = $derived(`Win ${stakes.prize}` + (stakes.draw ? ` · draw pays ${stakes.draw}` : ""))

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

	const onJoinInput = (e: Event) => {
		joinCode = normalizeRoomCode((e.currentTarget as HTMLInputElement).value)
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
	const cpuWon = $derived(vsCpu && gameState === State.Won && winner === cpuSide)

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

	/** The result card waits a beat so the winning pieces can lift first. */
	let resultShown = $state(false)
	$effect(() => {
		if (gameState === State.Playing) {
			resultShown = false
			return
		}
		const quick = !solid || window.matchMedia("(prefers-reduced-motion: reduce)").matches
		const id = setTimeout(() => (resultShown = true), quick ? 0 : 900)
		return () => clearTimeout(id)
	})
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
	/** Forfeiting asks once more before giving the round away. */
	let forfeitAsk = $state(false)
	$effect(() => {
		if (!inMatch) forfeitAsk = false
	})
	const sendForfeit = () => {
		forfeitAsk = false
		try {
			sendJson({ type: "forfeit" })
		} catch {
			error = "Could not forfeit"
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
	let me = $derived(youAre ? players.find((p) => p.mark === youAre)?.name ?? userName : userName)
	let opponent = $derived(youAre ? players.find((p) => p.mark !== youAre)?.name : undefined)
	const nameFor = (mark: "X" | "O") =>
		vsCpu ? (mark === settings.side ? "You" : `CPU · ${settings.level}`) :
		local ? `Player ${mark === "X" ? 1 : 2}` :
		players.find((p) => p.mark === mark)?.name ?? (roomCode ? (youAre === mark ? userName : "Waiting…") : `Player ${mark}`)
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

<main class="min-h-screen px-5 pt-28 pb-16 md:pt-14">
	<header class="mx-auto mb-10 max-w-5xl text-center">
		<p class="font-pixel-label arc-glow text-[0.55rem] text-neon-cyan">&gt; {roomCode ? `Room ${roomCode}` : vsCpu ? "vs CPU" : local ? "Local versus" : "Online versus"}</p>
		<h1 class="arc-title tone-pink mt-4 text-3xl sm:text-5xl">Tic-Tac-Toe</h1>
	</header>

	{#snippet playerCard(mark: "X" | "O")}
		{@const isWinner = gameState === State.Won && winner === mark}
		{@const isLoser = gameState === State.Won && winner !== mark}
		{@const isTurn = gameState === State.Playing && turn === mark}
		<div
			class={`arc-panel relative flex flex-col items-center gap-2 p-3 text-center transition-opacity lg:w-56 lg:p-5 ${isTurn || isWinner ? markTone(mark) : ""} ${isLoser ? "opacity-50" : ""}`}
		>
			{#if isWinner}
				<span class="absolute -top-5 text-neon-yellow arc-glow" aria-hidden="true"><Crown size={34} strokeWidth={2.5} class="fill-neon-yellow/30" /></span>
			{/if}
			<span class={`arc-glow ${mark === "X" ? "text-neon-pink" : "text-neon-cyan"}`}>
				{#if mark === "X"}
					<X class="size-12 lg:size-32" strokeWidth={2.75} />
				{:else}
					<Circle class="size-12 lg:size-32" strokeWidth={2.75} />
				{/if}
			</span>
			<span class="w-full truncate text-xl leading-tight text-phosphor">{nameFor(mark)}</span>
			<span class="flex flex-wrap items-center justify-center gap-1.5">
				{#if myMark === mark}<span class="arc-chip tone-yellow">You</span>{:else if vsCpu}<span class="arc-chip tone-violet">CPU</span>{/if}
				{#if isWinner}
					<span class="arc-chip tone-yellow">Winner</span>
				{:else if isLoser}
					<span class="arc-chip tone-red">K.O.</span>
				{:else if gameState === State.Draw}
					<span class="arc-chip">Draw</span>
				{:else if isTurn}
					<span class="arc-chip animate-blink">▶ Turn</span>
				{:else}
					<span class="arc-chip opacity-0" aria-hidden="true">Wait</span>
				{/if}
			</span>
		</div>
	{/snippet}

	<div class="mx-auto grid max-w-5xl grid-cols-2 items-center gap-5 lg:grid-cols-[1fr_auto_1fr] lg:gap-10">
		<div class="lg:justify-self-end">{@render playerCard("X")}</div>

		<div
			class="arc-panel relative col-span-2 row-start-2 mx-auto grid w-fit grid-cols-3 grid-rows-3 gap-2 p-3 lg:col-span-1 lg:col-start-2 lg:row-start-1"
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
						class={`tile relative grid size-24 place-items-center border-2 sm:size-28
							${gameState === State.Won && isWinningCell(r, c)
								? "win-tile border-neon-yellow bg-neon-yellow/15"
								: gameState === State.Won
									? "border-line bg-ink opacity-50"
									: "border-line bg-ink shadow-[inset_3px_3px_0_0_rgb(0_0_0/0.6)]"}`}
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
								class={`group grid h-full w-full place-items-center transition-colors
									${locked ? "cursor-not-allowed" : `hover:bg-(--tone)/10 focus-visible:bg-(--tone)/10 ${markTone(turn === Move.X ? "X" : "O")}`}`}
							>
								{#if !locked}
									<span class="text-(--tone) opacity-0 group-hover:opacity-35 group-focus-visible:opacity-35" aria-hidden="true">
										{#if turn === Move.X}<X class="size-16 sm:size-20" strokeWidth={2.75} />{:else}<Circle class="size-14 sm:size-16" strokeWidth={2.75} />{/if}
									</span>
								{/if}
								<span class="hidden">ROW {r + 1} :: COL {c + 1}</span>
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

			{#if vsCpu}
				<CoinGate {slot} fee={stakes.fee} prize={cpuGateNote} tone="tone-pink" />
			{/if}

			{#if gameState !== State.Playing && resultShown}
				<div class="absolute inset-0 z-50 grid place-items-center p-3">
					<div class="absolute inset-0 bg-ink/70"></div>
					<div class={`arc-panel animate-pop-in relative w-full p-5 text-center ${gameState === State.Won ? (winner === Move.X ? "tone-pink" : "tone-cyan") : "tone-violet"}`}>
						<h2 class="arc-title text-xl text-(--tone) sm:text-2xl">
							{gameState !== State.Won ? "Draw" : vsCpu ? (cpuWon ? "CPU wins" : "You win") : local && winner ? `${nameFor(winner)} wins` : `${winner} wins`}
						</h2>
						<p class="mt-2 text-2xl leading-none text-phosphor">
							{forfeitMark ? (forfeitMark === youAre ? "You forfeited." : `${nameFor(forfeitMark)} forfeited.`) : gameState !== State.Won ? "Nobody blinks." : cpuWon ? "Beep boop. Again?" : "In your face!"}
						</p>
						{#if (vsCpu && slot.paid) || onlineBonus}
							{@const got = vsCpu ? (slot.won ?? 0) : onlineBonus}
							<p class={`mt-3 flex items-center justify-center gap-1.5 text-xl leading-none ${got ? "text-neon-lime" : "text-neon-red"}`}>
								<Token size={14} class="fill-current" /> {got ? `+${got} tokens` : `−${stakes.fee} tokens`}
							</p>
						{/if}
						<button
							type="button"
							onclick={playAgain}
							disabled={awaitingStateAfterReset}
							class="arc-btn tone-yellow mt-5"
						>
							Play Again{vsCpu && slot.paid ? ` · ${stakes.fee}` : ""}
						</button>
					</div>
				</div>
			{/if}
		</div>

		<div class="lg:justify-self-start">{@render playerCard("O")}</div>
	</div>

	<section class="arc-panel tone-pink mx-auto mt-10 flex w-full max-w-2xl flex-col items-center gap-4 p-5" aria-label="Game options">
		<!-- Shut while an online round is under way: forfeit it first. -->
		<fieldset class="contents" disabled={inMatch}>
		<div class="flex flex-wrap justify-center gap-2" role="group" aria-label="Opponent">
			<button
				type="button"
				class={`arc-btn ${vsCpu ? "tone-pink" : "arc-btn-ghost tone-pink"}`}
				aria-pressed={vsCpu}
				onclick={() => !vsCpu && updateSettings({ mode: "cpu" })}
			>
				<Cpu size={14} strokeWidth={2.5} /> vs CPU
			</button>
			<button
				type="button"
				class={`arc-btn ${local ? "tone-pink" : "arc-btn-ghost tone-pink"}`}
				aria-pressed={local}
				onclick={() => !local && updateSettings({ mode: "local" })}
			>
				<Users size={14} strokeWidth={2.5} /> 2 Players
			</button>
			<button
				type="button"
				class={`arc-btn ${online ? "tone-pink" : "arc-btn-ghost tone-pink"}`}
				aria-pressed={online}
				onclick={() => !online && updateSettings({ mode: "online" })}
			>
				<Globe size={14} strokeWidth={2.5} /> Online
			</button>
		</div>
		</fieldset>

		{#if vsCpu}
			<div class="flex flex-wrap items-center justify-center gap-3">
				<div class="flex gap-2" role="group" aria-label="CPU level">
					{#each ["easy", "hard"] as const as level (level)}
						<button
							type="button"
							class={`arc-btn px-3 ${settings.level === level ? "tone-violet" : "arc-btn-ghost tone-violet"}`}
							aria-pressed={settings.level === level}
							onclick={() => settings.level !== level && updateSettings({ level })}
						>
							{level}
						</button>
					{/each}
				</div>
				<div class="flex gap-2" role="group" aria-label="Play as">
					{#each ["X", "O"] as const as side (side)}
						<button
							type="button"
							class={`arc-btn px-3 ${settings.side === side ? markTone(side) : `arc-btn-ghost ${markTone(side)}`}`}
							aria-pressed={settings.side === side}
							onclick={() => settings.side !== side && updateSettings({ side })}
						>
							Play {side}
						</button>
					{/each}
				</div>
				<button type="button" class="arc-btn tone-yellow" onclick={() => newRound()}>
					<RotateCcw size={14} strokeWidth={2.5} /> New game
				</button>
			</div>
			<p class="font-pixel-label text-center text-[0.5rem] text-faint">X moves first</p>
		{:else if local}
			<button type="button" class="arc-btn tone-yellow" onclick={() => newRound()}>
				<RotateCcw size={14} strokeWidth={2.5} /> New game
			</button>
			<p class="font-pixel-label text-center text-[0.5rem] text-faint">Take turns on this screen · X moves first</p>
		{:else}
			<p class="text-center text-xl leading-tight text-dim">
				<span class="text-phosphor">{me}</span>
				<span>{opponent ? `vs ${opponent}` : "Waiting for opponent…"}</span>
			</p>
			<div class="flex flex-col flex-wrap items-center justify-center gap-4 sm:flex-row">
				<button
					class={roomCode ? "arc-btn arc-btn-ghost" : "arc-btn"}
					onclick={async (e) => {
						e.preventDefault()
						if (!roomCode) await createRoom()
						else await copyRoomCode()
					}}
					disabled={!connected && ws?.readyState === WS_CONNECTING}
					title={roomCode ? "Copy room code" : undefined}
				>
					{#if roomCode}
						<span class="text-sm tracking-[0.3em]" data-room-code>{roomCode}</span>
						<Copy size={14} strokeWidth={2.5} />
					{:else}
						{#if ws?.readyState === WS_CONNECTING}
							<LoaderCircle size="14" class="animate-spin" />
						{/if}
						Create Room
					{/if}
				</button>
				{#if !roomCode}
					<span class="font-pixel-label text-[0.5rem] text-faint">— or —</span>
					<div class="flex items-stretch gap-2">
						<input
							class="arc-input w-40 px-3 py-1.5 text-center tracking-[0.35em] uppercase"
							placeholder="CODE"
							aria-label="Room code"
							value={joinCode}
							oninput={onJoinInput}
							maxlength="6"
							autocomplete="off"
							autocapitalize="characters"
							spellcheck={false}
						/>
						<button
							class="arc-btn px-3"
							onclick={joinRoom}
							disabled={joinCode.length !== 6}
							aria-label="Join room"
						>
							<ArrowBigRight size={16} strokeWidth={2.5} />
						</button>
					</div>
				{:else if !inMatch}
					<button type="button" class="arc-btn arc-btn-ghost tone-red" onclick={leaveRoom}>
						<LogOut size={14} strokeWidth={2.5} /> Leave
					</button>
				{:else if !forfeitAsk}
					<button type="button" class="arc-btn arc-btn-ghost tone-red" onclick={() => (forfeitAsk = true)} data-forfeit>
						<Flag size={14} strokeWidth={2.5} /> Forfeit
					</button>
				{/if}
			</div>
			{#if inMatch && forfeitAsk}
				<div class="arc-panel tone-red animate-pop-in flex flex-col items-center gap-3 p-4 text-center" role="group" aria-label="Forfeit the match">
					<p class="text-xl leading-tight text-phosphor">Give up this round? {opponent ?? "Your opponent"} wins.</p>
					<div class="flex flex-wrap justify-center gap-2.5">
						<button type="button" class="arc-btn tone-red" onclick={sendForfeit} data-forfeit-confirm>
							<Flag size={14} strokeWidth={2.5} /> Forfeit
						</button>
						<button type="button" class="arc-btn arc-btn-ghost tone-violet" onclick={() => (forfeitAsk = false)}>Keep playing</button>
					</div>
				</div>
			{:else if inMatch}
				<p class="font-pixel-label text-center text-[0.5rem] leading-loose text-faint">Match in progress · forfeit to change the game or leave</p>
			{/if}

		{/if}

		{#if error}
			<p class="text-center text-xl leading-tight text-neon-red" role="alert" tabindex="-1" bind:this={statusEl}>&gt; {error}</p>
		{/if}
	</section>
</main>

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
