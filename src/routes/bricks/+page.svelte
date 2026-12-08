<script lang="ts">
	import { onDestroy, onMount } from "svelte"
	import { Heart } from "@lucide/svelte"
	import Scene3D from "#lib/three/Scene3D.svelte"
	import { NEON } from "#lib/three/overlay.ts"
	import { Token, CoinGate, DebugPanel } from "../components"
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

<main class="flex min-h-screen flex-col items-center px-3 pt-28 pb-16 sm:px-5 md:pt-14">
	<header class="mb-4 text-center sm:mb-6">
		<p class="font-pixel-label arc-glow text-[0.55rem] text-neon-cyan max-sm:hidden">&gt; Wall breaker</p>
		<h1 class="arc-title tone-pink text-2xl min-[400px]:text-3xl sm:mt-4 sm:text-5xl">Brick Breaker</h1>
	</header>

	<div class="flex flex-col items-center" style="width: max(260px, min(100%, 480px, calc((100svh - 19rem) * 0.75)))">
		<!-- Score line -->
		<div class="arc-panel tone-pink mb-2 grid w-full grid-cols-3 items-center gap-2 px-3 py-1.5 text-center sm:mb-3 sm:py-2">
			<div class="text-left">
				<p class="font-pixel-label text-[0.45rem] text-faint">Score</p>
				<p class="text-2xl leading-none text-phosphor" data-score>{hud.score}</p>
			</div>
			<div>
				<p class="font-pixel-label text-[0.45rem] text-faint">Level</p>
				<p class="text-2xl leading-none text-neon-pink">{hud.level}</p>
			</div>
			<div class="text-right">
				<p class="font-pixel-label text-[0.45rem] text-faint">Hi</p>
				<p class="text-2xl leading-none text-neon-yellow">{hiScore}</p>
			</div>
		</div>

		<div class="mb-2 flex w-full items-center justify-between gap-2 text-lg leading-none">
			<span class="flex items-center gap-1" aria-label={`${hud.lives} balls left`} data-lives={hud.lives}>
				{#each { length: Math.max(0, hud.lives) }, i (i)}
					<Heart size={16} class="fill-neon-red text-neon-red" />
				{/each}
			</span>
			<span class="flex items-center gap-2">
				{#if hud.wide}<span class="text-neon-lime" title="Wide paddle">W {hud.wide}s</span>{/if}
				{#if hud.slow}<span class="text-neon-violet" title="Slow-mo">S {hud.slow}s</span>{/if}
				{#if hud.laser}<span class="text-neon-orange" title="Lasers">L {hud.laser}s</span>{/if}
				{#if hud.catch}<span class="text-neon-cyan" title="Catch">C {hud.catch}s</span>{/if}
				{#if hud.fire}<span class="text-neon-yellow" title="Fireball">F {hud.fire}s</span>{/if}
				{#if hud.barrier}<span class="text-neon-blue" title="Barrier">B</span>{/if}
				{#if slot.paid}
					<span class="flex items-center gap-1 text-neon-yellow" data-earned><Token size={13} class="fill-current" />+{hud.earned}</span>
				{:else if slot.practice}
					<span class="text-faint">Free play</span>
				{/if}
			</span>
		</div>

		<!-- The board -->
		<div class="arc-panel tone-pink w-full p-1.5">
			<div
				bind:this={board}
				class="relative aspect-[3/4] w-full touch-none select-none"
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

				<CoinGate
					{slot}
					fee={STAKES.fee}
					prize={`1 token per ${STAKES.bricksPerToken} bricks · +${STAKES.perLevel} a level`}
					tone="tone-pink"
				/>

				{#if paused || hud.status === "over"}
					<div class="absolute inset-0 z-20 grid place-items-center p-4">
						<div class="absolute inset-0 bg-ink/70"></div>
						<div class={`arc-panel animate-pop-in relative w-full max-w-xs p-6 text-center ${paused ? "tone-cyan" : "tone-red"}`} data-end>
							<h2 class="arc-title text-2xl text-(--tone) sm:text-3xl">{paused ? "Paused" : "Game over"}</h2>
							{#if !paused}
								<p class="font-pixel-label mt-4 text-[0.55rem] text-neon-yellow">{newBest ? "New hi score!" : `Hi score ${hiScore}`}</p>
								<p class="mt-2 text-lg leading-tight text-dim">{hud.broken} bricks · {hud.cleared} {hud.cleared === 1 ? "level" : "levels"}</p>
								{#if slot.paid}
									<p class="mt-3 flex items-center justify-center gap-1.5 text-xl leading-none text-neon-lime">
										<Token size={14} class="fill-current" /> +{slot.won ?? 0} tokens
									</p>
								{:else}
									<p class="mt-3 text-lg leading-none text-faint">Free play · no tokens</p>
								{/if}
							{/if}
							<button type="button" onclick={paused ? togglePause : playAgain} class="arc-btn tone-yellow mt-5">
								{paused ? "Resume" : slot.paid ? `Play Again · ${STAKES.fee}` : "Play Again"}
							</button>
						</div>
					</div>
				{/if}
			</div>
		</div>

		<button type="button" onclick={togglePause} class={`${paused || slot.waiting || hud.status === "over" ? "invisible" : ""} arc-btn arc-btn-ghost tone-pink mt-5`}>
			Pause
		</button>
		<p class="font-pixel-label mt-5 text-center text-[0.5rem] leading-loose text-faint">Drag / ← → / A D · Space launch · P pause</p>
		<p class="mt-3 flex max-w-md flex-wrap justify-center gap-x-3 gap-y-1 text-center text-base leading-tight text-dim" aria-label="Power-ups">
			{#each Object.entries(POWERS) as [kind, power] (kind)}
				<span><span class="font-pixel text-[0.55rem]" style={`color:${POWER_CSS[kind as PowerKind]}`}>{power.letter}</span> {power.name}</span>
			{/each}
		</p>
	</div>
</main>
