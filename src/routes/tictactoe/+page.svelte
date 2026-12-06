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
	import { Icon } from "./components"
	import { onDestroy, onMount, tick, untrack } from "svelte"
	import { ArrowBigRight, ChevronDown, LoaderCircle } from "@lucide/svelte"
	import { browser } from "$app/env"
	import { incrementAchievementProgress, unlockAchievement } from "#lib/achievements.ts"

	const WS_CONNECTING = 0
	const WS_OPEN = 1

	onMount(() => {
		window.addEventListener("resize", onResize)
		console.info(`%c> Mounted`, "background-color:#1c68d4;color:white;padding:4rem;padding-block:0.5rem");
	})

	let boardEl = $state<HTMLElement | undefined>()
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
	// The arcade worker always opens a fresh round with X.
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
		const key = b.flat().map((cell) => cell || "-").join("")
		if (key === finishedBoardKey) return
		finishedBoardKey = key

		if (s === State.Won && me && w === me) {
			unlockAchievement("win-tictactoe")
			if (opponentThreatSeen) unlockAchievement("tictactoe-comeback-line")
			if (cornerOpeningThisRound) unlockAchievement("tictactoe-corner-pocket")
		}
		if (s === State.Draw) {
			unlockAchievement("draw-tictactoe")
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

	const cursorDotClass = (mark: "X" | "O") =>
		mark === "X" ? "bg-rose-400 shadow-rose-400/60" : "bg-emerald-400 shadow-emerald-400/60"

	const cursorBadgeClass = (mark: "X" | "O") =>
		mark === "X" ? "bg-rose-500/80 ring-rose-300/50" : "bg-emerald-500/80 ring-emerald-300/50"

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
	const evaluation = $derived(safeEvaluate(board))
	const winner = $derived(evaluation.winner ?? undefined)
	const gameState: State = $derived(evaluation.state)

	const winningKeys = $derived(evaluation.winningCells.map(([r, c]) => `${r}:${c}`))
	const winningKeySet = $derived(new Set(winningKeys))
	const winIndexByKey = $derived(new Map(winningKeys.map((k, i) => [k, i])))

	$effect.pre(() => {
		const s = gameState
		const w = evaluation.winner
		const b = board
		const me = youAre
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
</script>


<header class="relative mt-32 md:mt-0">
	<h1 class="flex flex-row gap-1 w-fit mx-auto font-impact font-medium text-4xl text-center my-16">
		<span class="-rotate-3 bg-linear-to-b from-rose-300 to-rose-400 bg-clip-text text-transparent">Tic</span>-<span class="rotate-1 bg-linear-to-b from-emerald-300 to-emerald-400 bg-clip-text text-transparent">Tac</span>-<span class="-rotate-2 bg-linear-to-b from-sky-300 to-sky-400 bg-clip-text text-transparent">Toe</span>
	</h1>

	{#if gameState === State.Won}
		<div class="-z-10 absolute -top-1/2 -translate-y-1/4 w-full text-center font-medium bg-linear-to-b from-emerald-500/75 to-neutral-900 bg-clip-text text-transparent">
			<h2 class="text-9xl font-impact">{winner} WON</h2>
		</div>
	{/if}

	{#if gameState === State.Draw}
		<div class="-z-10 absolute -top-1/2 -translate-y-1/4 w-full text-center font-medium bg-linear-to-b from-neutral-500/75 to-neutral-900 bg-clip-text text-transparent">
			<h2 class="text-9xl font-impact">DRAW</h2>
		</div>
	{/if}
</header>

<div class="grid lg:grid-cols-3">
	<div class="hidden lg:block justify-self-center my-auto relative">
		{#if gameState === State.Won}
			{#if winner === Move.X}
				<svg xmlns="http://www.w3.org/2000/svg" class="z-10 crown stroke-amber-500 absolute -top-6 left-2 -rotate-12" width="100" height="100" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<path d="m2 4 3 12h14l3-12-6 7-4-7-4 7-6-7zm3 16h14" />
				</svg>
				<svg xmlns="http://www.w3.org/2000/svg" class="winner" width="250" height="250" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<path d="M18 6 6 18" /><path d="m6 6 12 12" />
				</svg>
			{:else}
				<svg xmlns="http://www.w3.org/2000/svg" class="loser" width="250" height="250" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<path d="M18 6 6 18" /><path d="m6 6 12 12" />
				</svg>
			{/if}
		{/if}

		{#if gameState === State.Draw}
			<svg xmlns="http://www.w3.org/2000/svg" class="loser" width="250" height="250" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
				<path d="M18 6 6 18" /><path d="m6 6 12 12" />
			</svg>
		{/if}

		{#if gameState === State.Playing}
			{#if turn === Move.X}
				<div class="absolute right-0 rotate-45"><ChevronDown size="50" class="animate-bounce" /></div>
				<svg xmlns="http://www.w3.org/2000/svg" class="turn" width="250" height="250" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<path d="M18 6 6 18" /><path d="m6 6 12 12" />
				</svg>
			{:else}
				<svg xmlns="http://www.w3.org/2000/svg" width="250" height="250" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<path d="M18 6 6 18" /><path d="m6 6 12 12" />
				</svg>
			{/if}
		{/if}
	</div>

	<div
		class="relative w-fit mx-auto grid grid-cols-3 grid-rows-3 gap-0.5 bg-[#171717] border border-white rounded-xl overflow-hidden"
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
					class={`tile relative h-[100px] p-2 flex justify-center items-center aspect-square transition
						${gameState === State.Won && isWinningCell(r, c) ? "bg-amber-200/70 win-tile" : gameState === State.Won ? "bg-neutral-400/60 dim-tile" : "bg-neutral-400"}`}
				>
					{#if gameState === State.Won && isWinningCell(r, c)}
						<div class="absolute inset-1 rounded-md ring-4 ring-amber-400 shadow-lg shadow-amber-400/30 pointer-events-none win-ring"></div>
					{/if}

					{#if col !== Move.Empty}
						<Icon move={col} />
					{:else if gameState === State.Playing}
						<button
							type="button"
							onclick={() => sendMove(r, c)}
							disabled={Boolean(roomCode && youAre && !yourTurn)}
							aria-disabled={Boolean(roomCode && youAre && !yourTurn)}
							class={`h-full w-full rounded-md hover:bg-slate-500/50 focus-visible:bg-slate-500/50 hover:shadow-lg focus-visible:shadow-lg hover:border focus-visible:border focus-visible:ring-0 border-slate-800/50 animate-pulse
								${roomCode && youAre && !yourTurn ? "opacity-60 cursor-not-allowed" : ""}`}
						>
							<span class="hidden">ROW {r + 1} :: COL {c + 1}</span>
						</button>
					{/if}
				</div>
			{/each}
		{/each}

		{#if showWinLine}
			<svg class="winline" aria-hidden="true">
				<line x1={winLine.x1} y1={winLine.y1} x2={winLine.x2} y2={winLine.y2} class="winline-stroke" />
			</svg>
		{/if}

		{#if opponentCursor}
			<div class="absolute inset-0 pointer-events-none" aria-hidden="true">
				<div
					class="absolute flex items-center gap-2"
					style={`left:${opponentCursor.x * 100}%; top:${opponentCursor.y * 100}%; transform:translate(0,-50%);`}
				>
					<div class={`h-2.5 w-2.5 rounded-full shadow-sm ${cursorDotClass(opponentCursor.mark)}`}></div>
					<div class="flex items-center gap-1 px-2 py-1 rounded-md bg-neutral-800/50 text-white text-xs whitespace-nowrap">
						<span
							class={`inline-flex items-center justify-center h-4 min-w-4 px-1 rounded-sm text-[10px] font-bold ring-1 ${cursorBadgeClass(opponentCursor.mark)}`}
						>
							{opponentCursor.mark}
						</span>
						<span>{opponentCursor.name}</span>
					</div>
				</div>
			</div>
		{/if}

		{#if gameState !== State.Playing}
			<div class="absolute inset-0 flex items-center justify-center">
				<div class="absolute inset-0 bg-black/50 rounded-xl"></div>
				<div class="relative z-10 w-[min(28rem,90vw)] rounded-xl bg-neutral-950/80 ring-1 ring-neutral-700 p-6 text-center">
					<div class="font-impact text-4xl">
						In your face!
					</div>
					<div class="mt-5 flex items-center justify-center gap-3">
						<button
							type="button"
							onclick={sendReset}
							disabled={awaitingStateAfterReset}
							class="px-4 py-2 rounded-md text-white bg-indigo-500 ring-1 ring-indigo-300 hover:ring-2 active:scale-95 transition disabled:opacity-60"
						>
							Play Again
						</button>
					</div>
				</div>
			</div>
		{/if}
	</div>

	<div class="hidden lg:block justify-self-center my-auto relative">
		{#if gameState === State.Won}
			{#if winner === Move.O}
				<svg xmlns="http://www.w3.org/2000/svg" class="z-10 crown stroke-amber-500 absolute -top-8 right-2 rotate-12" width="100" height="100" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<path d="m2 4 3 12h14l3-12-6 7-4-7-4 7-6-7zm3 16h14" />
				</svg>
				<svg xmlns="http://www.w3.org/2000/svg" class="winner" width="250" height="250" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<circle cx="12" cy="12" r="10" />
				</svg>
			{:else}
				<svg xmlns="http://www.w3.org/2000/svg" class="loser" width="250" height="250" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<circle cx="12" cy="12" r="10" />
				</svg>
			{/if}
		{/if}

		{#if gameState === State.Draw}
			<svg xmlns="http://www.w3.org/2000/svg" class="loser" width="250" height="250" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
				<circle cx="12" cy="12" r="10" />
			</svg>
		{/if}

		{#if gameState === State.Playing}
			{#if turn === Move.O}
				<div class="absolute -rotate-45"><ChevronDown size="50" class="animate-bounce" /></div>
				<svg xmlns="http://www.w3.org/2000/svg" class="turn" width="250" height="250" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<circle cx="12" cy="12" r="10" />
				</svg>
			{:else}
				<svg xmlns="http://www.w3.org/2000/svg" width="250" height="250" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<circle cx="12" cy="12" r="10" />
				</svg>
			{/if}
		{/if}
	</div>
</div>

<div class="w-[50%] mx-auto mt-10 flex flex-col gap-3">
	<div class="flex flex-col flex-wrap items-center gap-3">
		<div class="flex flex-row gap-1 text-sm text-neutral-300">
			<div class="font-semibold">{me}</div>
			<div class="text-neutral-400">{opponent ? `vs ${opponent}` : "Waiting for opponent…"}</div>
		</div>
		<div class="flex flex-col lg:flex-row items-center justify-center gap-2">
			<button
				class="flex flex-row items-center gap-2 px-4 py-2 rounded-md text-white bg-indigo-500 ring-1 ring-indigo-300 hover:ring-2 active:scale-95 transition disabled:opacity-60"
				onclick={async (e) => {
					e.preventDefault()
					if (!roomCode) await createRoom()
					else await copyRoomCode()
				}}
				disabled={!connected && ws?.readyState === WS_CONNECTING}
			>
				{#if roomCode}
					<span class="tracking-[0.25em] uppercase font-mono">{roomCode}</span>
				{:else}
					{#if ws?.readyState === WS_CONNECTING}
						<LoaderCircle size="16" class="animate-spin" />
					{/if}
					Create Room
				{/if}
			</button>
			<div class={`${roomCode && "hidden"} my-3 w-3/4 lg:w-fit flex items-center gap-2`}>
				<div class="flex-1 border-t border-slate-300/70"></div>
					<span class="shrink-0 text-xs font-semibold uppercase tracking-widest text-slate-500 dark:text-slate-300/70">
                        OR
                    </span>
				<div class="flex-1 border-t border-slate-300/70"></div>
			</div>
			<div class={`${roomCode && "hidden"} flex items-stretch gap-2`}>
				<input
					class="w-44 px-3 py-2 rounded-md bg-neutral-800 text-white outline-hidden ring-1 ring-neutral-700 focus:ring-2 focus:ring-indigo-400 tracking-[0.35em] text-center uppercase"
					placeholder="CODE"
					value={joinCode}
					oninput={onJoinInput}
					maxlength="6"
					autocomplete="off"
					autocapitalize="characters"
					spellcheck={false}
				/>
				<button
					class="flex flex-row items-center gap-2 px-4 py-2 rounded-md text-white bg-indigo-500 ring-1 ring-indigo-300 hover:ring-2 active:scale-95 transition disabled:opacity-60"
					onclick={joinRoom}
					disabled={joinCode.length !== 6}
				>
					<ArrowBigRight size={16} />
				</button>
			</div>
		</div>
	</div>

	{#if error}
		<div class="text-sm text-red-300" tabindex="-1" bind:this={statusEl}>{error}</div>
	{/if}
</div>

<style>
	:global(body) {
		background-color: #171717;
		color: #cccccc;
	}

	.turn {
		filter: drop-shadow(0 0 0.75rem white);
	}

	.winner {
		filter: drop-shadow(0 0 0.75rem green);
	}

	.loser {
		filter: drop-shadow(0 0 0.75rem red);
	}

	.crown {
		filter: drop-shadow(0 0 0.75rem gold);
	}

	.winline {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
		z-index: 30;
	}

	.winline-stroke {
		stroke: rgba(251, 191, 36, 0.98);
		stroke-width: 10;
		stroke-linecap: round;
		vector-effect: non-scaling-stroke;
		filter: drop-shadow(0 0 12px rgba(251, 191, 36, 0.35));
		stroke-dasharray: 1000;
		stroke-dashoffset: 1000;
		animation: draw-line 420ms ease-out forwards, pulse-line 1.2s ease-in-out 450ms infinite;
	}

	@keyframes draw-line {
		to {
			stroke-dashoffset: 0;
		}
	}

	@keyframes pulse-line {
		0%,
		100% {
			opacity: 0.9;
		}
		50% {
			opacity: 0.55;
		}
	}

	.dim-tile {
		filter: saturate(0.95);
	}

	.win-tile {
		will-change: transform, filter;
		animation: win-pop 380ms cubic-bezier(0.2, 0.9, 0.2, 1) var(--win-delay, 0ms) both;
	}

	.win-ring {
		z-index: 26;
	}

	@keyframes win-pop {
		0% {
			transform: scale(1);
		}
		35% {
			transform: scale(1.06);
		}
		70% {
			transform: scale(0.99);
		}
		100% {
			transform: scale(1);
		}
	}
</style>
