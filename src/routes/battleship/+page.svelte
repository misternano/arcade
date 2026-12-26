<script lang="ts">
	import { onDestroy, onMount } from "svelte"
	import { Ship, Shuffle } from "@lucide/svelte"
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
	import { Choice, CoinGate, DebugPanel, GameFrame, OPPONENTS, Players, ResultCard, VersusOptions } from "../components"
	import { coinSlot } from "#lib/coinSlot.svelte.ts"
	import { ECONOMY } from "#lib/economy.ts"
	import { playerName } from "#lib/profile.ts"
	import { earn } from "#lib/wallet.ts"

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
				? p === you ? "You" : (room.opponent?.name ?? "Waiting…")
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

	// Tokens: a battle against the CPU takes an entry fee by level and pays out for a win; leaving one
	// part-way loses the stake. Hot-seat games are free; beating someone online pays a flat bonus.
	const slot = coinSlot("Battleship")
	const stakes = $derived(ECONOMY.battleship[settings.level])
	let onlineBonus = $state(0)

	const leaveCpuGame = (change?: Partial<Settings>) => {
		if (settings.mode !== "cpu") return
		const stakesChange = Boolean(change && ((change.mode && change.mode !== "cpu") || (change.level && change.level !== settings.level)))
		// Until the battle starts nothing is lost: the coin stays in, or comes back with a change of stakes.
		if (phase === "placing") {
			if (stakesChange) slot.cancel()
		} else if (phase === "over" && !stakesChange) slot.again(stakes.fee)
		else {
			slot.settle(0)
			slot.reset()
		}
	}

	const newGame = (change?: Partial<Settings>, alternate = false) => {
		leaveCpuGame(change)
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
		log = ""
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

	const confirmFleet = () => {
		if (!isFleetComplete(fleet)) return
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
		log = settings.mode === "cpu" && starter === 0 ? "You fire first" : `${nameOf(starter)} fires first`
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

	/** "CPU: B7 — hit!", for the status line. */
	const report = (from: Player, r: number, c: number, mark: Mark, sunk: ShipId | null) =>
		`${nameOf(from)}: ${coord(r, c)} — ${sunk ? `${shipById(sunk).name} sunk!` : mark === "hit" ? "hit!" : "miss"}`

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

		log = report(from, r, c, res.mark, res.sunk)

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

	const status = $derived.by(() => {
		if (online) {
			const v = room.view
			if (!room.code) return "Create or join a room"
			if (!v) return "Joining…"
			const them = nameOf(other(v.you))
			if (v.phase === "placing") {
				if (!v.ready[v.you]) return room.full && v.ready[other(v.you)] ? `${them} is ready` : "Place your fleet"
				return room.full ? `Waiting for ${them}…` : "Waiting for opponent…"
			}
			if (!room.full) return "Opponent left — waiting…"
			if (v.forfeit !== null) return `${nameOf(v.forfeit)} forfeited`
			if (v.last) return report(v.last.shooter, v.last.r, v.last.c, v.last.mark, v.last.sunk)
			return v.shooter === v.you ? "You fire first" : `${them} fires first`
		}
		if (phase === "placing") return settings.mode === "local" ? `${nameOf(placer)}, place your fleet` : "Place your fleet"
		return log
	})

	/** Whoever's screen this is on the left, over their own waters, and their enemy on the right. */
	const seats = $derived(
		[viewer, target].map((p) => ({
			id: p,
			name: (settings.mode !== "local" && p === viewer && $playerName) || nameOf(p),
			tag: settings.mode === "cpu" ? (p === CPU ? "CPU" : "1P") : `${p + 1}P`,
			tone: p === viewer ? "tone-cyan" : "tone-red",
			active: phase === "battle" && shooter === p && !awaitingPass && !(online && !room.full),
			out: phase === "over" && winner !== p,
			// Ships still afloat.
			score: SHIPS.length - sunkShips(seas[p]).length
		}))
	)

	const result = $derived.by(() => {
		if (phase !== "over" || winner === null) return null
		const won = settings.mode === "local" || winner === viewer
		return {
			title: settings.mode !== "local" && won ? "You win" : `${nameOf(winner)} wins`,
			tone: won ? "tone-lime" : "tone-red",
			line: forfeited !== null ? `${nameOf(forfeited)} forfeited.` : `${stats[winner].shots} shots, ${accuracy(winner)}% on target`
		}
	})

	const DIRECTIONS = [
		{ value: "h", label: "Across" },
		{ value: "v", label: "Down" }
	] as const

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

{#snippet squares(length: number, hits: number, faded = false)}
	<span class="flex gap-0.5" aria-hidden="true">
		{#each { length }, i (i)}
			<span class={`size-2.5 border border-black ${i < hits ? "bg-neon-red" : faded ? "bg-neon-blue/35" : "bg-neon-blue"}`}></span>
		{/each}
	</span>
{/snippet}

<!-- A fleet in miniature: its own side sees every hit, the other only what it has sunk. -->
{#snippet fleetRow(sea: SeaState, reveal: boolean)}
	<ul class="fleet">
		{#each SHIPS as ship (ship.id)}
			{@const p = sea.fleet.find((x) => x.id === ship.id)}
			{@const sunk = Boolean(p && isSunk(sea, p))}
			{@const hits = sunk ? ship.length : reveal && p ? placementCells(p).filter(([r, c]) => sea.shots[r][c] === "hit").length : 0}
			<li class={sunk ? "opacity-60" : ""} title={`${ship.name}${sunk ? " (sunk)" : ""}`}>
				{@render squares(ship.length, hits)}
				<span class="sr-only">{ship.name}{sunk ? ", sunk" : hits ? `, ${hits} hit` : ""}</span>
			</li>
		{/each}
	</ul>
{/snippet}

<GameFrame game="battleship" kicker={online && room.code ? `Room ${room.code}` : "Hunt & sink"} wide moreRows={settings.mode === "cpu" ? 0 : 1}>
	{#snippet top()}
		<Players {seats} {status}>
			{#snippet emblem()}<Ship size={28} strokeWidth={2} class="text-(--tone)" />{/snippet}
		</Players>
	{/snippet}

	<div class="seas" class:battle={phase !== "placing"}>
		<div class="mine">
			<Sea
				label={settings.mode === "local" ? `${nameOf(viewer)}'s waters` : "Your waters"}
				look={ownLook}
				onCell={phase === "placing" ? onPlaceCell : undefined}
				onHover={(c) => (hover = c)}
				ships={phase === "placing" ? placedShips : ownShips}
				ghost={placementGhost}
				shot={phase === "placing" ? null : ownShot}
				peer={enemyAim}
			/>
			{#if phase !== "placing"}{@render fleetRow(seas[viewer], true)}{/if}
		</div>

		{#if phase === "placing"}
			<div class="dock">
				<ul class="flex gap-2 @min-[40rem]:grid">
					{#each SHIPS as ship (ship.id)}
						{@const placed = fleet.some((p) => p.id === ship.id)}
						<li class="flex-auto">
							<button
								type="button"
								class={`flex h-10 w-full items-center justify-center gap-2 border-2 px-1.5 @min-[40rem]:justify-between @min-[40rem]:px-2.5 text-left text-xl leading-none transition-colors
									${selected === ship.id ? "border-neon-yellow bg-neon-yellow/10 text-phosphor" : placed ? "border-line text-faint hover:border-neon-blue" : "border-line text-dim hover:border-neon-blue"}`}
								aria-pressed={selected === ship.id}
								disabled={fleetSent}
								onclick={() => {
									fleet = fleet.filter((p) => p.id !== ship.id)
									selected = ship.id
								}}
							>
								<span class="sr-only @min-[40rem]:not-sr-only">{ship.name}</span>
								{@render squares(ship.length, 0, placed)}
							</button>
						</li>
					{/each}
				</ul>
				<div class="flex flex-wrap gap-1.5 @min-[40rem]:gap-2">
					<Choice label="Direction" options={DIRECTIONS} value={orient} onpick={rotate} class="grow" />
					<button type="button" class="arc-btn arc-btn-ghost h-10 grow px-2 py-0" onclick={shuffleFleet} disabled={fleetSent}>
						<Shuffle size={13} strokeWidth={2.5} /> Shuffle
					</button>
					<button type="button" class="arc-btn arc-btn-ghost h-10 grow px-2 py-0" onclick={clearFleet} disabled={fleetSent}>Clear</button>
				</div>
				<button type="button" class="arc-btn tone-yellow h-10 w-full py-0" disabled={!isFleetComplete(fleet) || (online && (!room.code || fleetSent))} onclick={confirmFleet}>
					{online ? "Ready" : settings.mode === "local" && placer === 0 ? "Done" : "Start battle"}
				</button>
			</div>
		{:else}
			<div class="theirs">
				<Sea
					label={settings.mode === "local" ? `${nameOf(target)}'s waters` : "Enemy waters"}
					look={enemyLook}
					onCell={onTargetCell}
					isDisabled={targetLocked}
					ships={enemyShips}
					shot={enemyShot}
					onAim={onEnemyAim}
				/>
				{@render fleetRow(seas[target], phase === "over")}
			</div>
			{#if settings.mode === "local"}
				<button type="button" class="pass arc-btn tone-yellow h-10 w-full py-0" onclick={passDevice} disabled={!awaitingPass}>End turn</button>
			{/if}
		{/if}
	</div>

	{#snippet overlay()}
		{#if settings.mode === "cpu"}
			<CoinGate coin={slot} fee={stakes.fee} prize={`Win ${stakes.prize}`} tone="tone-blue" />
		{/if}
		{#if handoff}
			<!-- Hides everything until the other player has the screen. -->
			<div class="absolute inset-0 z-40 grid place-items-center bg-ink p-3" data-handoff>
				<div class="arc-panel tone-blue animate-pop-in w-full max-w-xs p-5 text-center">
					<h2 class="arc-title text-xl text-(--tone)">Pass to {nameOf(handoff.to)}</h2>
					<button type="button" class="arc-btn tone-yellow mt-5" onclick={takeOver}>Ready</button>
				</div>
			</div>
		{/if}
		{#if result}
			<ResultCard {...result} coin={slot} fee={stakes.fee} bonus={onlineBonus} delay={1500} onagain={() => newGame(undefined, true)} />
		{/if}
	{/snippet}

	{#snippet controls()}
		<VersusOptions
			mode={settings.mode}
			modes={Object.values(OPPONENTS)}
			onmode={(mode) => newGame({ mode })}
			level={settings.level}
			onlevel={(level) => newGame({ level })}
			onnew={() => newGame()}
			{room}
			{inMatch}
		/>
	{/snippet}

	{#snippet rules()}
		<p>Pick a ship, then click where its front goes. Click a placed ship to move it. Then take turns firing: sink the whole fleet to win.</p>
		<p>Keys: R turns the ship.</p>
	{/snippet}
</GameFrame>

<style>
	/* One sea over the other when there is little room: the enemy's to fire at, then your own, smaller. */
	.seas {
		--sea: var(--board);
		display: grid;
		gap: 0.75rem;
		justify-items: center;
		width: 100%;
	}

	.mine,
	.theirs {
		display: grid;
		gap: 0.75rem;
	}

	.battle .theirs {
		order: 1;
	}

	.battle .pass {
		order: 2;
	}

	.battle .mine {
		--sea: 11.5rem;
		order: 3;
		grid-auto-flow: column;
		align-items: center;
		column-gap: 1.25rem;
	}

	.battle .mine .fleet {
		display: grid;
		gap: 0.75rem;
	}

	.fleet {
		display: flex;
		justify-content: space-between;
	}

	.dock {
		display: grid;
		gap: 0.75rem;
		width: var(--sea);
	}

	/* Side by side, under the plates of whoever's they are. */
	@container (width >= 40rem) {
		.seas {
			--sea: min((min(100cqw, 64rem) - 5rem) / 2, var(--board) - 1.5rem);
			grid-template-columns: 1fr 1fr;
			align-items: center;
		}

		.battle .mine {
			--sea: inherit;
			order: 0;
			grid-auto-flow: row;
		}

		.battle .mine .fleet {
			display: flex;
		}

		.battle .pass {
			grid-column: 1 / -1;
		}
	}
</style>
