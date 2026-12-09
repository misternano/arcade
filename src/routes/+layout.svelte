<script lang="ts">
	import "../app.css";
	import { X, Menu, ChevronLeft, ChevronRight, House, CircleQuestionMark, Trophy } from "@lucide/svelte";
	import { CasinoWarning, TokenBadge, Extrude, NavBarGames } from "./components";
	import { page } from "$app/state";
	import { normalizePathname, syncLastGameFromPath, type GameMeta } from "#lib/game.ts";
	import { afterNavigate, goto } from "$app/navigation";
	import { onMount } from "svelte";
	import { readJsonStorage, STORAGE_KEYS, writeJsonStorage } from "#lib/storage.ts";
	import { topUpIfLow } from "#lib/wallet.ts";
	import { casinoConsent, casinoGameAt, setCasinoConsent } from "#lib/casinoConsent.ts";
	import { achievementToasts, dismissAchievementToast, recordArcadeVisit, unlockGameOpened } from "#lib/achievements.ts";
	import type { AchievementCategory } from "#lib/achievements.ts";
	interface Props {
		children?: import('svelte').Snippet;
	}

	let { children }: Props = $props();

	let open = $state(false);
	const close = () => (open = false);
	const toggle = () => (open = !open);

	let collapsed = $state(false);

	const setCollapsed = (value: boolean) => {
		collapsed = value;
		writeJsonStorage(STORAGE_KEYS.arcade.menu, { collapsed: value });
	};

	const toggleCollapsed = () => setCollapsed(!collapsed);

	afterNavigate(() => {
		close();
		// Between pages nothing is riding on a round: top up a player who has run low.
		topUpIfLow();
	});

	let mounted = $state(false);

	onMount(() => {
		mounted = true;
		recordArcadeVisit();
		const parsed = readJsonStorage<{ collapsed?: boolean } | null>(STORAGE_KEYS.arcade.menu, null);
		if (typeof parsed?.collapsed === "boolean") collapsed = parsed.collapsed;

		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape") close();
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	});

	function cn(...classes: Array<string | false | null | undefined>) {
		return classes.filter(Boolean).join(" ");
	}

	const toastTone: Record<AchievementCategory, string> = {
		arcade: "tone-yellow",
		tictactoe: "tone-pink",
		sudoku: "tone-violet",
		snake: "tone-lime",
		blackjack: "tone-orange",
		minesweeper: "tone-cyan",
		dotsboxes: "tone-red",
		battleship: "tone-blue",
		horseracing: "tone-yellow",
		bricks: "tone-pink",
		fourinarow: "tone-yellow",
		crazyeights: "tone-lime",
		reversi: "tone-cyan",
		checkers: "tone-pink",
		chess: "tone-violet"
	};

	const currentPath = $derived(normalizePathname(page.url.pathname));
	// Casino games wait behind a warning until the player agrees; declining sends them home, where a
	// note says why and lets them change their answer.
	const casinoGame = $derived(casinoGameAt(currentPath));
	let declinedFrom = $state<GameMeta | null>(null);
	const casinoLocked = $derived(!!casinoGame && (!mounted || $casinoConsent !== "agree"));

	$effect(() => {
		if (!mounted || !casinoGame || $casinoConsent !== "disagree") return;
		declinedFrom = casinoGame;
		void goto("/", { replaceState: true });
	});

	const agreeCasino = () => {
		setCasinoConsent("agree");
		const next = declinedFrom;
		declinedFrom = null;
		if (next && !casinoGame) void goto(next.path);
	};
	const declineCasino = () => {
		setCasinoConsent("disagree");
		if (!casinoGame) declinedFrom = null;
	};

	$effect(() => {
		// A casino game only counts as opened (and as the last game played) once the warning is agreed.
		if (casinoGame && (!mounted || $casinoConsent !== "agree")) return;
		const game = syncLastGameFromPath(currentPath);
		if (game) unlockGameOpened(game.slug);
	});

	const sidebarWidth = $derived(collapsed ? "4.5rem" : "16rem");
	const onHome = $derived(currentPath === "/");
</script>

<style>
	@media (min-width: 768px) {
		.layout {
			padding-left: calc(var(--sidebar-w) + 0.75rem);
		}
	}

	/* On very short screens the game list may still scroll: a thin bar that matches the cabinet. */
	.nav-scroll {
		scrollbar-width: thin;
		scrollbar-color: var(--color-line) transparent;
	}

	/* The toast's trophy spins in as a solid piece, then keeps turning to catch the light. */
	.trophySpin {
		animation:
			trophy-spin 1.6s cubic-bezier(0.25, 0.6, 0.3, 1) both,
			trophy-sway 3.2s ease-in-out 1.6s infinite;
	}

	@keyframes trophy-spin {
		from {
			transform: rotateY(-720deg) scale(0.4);
		}
		to {
			transform: rotateY(0) scale(1);
		}
	}

	@keyframes trophy-sway {
		0%,
		100% {
			transform: rotateY(0) rotateX(0);
		}
		25% {
			transform: rotateY(35deg) rotateX(8deg);
		}
		75% {
			transform: rotateY(-35deg) rotateX(-6deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.trophySpin {
			animation: none;
			transform: rotateY(-25deg);
		}
	}
</style>

<aside
	class={cn(
		"fixed top-3 bottom-3 left-3 z-50 hidden md:flex",
		"transition-[width] duration-200 ease-out",
		collapsed ? "w-[4.5rem]" : "w-64"
	)}
	style={`--sidebar-w:${sidebarWidth};`}
	aria-label="Primary navigation"
>
	<div class="arc-panel flex h-full w-full flex-col overflow-hidden">
		<!-- The logo (home) and your tokens share one block, so the game list gets the height. -->
		<div class={cn("flex flex-col border-b-2 border-line bg-ink/40", collapsed ? "gap-2.5 px-1.5 py-3" : "gap-3 px-3 py-3.5")}>
			<a href="/" class={cn("block transition-opacity hover:opacity-80", collapsed ? "text-center" : "flex items-baseline gap-2.5 px-1")} aria-label="BKCLB Arcade home">
				{#if collapsed}
					<span class="arc-title tone-yellow block text-[0.55rem]">BKCLB</span>
				{:else}
					<span class="arc-title tone-yellow text-[0.95rem] tracking-wide">BKCLB</span>
					<span class="arc-title tone-pink text-[0.7rem] tracking-[0.3em]">Arcade</span>
				{/if}
			</a>
			<TokenBadge compact={collapsed} />
		</div>

		<nav class="nav-scroll flex-1 overflow-y-auto px-2 pt-3 pb-2" aria-label="Games">
			<NavBarGames {collapsed} />
		</nav>

		<!-- One row of icon buttons (a column when the menu is shrunk); each says what it is on hover. -->
		<div class={cn("grid border-t-2 border-line bg-ink/30 p-2.5", collapsed ? "grid-cols-1 gap-1.5 *:py-1.5" : "grid-cols-4 gap-2")}>
			<a href="/" class={cn("arc-btn tone-yellow px-0", !onHome && "arc-btn-ghost")} aria-label={onHome ? "Home" : "Return home"} title="Home" aria-current={onHome ? "page" : undefined}>
				<House size="14" strokeWidth={2.5} />
			</a>
			<a
				href="/achievements"
				class={cn("arc-btn tone-pink px-0", currentPath !== "/achievements" && "arc-btn-ghost")}
				aria-current={currentPath === "/achievements" ? "page" : undefined}
				aria-label="Trophies"
				title="Trophies"
			>
				<Trophy size="14" strokeWidth={2.5} />
			</a>
			<a
				href="/about"
				class={cn("arc-btn tone-cyan px-0", currentPath !== "/about" && "arc-btn-ghost")}
				aria-label="About and FAQ"
				title="About & FAQ"
				aria-current={currentPath === "/about" ? "page" : undefined}
			>
				<CircleQuestionMark size="14" strokeWidth={2.5} />
			</a>
			<button
				type="button"
				onclick={toggleCollapsed}
				class="arc-btn arc-btn-ghost tone-violet px-0"
				aria-label={collapsed ? "Expand menu" : "Collapse menu"}
				title={collapsed ? "Expand menu" : "Shrink menu"}
			>
				{#if collapsed}
					<ChevronRight size="14" strokeWidth={3} />
				{:else}
					<ChevronLeft size="14" strokeWidth={3} />
				{/if}
			</button>
		</div>
	</div>
</aside>

<nav class="fixed inset-x-0 top-3 z-50 px-3 sm:px-6 md:hidden" aria-label="Primary navigation">
	<div class="mx-auto max-w-6xl">
		<div class="arc-panel flex items-center justify-between gap-3 px-3 py-2.5">
			<a href="/" class="flex items-baseline gap-2" onclick={close} aria-label="BKCLB Arcade home">
				<span class="arc-title tone-yellow text-[0.8rem]">BKCLB</span>
				<span class="arc-title tone-pink text-[0.6rem] tracking-[0.25em]">Arcade</span>
			</a>

			<div class="ml-auto"><TokenBadge compact /></div>
			<button
				type="button"
				class="arc-btn arc-btn-ghost tone-cyan px-2.5 py-2"
				aria-label={open ? "Close menu" : "Open menu"}
				aria-expanded={open}
				onclick={toggle}
			>
				{#if open}
					<X size="16" strokeWidth={3} />
				{:else}
					<Menu size="16" strokeWidth={3} />
				{/if}
			</button>
		</div>

		{#if open}
			<div class="arc-panel animate-pop-in mt-3 flex flex-col gap-3 p-3">
				<NavBarGames onnavigate={close} />
				<div class="grid grid-cols-2 gap-2.5 border-t-2 border-line pt-3">
					<a href="/achievements" class="arc-btn arc-btn-ghost tone-yellow" onclick={close}>
						<Trophy size="14" strokeWidth={2.5} /> Trophies
					</a>
					<a href="/about" class="arc-btn arc-btn-ghost tone-cyan" onclick={close}>
						<CircleQuestionMark size="14" strokeWidth={2.5} /> About
					</a>
				</div>
			</div>
		{/if}
	</div>
</nav>

<div class="layout" style={`--sidebar-w:${sidebarWidth};`} inert={casinoLocked && mounted && $casinoConsent === null}>
	{@render children?.()}
</div>

{#if casinoGame && casinoLocked}
	{#if mounted && $casinoConsent === null}
		<CasinoWarning mode="ask" game={casinoGame.name} onagree={agreeCasino} ondecline={declineCasino} />
	{:else}
		<!-- Hides the game while the answer is read (or while a "no" sends the player home). -->
		<div class="fixed inset-0 z-40 bg-ink"></div>
	{/if}
{:else if declinedFrom && onHome}
	<CasinoWarning mode="declined" game={declinedFrom.name} onagree={agreeCasino} ondecline={declineCasino} />
{/if}

{#if $achievementToasts.length}
	<div
		class="fixed right-4 bottom-4 z-[80] flex w-[min(23rem,calc(100vw-2rem))] flex-col gap-3 md:right-5 md:bottom-5"
		aria-live="polite"
		aria-atomic="false"
	>
		{#each $achievementToasts as toast (toast.id)}
			<section class={cn("arc-panel animate-pop-in p-3", toastTone[toast.category])}>
				<div class="flex items-start gap-3">
					<div class="grid size-11 shrink-0 place-items-center border-2 border-black bg-neon-yellow text-ink shadow-[inset_-3px_-3px_0_rgb(0_0_0/0.3)] [perspective:160px]">
						<span class="trophySpin block [transform-style:preserve-3d]">
							<Extrude layers={5} step={0.9} shade="#7a5a00"><Trophy size="22" strokeWidth={2.75} class="block" /></Extrude>
						</span>
					</div>
					<div class="min-w-0 flex-1">
						<p class="font-pixel-label text-[0.5rem] text-(--tone)">Achievement unlocked!</p>
						<p class="mt-1 truncate text-xl leading-tight text-phosphor">{toast.title}</p>
						<p class="line-clamp-2 text-base leading-snug text-dim">{toast.description}</p>
					</div>
					<button
						type="button"
						class="grid size-7 shrink-0 place-items-center border-2 border-transparent text-dim transition-colors hover:border-line hover:text-phosphor"
						aria-label="Dismiss achievement notification"
						onclick={() => dismissAchievementToast(toast.id)}
					>
						<X size="14" strokeWidth={3} />
					</button>
				</div>
			</section>
		{/each}
	</div>
{/if}
