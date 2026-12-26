<script lang="ts">
	import { onDestroy, onMount } from "svelte"
	import { Cpu, Eye, Globe, RotateCcw, RotateCw, Shuffle, Trash2, Users } from "@lucide/svelte"
	import {
		SHIPS,
		allSunk,
		canPlace,
		cellsOf,
		coord,
		cpuTarget,
		fire,
		intelOf,
		isFleetComplete,
		isSunk,
		newSea,
		place,
		placementCells,
		randomFleet,
		shipAt,
		shipById,
		sunkShips,
		type Cell,
		type CpuLevel,
		type Mark,
		type Orientation,
		type Placement,
		type Sea as SeaState,
		type ShipId
	} from "./lib/game"
	import type { CellLook } from "./lib/view"
	import Sea from "./components/Sea.svelte"
	import { unlockAchievement } from "#lib/achievements.ts"
	import { STORAGE_KEYS, readJsonStorage, writeJsonStorage } from "#lib/storage.ts"
	import { GameRoom, isRecord } from "#lib/gameRoom.svelte.ts"
	import { debugFlag } from "#lib/debugFlag.svelte.ts"
	import { Token, DebugPanel, HowToPlay, RoomPanel } from "../components"
	import { coinSlot } from "#lib/coinSlot.svelte.ts"
	import { ECONOMY } from "#lib/economy.ts"
	import { tokens, earn, topUpIfLow } from "#lib/wallet.ts"

	type Player = 0 | 1
	type Mode = "cpu" | "local" | "online"
	type Settings = { mode: Mode; level: CpuLevel }
	type Phase = "placing" | "battle" | "over"
	type Stats = { shots: number; hits: number; streak: number }

	const SETTINGS_KEY = STORAGE_KEYS.games.battleship.settings
	const CPU: Player = 1
	const CPU_DELAY_MS = 650
	const other = (p: Player): Player => (p === 0 ? 1 : 0)
	const freshStats = (): [Stats, Stats] => [{ shots: 0, hits: 0, streak: 0 }, { shots: 0, hits: 0, streak: 0 }]

	let settings = $state<Settings>({ mode: "cpu", level: "easy" })
	let phase = $state<Phase>("placing")
	let seas = $state.raw<[SeaState, SeaState]>([newSea([]), newSea([])])
	let stats = $state.raw<[Stats, Stats]>(freshStats())
	let shooter = $state<Player>(0)
	let starter: Player = 0
	let winner = $state<Player | null>(null)

	// Placement
	let placer = $state<Player>(0)
	let fleet = $state.raw<Placement[]>([])
	let selected = $state<ShipId | null>(SHIPS[0].id)
	let orient = $state<Orientation>("h")
	let hover = $state<Cell | null>(null)
	let shuffled = false

	// Pass-and-play: after a shot (or a finished fleet) the screen is hidden until the next player is ready.
	let awaitingPass = $state(false)
	let handoff = $state<{ to: Player; next: "placing" | "battle" } | null>(null)

	let log = $state("")
	/** Debug mode (localStorage `battleship:debug` or `arcade:debug` = "1") reveals the enemy fleet. */
	const debug = debugFlag("battleship")
	let last = $state<{ sea: Player; r: number; c: number } | null>(null)

	// ---------- online ----------

	type Shots = ReadonlyArray<ReadonlyArray<Mark | null>>
	type LastShot = { shooter: Player; r: number; c: number; mark: Mark; sunk: ShipId | null }
	type OnlineView = {
		you: Player
		phase: Phase
		ready: [boolean, boolean]
		fleet: Placement[] | null
		ownShots: Shots
		enemyShots: Shots
		enemyFleet: Placement[]
		shooter: Player
		winner: Player | null
		stats: [Stats, Stats]
		last: LastShot | null
		/** The player who gave the round up, if one did. */
		forfeit: Player | null
	}

	const asPlayer = (v: unknown): Player | null => (v === 0 || v === 1 ? v : null)
	const isShots = (v: unknown): v is Shots =>
		Array.isArray(v) && v.every((row) => Array.isArray(row) && row.every((x) => x === null || x === "hit" || x === "miss"))
	const isFleet = (v: unknown): v is Placement[] =>
		Array.isArray(v) && v.every((p) => isRecord(p) && SHIPS.some((s) => s.id === p.id) && typeof p.r === "number" && typeof p.c === "number" && (p.o === "h" || p.o === "v"))
	const isStats = (v: unknown): v is Stats => isRecord(v) && typeof v.shots === "number" && typeof v.hits === "number" && typeof v.streak === "number"

	const parseView = (m: Record<string, unknown>): OnlineView | null => {
		const you = asPlayer(m.you)
		const shooterSeat = asPlayer(m.shooter)
		if (you === null || shooterSeat === null) return null
		if (m.phase !== "placing" && m.phase !== "battle" && m.phase !== "over") return null
		if (!isShots(m.ownShots) || !isShots(m.enemyShots) || !isFleet(m.enemyFleet)) return null
		if (m.fleet !== null && !isFleet(m.fleet)) return null
		if (!Array.isArray(m.stats) || m.stats.length !== 2 || !m.stats.every(isStats)) return null
		const ready = Array.isArray(m.ready) ? m.ready : []
		const raw = isRecord(m.last) ? m.last : null
		const lastShooter = asPlayer(raw?.shooter)
		const last: LastShot | null =
			raw && lastShooter !== null && (raw.mark === "hit" || raw.mark === "miss")
				? {
						shooter: lastShooter,
						r: Number(raw.r),
						c: Number(raw.c),
						mark: raw.mark,
						sunk: SHIPS.find((s) => s.id === raw.sunk)?.id ?? null
					}
				: null
		return {
			you,
			phase: m.phase,
			ready: [ready[0] === true, ready[1] === true],
			fleet: m.fleet,
			ownShots: m.ownShots,
			enemyShots: m.enemyShots,
			enemyFleet: m.enemyFleet,
			shooter: shooterSeat,
			winner: asPlayer(m.winner),
			stats: [m.stats[0] as Stats, m.stats[1] as Stats],
			last,
			forfeit: asPlayer(m.forfeit)
		}
	}

	const totalShots = (v: OnlineView) => v.stats[0].shots + v.stats[1].shots

	const onView = (next: OnlineView, previous: OnlineView | null) => {
		const them = other(next.you)
		const own = newSea(next.fleet ?? [])
		const enemy = newSea(next.enemyFleet)
		const pair: [SeaState, SeaState] = [own, own]
		pair[next.you] = { fleet: own.fleet, shots: next.ownShots }
		pair[them] = { fleet: enemy.fleet, shots: next.enemyShots }
		seas = pair
		phase = next.phase
		shooter = next.shooter
		winner = next.winner
		stats = next.stats
		last = next.last ? { sea: other(next.last.shooter), r: next.last.r, c: next.last.c } : null
		if (next.phase === "placing" && next.fleet) fleet = next.fleet

		// Score achievements once per shot, only for this player's own shots.
		const fresh = previous && totalShots(next) === totalShots(previous) + 1
		if (fresh && next.last?.shooter === next.you && next.last.mark === "hit") {
			unlockAchievement("battleship-first-blood")
			if (next.stats[next.you].streak >= 3) unlockAchievement("battleship-hot-streak")
		}
		if (fresh && next.phase === "over" && next.winner !== null) recordWin(next.winner)
		// A forfeit ends the round without a shot.
		if (next.forfeit !== null && previous && previous.forfeit === null && next.winner !== null) recordWin(next.winner)
	}

	const room = new GameRoom<OnlineView>("battleship", parseView, onView)
	const online = $derived(settings.mode === "online")
	const you = $derived<Player>(room.view?.you ?? 0)
	const fleetSent = $derived(online && room.view?.phase === "placing" && room.view.ready[room.view.you])
	/** The player who forfeited the online round, if one did. */
	const forfeited = $derived(online ? (room.view?.forfeit ?? null) : null)
	/** An online battle both players are in: its options stay shut until it ends (or someone forfeits). */
	const inMatch = $derived(online && room.full && room.view?.phase === "battle")

	onDestroy(() => room.leave())

	// Online, in battle, the defender watches where the shooter is aiming: the shooter's pointer over the
	// enemy sea shows on the defender's own fleet. Never while placing, so nobody sees where ships go.
	const sharingAim = $derived(online && phase === "battle")
	const onEnemyAim = (at: { x: number; y: number } | null) => {
		if (!sharingAim) return
		if (at) room.aim(at.x, at.y)
		else room.unaim()
	}
	$effect(() => {
		if (!sharingAim) room.unaim()
	})
	const enemyAim = $derived(sharingAim && room.peerCursor ? { ...room.peerCursor, tag: "AIM", tone: "tone-red" } : null)

	const isHuman = (p: Player) => settings.mode === "local" || p !== CPU
	const nameOf = (p: Player) =>
		settings.mode === "cpu"
			? p === 0 ? "You" : "CPU"
			: online
				? p === you ? "You" : (room.opponent?.name ?? "Opponent")
				: `Player ${p + 1}`
	const cpuTurn = $derived(phase === "battle" && settings.mode === "cpu" && shooter === CPU)

	/** Whose screen this is: the human in CPU games, your seat online, otherwise whoever is placing or shooting. */
	const viewer = $derived<Player>(settings.mode === "cpu" ? 0 : online ? you : phase === "placing" ? placer : shooter)
	const target = $derived<Player>(other(viewer))

	const resetPlacement = (p: Player) => {
		placer = p
		fleet = []
		selected = SHIPS[0].id
		orient = "h"
		shuffled = false
	}

	// Tokens: against the CPU, placing ships is free and "Start battle" takes the entry fee (by level); a
	// win pays the prize, and leaving a battle part-way loses the stake. Hot-seat games are free; beating
	// someone online pays a flat bonus.
	const slot = coinSlot("Battleship")
	const stakes = $derived(ECONOMY.battleship[settings.level])
	const canAffordFee = $derived($tokens >= stakes.fee)
	let onlineBonus = $state(0)

	const newGame = (change?: Partial<Settings>, alternate = false) => {
		slot.settle(0)
		slot.reset()
		topUpIfLow()
		onlineBonus = 0
		if (change) {
			if (change.mode && change.mode !== "online") room.leave()
			settings = { ...settings, ...change }
			writeJsonStorage(SETTINGS_KEY, settings)
		}
		// Online, the room deals new rounds (alternating who fires first) and both players see them.
		if (settings.mode === "online" && room.code) {
			room.send({ type: "reset" })
			return
		}
		starter = alternate ? other(starter) : 0
		phase = "placing"
		seas = [newSea([]), newSea([])]
		stats = freshStats()
		winner = null
		awaitingPass = false
		handoff = null
		last = null
		log = "Place your fleet"
		resetPlacement(0)
	}

	onMount(() => {
		const saved = readJsonStorage<Partial<Settings> | null>(SETTINGS_KEY, null)
		settings = {
			mode: saved?.mode === "local" || saved?.mode === "online" ? saved.mode : "cpu",
			level: saved?.level === "hard" ? "hard" : "easy"
		}
		newGame()
	})

	// ---------- placement ----------

	const nextUnplaced = (f: ReadonlyArray<Placement>) => SHIPS.find((s) => !f.some((p) => p.id === s.id))?.id ?? null

	const preview = $derived.by(() => {
		if (phase !== "placing" || !selected || !hover) return null
		const p: Placement = { id: selected, r: hover[0], c: hover[1], o: orient }
		return { p, ok: canPlace(fleet, p) }
	})

	const onPlaceCell = (r: number, c: number) => {
		if (fleetSent) return
		if (selected) {
			const p: Placement = { id: selected, r, c, o: orient }
			if (!canPlace(fleet, p)) return
			fleet = place(fleet, p)
			selected = nextUnplaced(fleet)
			return
		}
		// Nothing in hand: pick a placed ship back up.
		const ship = shipAt(fleet, r, c)
		if (ship) {
			fleet = fleet.filter((p) => p.id !== ship.id)
			selected = ship.id
			orient = ship.o
		}
	}

	const rotate = () => (orient = orient === "h" ? "v" : "h")

	const shuffleFleet = () => {
		fleet = randomFleet()
		selected = null
		shuffled = true
	}

	const clearFleet = () => {
		fleet = []
		selected = SHIPS[0].id
		shuffled = false
	}

	const confirmFleet = (paid = true) => {
		if (!isFleetComplete(fleet)) return
		if (settings.mode === "cpu") {
			if (paid) {
				if (!slot.insert(stakes.fee)) return
			} else slot.free()
		}
		if (isHuman(placer) && !shuffled) unlockAchievement("battleship-architect")

		if (online) {
			room.send({ type: "place", fleet })
			return
		}
		if (settings.mode === "cpu") {
			seas = [newSea(fleet), newSea(randomFleet())]
			beginBattle()
			return
		}
		if (placer === 0) {
			seas = [newSea(fleet), seas[1]]
			resetPlacement(1)
			handoff = { to: 1, next: "placing" }
			log = "Player 2: place your fleet"
		} else {
			seas = [seas[0], newSea(fleet)]
			fleet = []
			handoff = { to: starter, next: "battle" }
			beginBattle()
		}
	}

	const beginBattle = () => {
		phase = "battle"
		shooter = starter
		log = settings.mode === "cpu" ? (starter === 0 ? "Your shot — pick a target" : "CPU fires first…") : `${nameOf(starter)} fires first`
	}

	// ---------- battle ----------

	const recordWin = (w: Player) => {
		if (settings.mode === "cpu") slot.settle(w === 0 ? stakes.prize : 0)
		if (online && w === you && !onlineBonus) {
			onlineBonus = ECONOMY.onlineWin
			earn(onlineBonus, "Online win")
		}
		if (settings.mode === "local") {
			unlockAchievement("battleship-pass-and-play")
			return
		}
		const me: Player = online ? you : 0
		if (w !== me) return
		unlockAchievement("win-battleship")
		if (settings.mode === "cpu" && settings.level === "hard") unlockAchievement("battleship-hard")
		const s = stats[me]
		if (s.shots && s.hits / s.shots >= 0.6) unlockAchievement("battleship-sharpshooter")
		const lost = sunkShips(seas[me]).length
		if (lost === 0) unlockAchievement("battleship-untouchable")
		if (lost === SHIPS.length - 1) unlockAchievement("battleship-last-ship")
	}

	const shoot = (from: Player, r: number, c: number) => {
		const into = other(from)
		const res = fire(seas[into], r, c)
		seas = into === 0 ? [res.sea, seas[1]] : [seas[0], res.sea]
		last = { sea: into, r, c }

		const hit = res.mark === "hit"
		const s = stats[from]
		const nextStats: Stats = { shots: s.shots + 1, hits: s.hits + (hit ? 1 : 0), streak: hit ? s.streak + 1 : 0 }
		stats = from === 0 ? [nextStats, stats[1]] : [stats[0], nextStats]

		if (isHuman(from) && hit) {
			unlockAchievement("battleship-first-blood")
			if (nextStats.streak >= 3) unlockAchievement("battleship-hot-streak")
		}

		const shipName = res.sunk ? shipById(res.sunk).name : ""
		const whose = settings.mode === "cpu" ? (into === 0 ? "your" : "the enemy") : `${nameOf(into)}'s`
		log = `${nameOf(from)} fired at ${coord(r, c)} — ${res.sunk ? `sank ${whose} ${shipName}!` : hit ? "Hit!" : "Miss."}`

		if (allSunk(res.sea)) {
			phase = "over"
			winner = from
			recordWin(from)
			return
		}
		if (settings.mode === "cpu") shooter = into
		else awaitingPass = true
	}

	const onTargetCell = (r: number, c: number) => {
		if (phase !== "battle" || cpuTurn || awaitingPass || handoff) return
		if (seas[target].shots[r][c] !== null) return
		if (online) {
			if (shooter === you && room.full) room.send({ type: "fire", r, c })
			return
		}
		shoot(shooter, r, c)
	}

	const passDevice = () => {
		handoff = { to: other(shooter), next: "battle" }
	}

	const takeOver = () => {
		if (!handoff) return
		if (handoff.next === "battle") shooter = handoff.to
		awaitingPass = false
		handoff = null
		if (phase === "battle" && !last) log = `${nameOf(shooter)}: pick a target`
	}

	$effect(() => {
		if (!cpuTurn) return
		const snapshot = seas[0]
		const level = settings.level
		const id = setTimeout(() => {
			if (seas[0] !== snapshot || phase !== "battle") return
			const cell = cpuTarget(intelOf(snapshot), level)
			if (cell) shoot(CPU, cell[0], cell[1])
		}, CPU_DELAY_MS)
		return () => clearTimeout(id)
	})

	// ---------- drawing ----------

	const isLast = (sea: Player, r: number, c: number) => last?.sea === sea && last.r === r && last.c === c

	/** The viewer's own waters: their ships plus the shots taken at them (or the fleet being placed). */
	const ownLook = (r: number, c: number): CellLook => {
		if (phase === "placing") {
			const inPreview = preview && cellsOf(preview.p, shipById(preview.p.id).length).some(([pr, pc]) => pr === r && pc === c)
			return { ship: Boolean(shipAt(fleet, r, c)), preview: inPreview ? (preview!.ok ? "ok" : "bad") : null }
		}
		const sea = seas[viewer]
		const ship = shipAt(sea.fleet, r, c)
		const mark = sea.shots[r][c]
		return { ship: Boolean(ship), sunk: Boolean(ship && isSunk(sea, ship)), hit: mark === "hit", miss: mark === "miss", last: isLast(viewer, r, c) }
	}

	/** The enemy's waters as the viewer knows them; ships show once sunk, or all of them when the game ends. */
	const enemyLook = (r: number, c: number): CellLook => {
		const sea = seas[target]
		const ship = shipAt(sea.fleet, r, c)
		const sunk = Boolean(ship && isSunk(sea, ship))
		const mark = sea.shots[r][c]
		return {
			ship: (phase === "over" || debug.on) && Boolean(ship),
			sunk,
			hit: mark === "hit",
			miss: mark === "miss",
			last: isLast(target, r, c)
		}
	}

	// Ships drawn as 3D models: your fleet in full, the enemy's only once sunk (or all of it when the game ends).
	const placedShips = $derived(fleet.map((p) => ({ p, sunk: false })))
	const placementGhost = $derived(preview ? { p: preview.p, ok: preview.ok } : null)
	/** A ship as drawn on `sea`: sunk or not, and which of its squares (from the bow) are burning. */
	const onBoard = (sea: SeaState, p: Placement) => ({
		p,
		sunk: isSunk(sea, p),
		hits: placementCells(p).flatMap(([r, c], i) => (sea.shots[r][c] === "hit" ? [i] : []))
	})
	const ownShips = $derived(seas[viewer].fleet.map((p) => onBoard(seas[viewer], p)))
	const enemyShips = $derived(
		seas[target].fleet
			.filter((p) => phase === "over" || debug.on || isSunk(seas[target], p))
			.map((p) => ({ ...onBoard(seas[target], p), peek: phase !== "over" && !isSunk(seas[target], p) }))
	)

	const debugFleet = (p: Player) =>
		seas[p].fleet.map((ship) => {
			const cells = placementCells(ship)
			const hits = cells.filter(([r, c]) => seas[p].shots[r][c] === "hit").length
			return [`${shipById(ship.id).name}`, `${coord(ship.r, ship.c)} ${ship.o === "h" ? "→" : "↓"} · ${hits}/${cells.length}`] as const
		})

	/** The latest shot into `sea`, for the board's shell animation; keyed by how many shots it has taken. */
	const shotInto = (sea: Player) => {
		if (!last || last.sea !== sea) return null
		const s = seas[sea]
		const hit = s.shots[last.r]?.[last.c] === "hit"
		const ship = hit ? shipAt(s.fleet, last.r, last.c) : null
		const count = s.shots.flat().filter((m) => m !== null).length
		return { key: `${sea}:${count}`, r: last.r, c: last.c, hit, sinks: Boolean(ship && isSunk(s, ship)), incoming: sea === viewer }
	}
	const enemyShot = $derived(shotInto(target))
	const ownShot = $derived(shotInto(viewer))

	const targetLocked = (r: number, c: number) =>
		phase !== "battle" || cpuTurn || awaitingPass || (online && (shooter !== you || !room.full)) || seas[target].shots[r][c] !== null

	/** The status line online, built from the room's latest state. */
	const onlineLog = $derived.by(() => {
		const v = room.view
		if (!room.code) return "Place your fleet, then create or join a room"
		if (!v) return "Joining…"
		const them = nameOf(other(v.you))
		if (v.phase === "placing") {
			if (!v.ready[v.you]) return room.full ? `Place your fleet — ${v.ready[other(v.you)] ? `${them} is ready` : `${them} is placing`}` : "Place your fleet while you wait"
			return room.full ? `Fleet ready — waiting for ${them}` : "Fleet ready — waiting for an opponent"
		}
		if (!room.full) return "Opponent left — waiting…"
		const shot = v.last
		const report = shot
			? `${shot.shooter === v.you ? "You" : them} fired at ${coord(shot.r, shot.c)} — ${
					shot.sunk ? `sank ${shot.shooter === v.you ? `${them}'s` : "your"} ${shipById(shot.sunk).name}!` : shot.mark === "hit" ? "Hit!" : "Miss."
				}`
			: ""
		if (v.forfeit !== null) return v.forfeit === v.you ? "You forfeited" : `${them} forfeited — you win`
		if (v.phase === "over") return report
		const next = v.shooter === v.you ? "your shot" : `${them} is taking aim…`
		return report ? `${report} · ${next[0].toUpperCase()}${next.slice(1)}` : v.shooter === v.you ? "You fire first — pick a target" : `${them} fires first…`
	})

	const accuracy = (p: Player) => (stats[p].shots ? Math.round((stats[p].hits / stats[p].shots) * 100) : 0)

	const onKeydown = (e: KeyboardEvent) => {
		if (phase === "placing" && !handoff && (e.key === "r" || e.key === "R")) rotate()
	}
</script>

<svelte:window onkeydown={onKeydown} />

{#if debug.on}
	<DebugPanel
		status={`phase: ${phase}`}
		rows={[
			["mode", settings.mode === "cpu" ? `cpu · ${settings.level}` : settings.mode],
			["turn", phase === "battle" ? nameOf(shooter) : "-"],
			["screen", `${nameOf(viewer)} → ${nameOf(target)}`],
			["shots / hits", `${stats[0].shots}/${stats[0].hits} · ${stats[1].shots}/${stats[1].hits}`]
		]}
		onReset={() => newGame()}
	>
		<p class="font-pixel-label pt-2 text-[0.5rem] text-neon-yellow">{nameOf(target)} fleet</p>
		{#each debugFleet(target) as [name, where] (name)}
			<div class="flex justify-between gap-2"><span class="text-dim">{name}</span><span>{where}</span></div>
		{:else}
			<p class="text-dim">{phase === "placing" ? "Not placed yet" : "None"}</p>
		{/each}
		{#if online && phase !== "over"}
			<p class="text-base text-faint">Online, the room only sends ships you have sunk.</p>
		{/if}
	</DebugPanel>
{/if}

{#snippet fleetStatus(sea: SeaState, title: string, reveal: boolean)}
	<div class="flex flex-col gap-1.5">
		<p class="font-pixel-label text-[0.5rem] text-faint">{title}</p>
		<ul class="flex flex-wrap gap-x-4 gap-y-1">
			{#each SHIPS as ship (ship.id)}
				{@const p = sea.fleet.find((x) => x.id === ship.id)}
				{@const sunk = Boolean(p && isSunk(sea, p))}
				{@const hits = reveal && p ? placementCells(p).filter(([r, c]) => sea.shots[r][c] === "hit").length : sunk ? ship.length : 0}
				<li class={`flex items-center gap-2 text-lg leading-none ${sunk ? "text-neon-red line-through" : "text-dim"}`}>
					<span class="flex gap-0.5" aria-hidden="true">
						{#each Array.from({ length: ship.length }, (_, i) => i) as i (i)}
							<span class={`size-2 border border-black ${i < hits ? "bg-neon-red" : "bg-neon-blue/60"}`}></span>
						{/each}
					</span>
					{ship.name}
				</li>
			{/each}
		</ul>
	</div>
{/snippet}

<main class="@container min-h-screen px-3 pt-28 pb-16 sm:px-5 md:pt-14">
	<header class="mb-8 text-center">
		<p class="font-pixel-label arc-glow text-[0.55rem] text-neon-cyan">&gt; {online && room.code ? `Room ${room.code}` : "Hunt & sink"}</p>
		<h1 class="arc-title tone-blue mt-4 text-2xl min-[400px]:text-3xl @xl:text-5xl">Battleship</h1>
	</header>

	{#if handoff}
		<section class="arc-panel tone-blue animate-pop-in mx-auto flex max-w-md flex-col items-center gap-4 p-8 text-center">
			<Eye size={40} strokeWidth={2} class="arc-glow text-neon-blue" />
			<h2 class="arc-title text-lg text-(--tone) sm:text-xl">Pass to {nameOf(handoff.to)}</h2>
			<p class="text-2xl leading-tight text-dim">
				{handoff.next === "placing" ? "No peeking at the other fleet." : "Your opponent's waters are hidden until you're ready."}
			</p>
			<button type="button" class="arc-btn tone-yellow" onclick={takeOver}>I'm {nameOf(handoff.to)} — ready</button>
		</section>
	{:else}
		<!-- Always two lines tall, so a longer message never pushes the boards down. -->
		<p class="mx-auto mb-5 grid h-[2lh] max-w-3xl place-items-center text-center text-2xl leading-tight text-phosphor" aria-live="polite">
			<span class="line-clamp-2">&gt; {cpuTurn ? "CPU is taking aim…" : online ? onlineLog : log}</span>
		</p>

		{#if phase === "placing"}
			<div class="mx-auto flex max-w-5xl flex-col items-center gap-6 @min-[52rem]:flex-row @min-[52rem]:items-start @min-[52rem]:justify-center">
				<div class="arc-panel tone-blue p-3 sm:p-4">
					<p class="font-pixel-label mb-3 text-[0.5rem] text-neon-blue">
						{settings.mode !== "local" ? "Your waters" : `${nameOf(placer)}'s waters`}
					</p>
					<Sea label="Your waters" look={ownLook} onCell={onPlaceCell} onHover={(c) => (hover = c)} ships={placedShips} ghost={placementGhost} />
				</div>

				<div class="arc-panel tone-blue flex w-full max-w-sm flex-col gap-4 p-4">
					<p class="font-pixel-label text-[0.55rem] text-phosphor">Deploy fleet</p>
					<ul class="flex flex-col gap-2">
						{#each SHIPS as ship (ship.id)}
							{@const placed = fleet.some((p) => p.id === ship.id)}
							<li>
								<button
									type="button"
									class={`flex w-full items-center gap-3 border-2 px-3 py-2 text-left text-xl leading-none transition-colors
										${selected === ship.id ? "border-neon-yellow bg-neon-yellow/10 text-phosphor" : placed ? "border-line text-faint hover:border-neon-blue" : "border-line text-dim hover:border-neon-blue"}`}
									aria-pressed={selected === ship.id}
									onclick={() => {
										fleet = fleet.filter((p) => p.id !== ship.id)
										selected = ship.id
									}}
								>
									<span class="flex gap-0.5" aria-hidden="true">
										{#each Array.from({ length: ship.length }, (_, i) => i) as i (i)}
											<span class={`size-2.5 border border-black ${placed ? "bg-neon-blue/40" : "bg-neon-blue"}`}></span>
										{/each}
									</span>
									<span class="flex-1">{ship.name}</span>
									<span class="font-pixel text-[0.5rem]">{placed ? "✓" : selected === ship.id ? "▶" : ""}</span>
								</button>
							</li>
						{/each}
					</ul>
					<div class="grid grid-cols-3 gap-2">
						<button type="button" class="arc-btn arc-btn-ghost tone-cyan px-2" onclick={rotate} title="Rotate (R)">
							<RotateCw size={14} strokeWidth={2.5} /> {orient === "h" ? "Horiz" : "Vert"}
						</button>
						<button type="button" class="arc-btn arc-btn-ghost tone-violet px-2" onclick={shuffleFleet}>
							<Shuffle size={14} strokeWidth={2.5} /> Shuffle
						</button>
						<button type="button" class="arc-btn arc-btn-ghost tone-red px-2" onclick={clearFleet}>
							<Trash2 size={14} strokeWidth={2.5} /> Clear
						</button>
					</div>
					<button
						type="button"
						class="arc-btn tone-yellow"
						disabled={!isFleetComplete(fleet) || (online && (!room.code || fleetSent)) || (settings.mode === "cpu" && !canAffordFee)}
						onclick={() => confirmFleet()}
					>
						{online
							? fleetSent ? "Fleet ready" : "Ready"
							: settings.mode === "cpu"
								? `Start battle · ${stakes.fee} tokens`
								: placer === 0 ? "Done — pass to Player 2" : "Done — start battle"}
					</button>
					{#if settings.mode === "cpu"}
						<p class="-mt-2 text-center text-lg leading-tight text-neon-lime">Sink the fleet to win {stakes.prize}</p>
						<button type="button" class="arc-btn arc-btn-ghost tone-violet" disabled={!isFleetComplete(fleet)} onclick={() => confirmFleet(false)}>
							Free battle (no prize)
						</button>
					{/if}
				</div>
			</div>
		{:else}
			<div class="mx-auto flex max-w-5xl flex-col items-center gap-6 @min-[52rem]:flex-row @min-[52rem]:items-start @min-[52rem]:justify-center">
				<div class="flex w-min flex-col items-center gap-3">
					<div class="arc-panel tone-blue relative p-3 sm:p-4">
						<p class="font-pixel-label mb-3 text-[0.5rem] text-neon-blue">
							{settings.mode !== "local" ? "Enemy waters" : `${nameOf(target)}'s waters`}
						</p>
						<Sea label="Enemy waters" look={enemyLook} onCell={onTargetCell} isDisabled={targetLocked} ships={enemyShips} shot={enemyShot} onAim={onEnemyAim} />

						{#if phase === "over" && winner !== null}
							{@const won = settings.mode === "local" || winner === viewer}
							<div class="absolute inset-0 z-20 grid place-items-center p-4">
								<div class="absolute inset-0 bg-ink/60"></div>
								<div class={`arc-panel animate-pop-in relative w-full max-w-xs p-5 text-center ${won ? "tone-lime" : "tone-red"}`}>
									<h2 class="arc-title text-xl text-(--tone) sm:text-2xl">
										{settings.mode !== "local" ? (winner === viewer ? "Victory" : forfeited !== null ? "Forfeited" : "Sunk") : `${nameOf(winner)} wins`}
									</h2>
									<p class="mt-3 text-2xl leading-tight text-phosphor">
										{#if forfeited !== null}
											{forfeited === viewer ? "You gave up the battle." : `${nameOf(forfeited)} forfeited.`}
										{:else}
											{stats[winner].shots} shots · {accuracy(winner)}% accuracy
										{/if}
									</p>
									{#if (settings.mode === "cpu" && slot.paid) || onlineBonus}
										{@const got = settings.mode === "cpu" ? (slot.won ?? 0) : onlineBonus}
										<p class={`mt-3 flex items-center justify-center gap-1.5 text-xl leading-none ${got ? "text-neon-lime" : "text-neon-red"}`}>
											<Token size={14} class="fill-current" /> {got ? `+${got} tokens` : `−${stakes.fee} tokens`}
										</p>
									{/if}
									<button type="button" class="arc-btn tone-yellow mt-5" onclick={() => newGame(undefined, true)}>Play Again</button>
								</div>
							</div>
						{/if}
					</div>
					{@render fleetStatus(seas[target], settings.mode !== "local" ? "Enemy fleet" : `${nameOf(target)}'s fleet`, phase === "over")}
				</div>

				<div class="flex flex-col items-center gap-4">
					<div class="arc-panel flex w-min flex-col gap-3 p-3">
						<p class="font-pixel-label text-[0.5rem] text-faint">
							{settings.mode !== "local" ? "Your fleet" : `${nameOf(viewer)}'s fleet`}
						</p>
						<Sea label="Your fleet" look={ownLook} small ships={ownShips} shot={ownShot} peer={enemyAim} />
						{@render fleetStatus(seas[viewer], "Damage report", true)}
						<div class="flex items-baseline justify-between gap-3 border-t-2 border-line/60 pt-2">
							<span class="font-pixel-label text-[0.5rem] text-faint">Accuracy</span>
							<span class="font-pixel text-[0.625rem] text-phosphor tabular-nums">
								{accuracy(viewer)}% <span class="text-faint">({stats[viewer].hits}/{stats[viewer].shots})</span>
							</span>
						</div>
					</div>
					{#if awaitingPass}
						<button type="button" class="arc-btn tone-yellow" onclick={passDevice}>End turn — pass to {nameOf(other(shooter))}</button>
					{/if}
				</div>
			</div>
		{/if}
	{/if}

	<section class="arc-panel tone-blue mx-auto mt-10 flex w-full max-w-2xl flex-wrap items-center justify-center gap-3 p-4 sm:p-5" aria-label="Game options">
		<!-- Shut while an online battle is under way: forfeit it first (see the room panel). -->
		<fieldset class="contents" disabled={inMatch}>
		<div class="flex flex-wrap justify-center gap-2" role="group" aria-label="Opponent">
			<button
				type="button"
				class={`arc-btn ${settings.mode === "cpu" ? "tone-blue" : "arc-btn-ghost tone-blue"}`}
				aria-pressed={settings.mode === "cpu"}
				onclick={() => settings.mode !== "cpu" && newGame({ mode: "cpu" })}
			>
				<Cpu size={14} strokeWidth={2.5} /> vs CPU
			</button>
			<button
				type="button"
				class={`arc-btn ${settings.mode === "local" ? "tone-blue" : "arc-btn-ghost tone-blue"}`}
				aria-pressed={settings.mode === "local"}
				onclick={() => settings.mode !== "local" && newGame({ mode: "local" })}
			>
				<Users size={14} strokeWidth={2.5} /> 2 Players
			</button>
			<button
				type="button"
				class={`arc-btn ${online ? "tone-blue" : "arc-btn-ghost tone-blue"}`}
				aria-pressed={online}
				onclick={() => !online && newGame({ mode: "online" })}
			>
				<Globe size={14} strokeWidth={2.5} /> Online
			</button>
		</div>
		{#if settings.mode === "cpu"}
			<div class="flex gap-2" role="group" aria-label="CPU level">
				{#each ["easy", "hard"] as const as level (level)}
					<button
						type="button"
						class={`arc-btn px-3 ${settings.level === level ? "tone-violet" : "arc-btn-ghost tone-violet"}`}
						aria-pressed={settings.level === level}
						onclick={() => settings.level !== level && newGame({ level })}
					>
						{level}
					</button>
				{/each}
			</div>
		{/if}
		<button type="button" class="arc-btn tone-yellow" onclick={() => newGame()} disabled={online && !room.code}>
			<RotateCcw size={14} strokeWidth={2.5} /> New game
		</button>
		</fieldset>
		{#if online}
			<RoomPanel room={room} {inMatch} />
		{/if}
		<HowToPlay>
			<p>Pick a ship, then click where its front goes. Click a placed ship to move it. Then take turns firing: sink the whole fleet to win.</p>
			<p>Keys: R rotates.</p>
		</HowToPlay>
	</section>
</main>
