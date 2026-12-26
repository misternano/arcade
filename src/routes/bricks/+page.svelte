<script lang="ts">
	import { onDestroy, onMount } from "svelte"
	import { Heart, Layers, Pause, Star, Trophy } from "@lucide/svelte"
	import Scene3D from "#lib/three/Scene3D.svelte"
	import { NEON } from "#lib/three/overlay.ts"
	import { CoinGate, DebugPanel, GameFrame, ResultCard, Stats, Toggle, Token } from "../components"
	import { coinSlot } from "#lib/coinSlot.svelte.ts"
	import { ECONOMY } from "#lib/economy.ts"
	import { debugFlag } from "#lib/debugFlag.svelte.ts"
	import { incrementAchievementProgress, unlockAchievement } from "#lib/achievements.ts"
	import { readNumberStorage, STORAGE_KEYS, writeNumberStorage } from "#lib/storage.ts"
	import { BALL_R, BOLT_H, H, PADDLE_H, PADDLE_Y, POWERS, POWER_SIZE, W, currentSpeed, holding, launch, newEngine, step, type Engine, type PowerKind, type Status, type Tone } from "./lib/engine"
	import type { BricksData } from "./lib/scene3d"

	const STAKES = ECONOMY.bricks
	const slot = coinSlot("Brick Breaker")
	const debug = debugFlag("bricks")
	const loadScene = () => import("./lib/scene3d").then((m) => m.createBricksScene)

	// The engine is a plain object stepped every frame; the page copies out what it shows.
	let engine: Engine = newEngine()
	let sceneData = $state.raw<BricksData>({ engine: null })
	let hud = $state({ score: 0, lives: 3, level: 1, broken: 0, cleared: 0, status: "serve" as Status, wide: 0, slow: 0, laser: 0, catch: 0, fire: 0, barrier: false, holding: false, balls: 1, earned: 0 })
	let paused = $state(false)
	let hiScore = $state(0)
	let newBest = $state(false)
	let banner = $state<string | null>(null)
	let solid = $state(false)
	let board = $state<HTMLDivElement>()
	let canvas = $state<HTMLCanvasElement>()
	let seen = 0
	let raf = 0
	let bannerTimer: ReturnType<typeof setTimeout> | undefined

	const earned = (e: Engine) => Math.floor(e.broken / STAKES.bricksPerToken) + e.cleared * STAKES.perLevel

	// ---------- input ----------
	const keys = { left: false, right: false }
	let target: number | null = null
	let pressed: number | null = null

	const running = () => !slot.waiting && !paused && engine.status !== "over"

	const toField = (clientX: number) => {
		if (!board) return null
		const r = board.getBoundingClientRect()
		return ((clientX - r.left) / r.width) * W
	}

	const onPointerDown = (e: PointerEvent) => {
		if (!running()) return
		pressed = e.pointerId
		target = toField(e.clientX)
		if (engine.status === "serve" || holding(engine)) launch(engine)
	}
	const onPointerMove = (e: PointerEvent) => {
		if (e.pointerType === "mouse" || pressed === e.pointerId) target = toField(e.clientX)
	}
	const onPointerEnd = (e: PointerEvent) => {
		if (pressed === e.pointerId) pressed = null
	}

	const onKeyDown = (e: KeyboardEvent) => {
		const k = e.key.toLowerCase()
		if (k === "arrowleft" || k === "a") keys.left = true
		else if (k === "arrowright" || k === "d") keys.right = true
		else if (k === " " || k === "arrowup" || k === "w") {
			if (engine.status === "over") return
			if (paused) paused = false
			else if (running()) launch(engine)
		} else if (k === "p" || k === "escape") togglePause()
		else return
		if (k !== "escape") e.preventDefault()
		if (keys.left || keys.right) target = null
	}
	const onKeyUp = (e: KeyboardEvent) => {
		const k = e.key.toLowerCase()
		if (k === "arrowleft" || k === "a") keys.left = false
		if (k === "arrowright" || k === "d") keys.right = false
	}

	const togglePause = () => {
		if (slot.waiting || engine.status === "over") return
		paused = !paused
	}

	// ---------- game flow ----------
	const showBanner = (text: string, ms = 1400) => {
		banner = text
		clearTimeout(bannerTimer)
		bannerTimer = setTimeout(() => (banner = null), ms)
	}

	const finish = () => {
		if (engine.score > hiScore) {
			hiScore = engine.score
			newBest = true
			writeNumberStorage(STORAGE_KEYS.games.bricks.hiScore, hiScore)
		}
		slot.settle(earned(engine))
	}

	const handleEvents = () => {
		for (const ev of engine.events) {
			if (ev.seq <= seen) continue
			seen = ev.seq
			if (ev.type === "break") {
				incrementAchievementProgress("bricks-broken", 500, "bricks-demolition")
				if (engine.broken >= 100) unlockAchievement("bricks-century")
			} else if (ev.type === "power") {
				if (engine.mostBalls >= 5) unlockAchievement("bricks-multiball")
				showBanner(POWER_LABEL(ev.kind), 1000)
			} else if (ev.type === "clear") {
				unlockAchievement("win-bricks")
				if (ev.flawless) unlockAchievement("bricks-flawless")
				if (engine.lives === 1) unlockAchievement("bricks-last-life")
				if (engine.cleared >= 3) unlockAchievement("bricks-three")
				showBanner(`Level ${ev.level} clear!`, 1500)
			} else if (ev.type === "level" && ev.level > 1) {
				showBanner(`Level ${ev.level}`, 1100)
			} else if (ev.type === "life-lost" && engine.lives > 0) {
				showBanner(engine.lives === 1 ? "Last ball!" : "Ball lost", 1000)
			} else if (ev.type === "over") finish()
		}
	}

	const POWER_LABEL = (kind: PowerKind) => `${POWERS[kind].name}!`

	const syncHud = () => {
		const e = engine
		const wide = Math.max(0, Math.ceil(e.wideUntil - e.time))
		const slow = Math.max(0, Math.ceil(e.slowUntil - e.time))
		const left = (until: number) => Math.max(0, Math.ceil(until - e.time))
		const next = {
			score: e.score,
			lives: e.lives,
			level: e.level,
			broken: e.broken,
			cleared: e.cleared,
			status: e.status,
			wide,
			slow,
			laser: left(e.laserUntil),
			catch: left(e.catchUntil),
			fire: left(e.fireUntil),
			barrier: e.barrier,
			holding: holding(e),
			balls: e.balls.length,
			earned: earned(e)
		}
		for (const key in next) {
			const k = key as keyof typeof next
			if (hud[k] !== next[k]) {
				hud = next
				return
			}
		}
	}

	const playAgain = () => {
		engine = newEngine()
		seen = 0
		target = null
		paused = false
		newBest = false
		banner = null
		sceneData = { engine }
		slot.again(STAKES.fee)
		syncHud()
	}

	// ---------- drawing ----------
	const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`
	const TONE_CSS: Record<Tone, string> = {
		pink: hex(NEON.pink),
		orange: hex(NEON.orange),
		yellow: hex(NEON.yellow),
		lime: hex(NEON.lime),
		cyan: hex(NEON.cyan),
		blue: hex(NEON.blue),
		violet: hex(NEON.violet),
		red: hex(NEON.red)
	}
	const POWER_CSS: Record<PowerKind, string> = {
		wide: TONE_CSS.lime,
		multi: TONE_CSS.pink,
		slow: TONE_CSS.violet,
		life: TONE_CSS.red,
		laser: TONE_CSS.orange,
		catch: TONE_CSS.cyan,
		fire: TONE_CSS.yellow,
		barrier: TONE_CSS.blue
	}

	/** The flat board: a grid floor always, and the whole game when 3D is not drawing it. */
	const draw = () => {
		const c = canvas
		const ctx = c?.getContext("2d")
		if (!c || !ctx) return
		const dpr = Math.min(window.devicePixelRatio || 1, 2)
		const cw = Math.round(c.clientWidth * dpr)
		const ch = Math.round(c.clientHeight * dpr)
		if (c.width !== cw || c.height !== ch) {
			c.width = cw
			c.height = ch
		}
		const k = cw / W
		ctx.setTransform(k, 0, 0, k, 0, 0)
		ctx.fillStyle = hex(NEON.ink)
		ctx.fillRect(0, 0, W, H)
		ctx.strokeStyle = "rgba(169,139,255,0.08)"
		ctx.lineWidth = 1 / k
		ctx.beginPath()
		for (let x = 0; x <= W; x += 24) {
			ctx.moveTo(x, 0)
			ctx.lineTo(x, H)
		}
		for (let y = 0; y <= H; y += 24) {
			ctx.moveTo(0, y)
			ctx.lineTo(W, y)
		}
		ctx.stroke()
		// The line the ball must not pass.
		ctx.fillStyle = "rgba(255,77,94,0.18)"
		ctx.fillRect(0, PADDLE_Y + PADDLE_H + 18, W, 2)
		if (solid) return
		const fire = engine.time < engine.fireUntil

		const e = engine
		for (const b of e.bricks) {
			if (!b.alive) continue
			ctx.globalAlpha = 0.55 + 0.15 * b.hits
			ctx.fillStyle = TONE_CSS[b.tone]
			ctx.fillRect(b.x, b.y, b.w, b.h)
		}
		ctx.globalAlpha = 1
		ctx.fillStyle = TONE_CSS.cyan
		ctx.fillRect(e.paddle.x - e.paddle.w / 2, PADDLE_Y, e.paddle.w, PADDLE_H)
		ctx.font = "bold 11px monospace"
		ctx.textAlign = "center"
		ctx.textBaseline = "middle"
		for (const p of e.powers) {
			ctx.fillStyle = POWER_CSS[p.kind]
			ctx.fillRect(p.x - POWER_SIZE.w / 2, p.y - POWER_SIZE.h / 2, POWER_SIZE.w, POWER_SIZE.h)
			ctx.fillStyle = hex(NEON.ink)
			ctx.fillText(POWERS[p.kind].letter, p.x, p.y + 1)
		}
		ctx.fillStyle = TONE_CSS.orange
		for (const bolt of e.bolts) ctx.fillRect(bolt.x - 1.5, bolt.y, 3, BOLT_H)
		if (e.barrier) {
			ctx.fillStyle = TONE_CSS.blue
			ctx.fillRect(0, H - 4, W, 3)
		}
		ctx.fillStyle = fire ? TONE_CSS.orange : TONE_CSS.yellow
		for (const b of e.balls) {
			ctx.beginPath()
			ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2)
			ctx.fill()
		}
	}

	let last = 0
	const frame = (ms: number) => {
		raf = requestAnimationFrame(frame)
		const dt = Math.min(1 / 30, Math.max(0, (ms - last) / 1000))
		last = ms
		if (running()) {
			step(engine, dt, { left: keys.left, right: keys.right, target })
			handleEvents()
		}
		syncHud()
		draw()
	}

	const onVisibility = () => {
		if (document.hidden && running() && engine.status === "play") paused = true
	}

	onMount(() => {
		hiScore = readNumberStorage(STORAGE_KEYS.games.bricks.hiScore, 0, { min: 0 })
		sceneData = { engine }
		seen = engine.seq
		document.addEventListener("visibilitychange", onVisibility)
		raf = requestAnimationFrame(frame)
		return () => {
			cancelAnimationFrame(raf)
			clearTimeout(bannerTimer)
			document.removeEventListener("visibilitychange", onVisibility)
		}
	})

	onDestroy(() => {
		if (!slot.paid || engine.status === "over") return
		// Leaving mid-game: an untouched game gets its coin back; otherwise it pays what it has earned.
		const untouched = engine.broken === 0 && engine.level === 1 && engine.lives === 3 && engine.status === "serve"
		if (untouched) slot.cancel()
		else slot.settle(earned(engine))
	})

	/** Seconds left of each power-up that wears off. */
	const timers = $derived(
		(["wide", "slow", "laser", "catch", "fire"] as const).flatMap((kind) => (hud[kind] ? [{ kind, left: `${hud[kind]}s` }] : [])) as { kind: PowerKind; left: string }[]
	)
	const active = $derived(hud.barrier ? [...timers, { kind: "barrier" as const, left: "" }] : timers)

	const debugRows = $derived.by(() => {
		void hud
		return [
			["status", hud.status],
			["level", hud.level],
			["balls", hud.balls],
			["speed", Math.round(currentSpeed(engine))],
			["bricks left", engine.bricks.filter((b) => b.alive).length],
			["broken", hud.broken],
			["tokens so far", hud.earned],
			["3D", solid ? "on" : "off"]
		] as const
	})

	const debugClear = () => {
		for (const b of engine.bricks) b.alive = false
	}
	/** Drops every power-up in turn, from just above the paddle. */
	let debugNext = 0
	const debugPower = () => {
		const kinds = Object.keys(POWERS) as PowerKind[]
		const kind = kinds[debugNext++ % kinds.length]!
		engine.powers.push({ id: engine.nextId++, kind, x: engine.paddle.x, y: PADDLE_Y - 80 })
	}
	const debugLife = () => {
		engine.lives = Math.min(5, engine.lives + 1)
	}
</script>

<svelte:window onkeydown={onKeyDown} onkeyup={onKeyUp} />

{#if debug.on}
	<DebugPanel status={`state: ${hud.status}${paused ? " (paused)" : ""}`} rows={debugRows}>
		<div class="mt-2 grid grid-cols-2 gap-2">
			<button type="button" class="arc-btn tone-yellow" onclick={debugClear}>Clear</button>
			<button type="button" class="arc-btn tone-yellow" onclick={debugLife}>+1 life</button>
			<button type="button" class="arc-btn tone-yellow col-span-2" onclick={debugPower} data-debug-power>Drop power-up</button>
		</div>
	</DebugPanel>
{/if}

<GameFrame game="bricks" kicker="Wall breaker">
	{#snippet top()}
		<Stats
			stats={[
				{ label: "Score", value: hud.score, icon: Star },
				{ label: "Level", value: hud.level, icon: Layers },
				{ label: "Lives", value: Math.max(0, hud.lives), tone: "tone-red", icon: Heart },
				{ label: "Tokens", value: slot.practice ? "Free" : `+${hud.earned}`, tone: "tone-yellow", icon: Token },
				{ label: "Best", value: hiScore, icon: Trophy, wide: true }
			]}
		/>
	{/snippet}

	<div
		bind:this={board}
		class="relative aspect-[3/4] w-[min(var(--screen-w),var(--screen-h)*0.75)] touch-none select-none"
		onpointerdown={onPointerDown}
		onpointermove={onPointerMove}
		onpointerup={onPointerEnd}
		onpointercancel={onPointerEnd}
		role="application"
		aria-label="Brick Breaker board"
		data-board
	>
		<canvas bind:this={canvas} class="absolute inset-0 h-full w-full"></canvas>
		{#if board}
			<Scene3D load={loadScene} data={sceneData} anchor={board} class="absolute z-10" style="inset: -44px -20px 0 -12px;" onReady={(ok) => (solid = ok)} />
		{/if}

		{#if banner}
			<div class="pointer-events-none absolute inset-x-0 top-[46%] z-20 text-center">
				<p class="arc-title tone-yellow animate-pop-in text-2xl text-(--tone) sm:text-3xl" data-banner>{banner}</p>
			</div>
		{/if}
		{#if (hud.status === "serve" || hud.holding) && !slot.waiting && !paused}
			<p class="font-pixel-label pointer-events-none absolute inset-x-0 bottom-[3%] z-20 text-center text-[0.5rem] text-neon-cyan">
				<span class="animate-blink">Tap or Space to launch</span>
			</p>
		{/if}
	</div>

	{#snippet overlay()}
		<CoinGate coin={slot} fee={STAKES.fee} prize={`1 token per ${STAKES.bricksPerToken} bricks`} tone="tone-pink" />
		{#if paused}
			<ResultCard title="Paused" tone="tone-cyan" delay={0} button="Resume" onagain={togglePause} />
		{:else if hud.status === "over"}
			<ResultCard title="Game over" tone="tone-red" line={newBest ? "New best!" : undefined} coin={slot} fee={STAKES.fee} delay={600} onagain={playAgain} />
		{/if}
	{/snippet}

	{#snippet controls()}
		<div class="flex h-10 items-center gap-2 sm:gap-3">
			<Toggle label="Pause" icon={Pause} on={paused} ontoggle={togglePause} disabled={slot.waiting || hud.status === "over"} class="grow" />
			{#each active as { kind, left } (kind)}
				<span class="font-pixel flex h-full items-center border-2 border-current bg-panel-2 px-1.5 text-[0.5625rem] sm:px-2.5 tabular-nums" style={`color:${POWER_CSS[kind]}`} title={POWERS[kind].name} data-power={kind}>{POWERS[kind].letter} {left}</span>
			{/each}
		</div>
	{/snippet}

	{#snippet rules()}
		<p>Break every brick; don't drop the ball. Clearing a level pays {STAKES.perLevel} tokens.</p>
		<p>Drag, arrows or A/D to move. Space launches, P pauses.</p>
		<p class="flex flex-wrap justify-center gap-x-3 gap-y-1" aria-label="Power-ups">
			{#each Object.entries(POWERS) as [kind, power] (kind)}
				<span><span class="font-pixel text-[0.55rem]" style={`color:${POWER_CSS[kind as PowerKind]}`}>{power.letter}</span> {power.name}</span>
			{/each}
		</p>
	{/snippet}
</GameFrame>
