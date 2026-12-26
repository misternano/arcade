<script lang="ts">
	import "../app.css";
	import { onMount } from "svelte";
	import { CalendarClock, Play, RotateCcw, UserRound } from "@lucide/svelte";
	import { lastGame } from "#lib/lastGame.ts";
	import { GAMES, type GameMeta } from "#lib/game.ts";
	import { GAME_ICONS } from "#lib/gameIcons.ts";
	import type { PageData } from "./$types"
	import { Extrude } from "./components"

	interface Props {
		data: PageData;
	}

	let { data }: Props = $props();
	const updates = $derived(data.updates ?? [])

	function daysAgoLabel(ymd: string): string {
		const [y, m, d] = ymd.split("-").map(Number);
		if (!y || !m || !d) return "";

		const commitUtcMidnight = Date.UTC(y, m - 1, d);
		const now = new Date();
		const todayUtcMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

		const diffDays = Math.floor((todayUtcMidnight - commitUtcMidnight) / 86_400_000);

		if (diffDays <= 0) return "today";
		if (diffDays === 1) return "1 day ago";
		return `${diffDays} days ago`;
	}

	let dailyGame = $state<GameMeta>(GAMES[0]);

	const computeDailyGame = () => {
		const today = new Date();
		const seed =
			today.getFullYear() * 10000 + (today.getMonth() + 1) * 100 + today.getDate();
		const index = seed % GAMES.length;
		return GAMES[index];
	};

	onMount(() => {
		dailyGame = computeDailyGame();
	});

	// The logo leans towards the pointer; with reduced motion it holds one angle that shows its depth.
	let tilt = $state({ x: 10, y: -12 });
	onMount(() => {
		if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		const onMove = (e: PointerEvent) => {
			const x = e.clientX / window.innerWidth - 0.5;
			const y = e.clientY / window.innerHeight - 0.5;
			tilt = { x: 6 - y * 26, y: x * 38 };
		};
		window.addEventListener("pointermove", onMove);
		return () => window.removeEventListener("pointermove", onMove);
	});

	const toneOf = (path: string) => GAMES.find((g) => g.path === path)?.tone ?? "tone-cyan";
</script>

<svelte:head>
	<title>Nanos Arcade</title>
</svelte:head>

<main class="min-h-screen px-5 pt-28 pb-16 md:pt-14">
	<div class="mx-auto max-w-5xl">
		<section class="flex flex-col items-center text-center">
			<p class="font-pixel-label arc-glow text-[0.55rem] text-neon-cyan">★ me when i click bombs ★</p>
			<h1 class="logoStage mt-7" aria-label="Nanos Arcade">
				<span class="logoSway block [transform-style:preserve-3d]">
					<span class="flex flex-col items-center gap-3 transition-transform duration-300 ease-out [transform-style:preserve-3d] sm:gap-4" style={`transform: rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)`}>
						<Extrude
							class="arc-title tone-yellow text-[2.4rem] sm:text-6xl md:text-7xl"
							faceClass="animate-flicker"
							layers={12}
							step={1.8}
							shade="#8a6800"
							faceShadow="0 0 18px color-mix(in srgb, var(--color-neon-yellow) 55%, transparent)"
						>
							Nanos
						</Extrude>
						<Extrude
							class="arc-title tone-pink text-xl tracking-[0.45em] sm:text-3xl md:text-4xl"
							layers={6}
							step={1.4}
							shade="#8a1a55"
							faceShadow="0 0 18px color-mix(in srgb, var(--color-neon-pink) 55%, transparent)"
						>
							Arcade
						</Extrude>
					</span>
				</span>
			</h1>
			<p class="mt-7 max-w-xl text-xl leading-snug text-dim sm:text-2xl">
				Minimal, fast arcade games with no ads, no tracking, and no distractions.
			</p>
			<p class="font-pixel-label animate-blink mt-6 text-[0.6rem] text-neon-yellow">Insert coin · press start</p>
		</section>

		<section class="mt-12 grid gap-5 md:grid-cols-[1fr_1fr]" aria-label="Quick play">
			{#if $lastGame}
				<a href={$lastGame.path} class={`arc-panel group flex items-center gap-4 p-4 transition-transform hover:-translate-y-0.5 ${toneOf($lastGame.path)}`}>
					<span class="grid size-12 shrink-0 place-items-center border-2 border-black bg-(--tone) text-ink">
						<RotateCcw size="20" strokeWidth={2.5} />
					</span>
					<span class="min-w-0">
						<span class="font-pixel-label block text-[0.5rem] text-(--tone)">Continue</span>
						<span class="mt-1 block truncate text-2xl leading-tight text-phosphor">{$lastGame.name}</span>
						<span class="block text-lg leading-tight text-dim">Pick up right where you left off.</span>
					</span>
				</a>
			{/if}
			<a
				href={dailyGame.path}
				class={`arc-panel group flex items-center gap-4 p-4 transition-transform hover:-translate-y-0.5 ${dailyGame.tone} ${$lastGame ? "" : "md:col-span-2"}`}
			>
				<span class="grid size-12 shrink-0 place-items-center border-2 border-black bg-(--tone) text-ink">
					<CalendarClock size="20" strokeWidth={2.5} />
				</span>
				<span class="min-w-0">
					<span class="font-pixel-label block text-[0.5rem] text-(--tone)">Daily challenge</span>
					<span class="mt-1 block truncate text-2xl leading-tight text-phosphor">{dailyGame.name}</span>
					<span class="block text-lg leading-tight text-dim">{dailyGame.tagline}</span>
				</span>
			</a>
		</section>

		<section class="mt-14" aria-labelledby="select-heading">
			<div class="mb-5 flex items-center gap-4">
				<h2 id="select-heading" class="font-pixel-label text-[0.65rem] text-phosphor">Select game</h2>
				<span class="h-0.5 flex-1 bg-[repeating-linear-gradient(90deg,var(--color-line)_0_8px,transparent_8px_14px)]"></span>
				<span class="font-pixel-label text-[0.5rem] text-faint">{GAMES.length} carts</span>
			</div>

			<ul class="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
				{#each GAMES as g, i (g.slug)}
					{@const Icon = GAME_ICONS[g.slug]}
					<li>
						<a
							href={g.path}
							class={`arc-panel group flex h-full flex-col transition-transform duration-100 hover:-translate-x-0.5 hover:-translate-y-0.5 active:translate-x-1 active:translate-y-1 ${g.tone}`}
						>
							<div class="arc-well relative m-3 mb-0 grid h-28 place-items-center overflow-hidden">
								<span class="absolute top-2 left-2 font-pixel-label text-[0.5rem] text-faint">0{i + 1}</span>
								<span class="arc-glow text-(--tone) transition-transform duration-150 group-hover:scale-110">
									<Icon size={48} strokeWidth={1.75} />
								</span>
							</div>
							<div class="flex flex-1 flex-col p-4 pt-3">
								<h3 class="arc-title text-[0.8rem] text-(--tone)">{g.name}</h3>
								<p class="mt-2 flex-1 text-lg leading-snug text-dim">{g.tagline}</p>
								<span class="font-pixel-label mt-4 inline-flex items-center gap-2 text-[0.5rem] text-phosphor/80 group-hover:text-(--tone)">
									<Play size="10" class="fill-current" /> Press start
								</span>
							</div>
						</a>
					</li>
				{/each}
				<li>
					<a
						href="/profile"
						class="arc-panel tone-pink group flex h-full flex-col transition-transform duration-100 hover:-translate-x-0.5 hover:-translate-y-0.5 active:translate-x-1 active:translate-y-1"
					>
						<div class="arc-well relative m-3 mb-0 grid h-28 place-items-center overflow-hidden">
							<span class="arc-glow text-(--tone) transition-transform duration-150 group-hover:scale-110">
								<UserRound size={48} strokeWidth={1.75} />
							</span>
						</div>
						<div class="flex flex-1 flex-col p-4 pt-3">
							<h3 class="arc-title text-[0.8rem] text-(--tone)">Profile</h3>
							<p class="mt-2 flex-1 text-lg leading-snug text-dim">Your name, settings and trophies.</p>
							<span class="font-pixel-label mt-4 inline-flex items-center gap-2 text-[0.5rem] text-phosphor/80 group-hover:text-(--tone)">
								<Play size="10" class="fill-current" /> View
							</span>
						</div>
					</a>
				</li>
			</ul>
		</section>

		<section class="arc-panel mt-14 p-5 sm:p-6" aria-labelledby="patch-heading">
			<div class="mb-4 flex flex-wrap items-baseline justify-between gap-3">
				<h2 id="patch-heading" class="font-pixel-label text-[0.65rem] text-neon-lime">Patch notes</h2>
				<a
					href="https://github.com/misternano/sveltekit"
					target="_blank"
					rel="noreferrer"
					class="font-pixel-label text-[0.5rem] text-neon-yellow underline decoration-2 underline-offset-4 hover:text-phosphor"
				>
					GitHub ↗
				</a>
			</div>

			{#if updates.length}
				<ul class="arc-well divide-y-2 divide-line/60">
					{#each updates as u (u.sha)}
						<li class="flex items-start gap-4 p-3 transition-colors hover:bg-panel/60 sm:p-4">
							<img
								alt={u.author.login}
								src={u.author.avatar_url}
								class="size-10 shrink-0 border-2 border-line bg-panel [image-rendering:pixelated]"
								loading="lazy"
								referrerpolicy="no-referrer"
							/>
							<div class="min-w-0 flex-1">
								<div class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
									{#if u.url}
										<a class="truncate text-xl leading-tight text-phosphor hover:text-neon-lime" href={u.url} target="_blank" rel="noreferrer">
											{u.title}
										</a>
									{:else}
										<span class="truncate text-xl leading-tight text-phosphor">{u.title}</span>
									{/if}
								</div>
								{#if u.description}
									<p class="line-clamp-2 text-lg leading-snug text-dim">{u.description}</p>
								{/if}
								<p class="mt-1 text-base text-faint tabular-nums">
									@{u.author.login} · {u.date} ({daysAgoLabel(u.date)})
								</p>
							</div>
							<span class="arc-chip shrink-0 tabular-nums" title="Commit">{u.sha.slice(0, 7)}</span>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="arc-well p-4 text-lg text-faint">&gt; no transmissions received_</p>
			{/if}
		</section>
	</div>
</main>

<footer class="font-pixel-label pb-8 text-center text-[0.5rem] text-faint">
	Nanos Arcade · built for quiet, focused play · © {new Date().getFullYear()}
</footer>

<style>
	.logoStage {
		perspective: 900px;
	}

	/* A slow idle drift, on top of the pointer lean. */
	.logoSway {
		animation: logo-sway 7s ease-in-out infinite;
	}

	@keyframes logo-sway {
		0%,
		100% {
			transform: rotateY(-8deg) rotateX(2deg);
		}
		50% {
			transform: rotateY(8deg) rotateX(-2deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.logoSway {
			animation: none;
		}
	}
</style>
