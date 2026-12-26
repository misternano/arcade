<script lang="ts">
	import "../app.css";
	import { X, Menu, ChevronLeft, ChevronRight, CircleQuestionMark, Trophy, UserRound } from "@lucide/svelte";
	import { CasinoWarning, MovedNotice, TokenBadge, Extrude, NavBarGames } from "./components";
	import { page } from "$app/state";
	import { GAMES, normalizePathname, syncLastGameFromPath, type GameMeta } from "#lib/game.ts";
	import { afterNavigate, goto } from "$app/navigation";
	import { onMount } from "svelte";
	import { readJsonStorage, STORAGE_KEYS, writeJsonStorage } from "#lib/storage.ts";
	import { topUpIfLow } from "#lib/wallet.ts";
	import { casinoConsent, casinoGameAt, setCasinoConsent } from "#lib/casinoConsent.ts";
	import { crtLines } from "#lib/profile.ts";
	import { fromOldAddress } from "#lib/moved.ts";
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

	const toggleCollapsed = () => {
		hideTip();
		setCollapsed(!collapsed);
	};

	// The sidebar's icons name themselves in one tooltip, moved to whichever is hovered or focused. It is
	// fixed to the page because the sidebar clips (and scrolls) its contents.
	type Tip = { text: string; tone: string; side: "right" | "top"; x: number; y: number };
	let tip = $state<Tip | null>(null);
	let tipTimer: ReturnType<typeof setTimeout> | undefined;

	const hideTip = () => {
		clearTimeout(tipTimer);
		tip = null;
	};

	const showTip = (target: EventTarget | null) => {
		clearTimeout(tipTimer);
		const el = target instanceof Element ? target.closest<HTMLElement>("[data-tip]") : null;
		if (!el) {
			// A beat's grace, so it slides from item to item instead of blinking across the gaps.
			tipTimer = setTimeout(hideTip, 80);
			return;
		}
		const box = el.getBoundingClientRect();
		const middle = box.left + box.width / 2;
		tip = {
			text: el.dataset.tip ?? "",
			tone: getComputedStyle(el).getPropertyValue("--tone"),
			...(collapsed ? { side: "right", x: middle, y: box.top + box.height / 2 } : { side: "top", x: middle, y: box.top })
		};
	};

	afterNavigate(() => {
		close();
		hideTip();
		// Between pages nothing is riding on a round: top up a player who has run low.
		topUpIfLow();
	});

	let mounted = $state(false);
	let showMoved = $state(false);

	$effect(() => {
		document.documentElement.dataset.crt = $crtLines ? "on" : "off";
	});

	onMount(() => {
		mounted = true;
		showMoved = fromOldAddress();
		recordArcadeVisit();
		const parsed = readJsonStorage<{ collapsed?: boolean } | null>(STORAGE_KEYS.arcade.menu, null);
		if (typeof parsed?.collapsed === "boolean") collapsed = parsed.collapsed;

		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return;
			close();
			hideTip();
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

	/** Everything the sidebar lists: the games, Home, and the three buttons at the bottom. */
	const MENU_ITEMS = GAMES.length + 4;
	const sidebarWidth = $derived(collapsed ? "4.5rem" : "16rem");
	const onHome = $derived(currentPath === "/");
</script>

<!-- The sidebar's bottom row: icon buttons, or plain tiles like the games' when the menu is shrunk. -->
{#snippet pageLink(href: string, label: string, tone: string, Icon: typeof Trophy)}
	{@const active = currentPath === href}
	<a
		{href}
		class={cn(tone, collapsed ? "arc-tile" : "arc-btn px-0", !collapsed && !active && "arc-btn-ghost")}
		aria-label={label}
		aria-current={active ? "page" : undefined}
		data-tip={label}
	>
		<Icon size={collapsed ? 19 : 14} strokeWidth={collapsed ? 2.25 : 2.5} />
	</a>
{/snippet}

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

	.navTip {
		transform: translate(-50%, calc(-100% - 0.75rem));
		animation: tip-in 90ms steps(3, end) both;
	}

	/* Clear of the shrunk sidebar's edge, level with the icon. */
	.navTip.right {
		transform: translate(2.75rem, -50%);
	}

	/* A stepped pixel arrow pointing back at the icon. */
	.navTip::before {
		content: "";
		position: absolute;
		top: 100%;
		left: calc(50% - 6px);
		width: 12px;
		height: 6px;
		background: var(--tone);
		clip-path: polygon(0 0, 100% 0, 100% 34%, 83% 34%, 83% 67%, 67% 67%, 67% 100%, 33% 100%, 33% 67%, 17% 67%, 17% 34%, 0 34%);
	}

	.navTip.right::before {
		top: calc(50% - 6px);
		right: 100%;
		left: auto;
		width: 6px;
		height: 12px;
		clip-path: polygon(100% 0, 100% 100%, 66% 100%, 66% 83%, 33% 83%, 33% 67%, 0 67%, 0 33%, 33% 33%, 33% 17%, 66% 17%, 66% 0);
	}

	@keyframes tip-in {
		from {
			opacity: 0;
		}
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
	style={`--sidebar-w:${sidebarWidth};--menu-items:${MENU_ITEMS};`}
	aria-label="Primary navigation"
	onpointerover={(e) => e.pointerType === "mouse" && showTip(e.target)}
	onpointerleave={hideTip}
	onfocusin={(e) => e.target instanceof Element && e.target.matches(":focus-visible") && showTip(e.target)}
	onfocusout={hideTip}
>
	<div class="arc-panel flex h-full w-full flex-col overflow-hidden">
		<!-- The logo (home) and your tokens share one block, so the game list gets the height. -->
		<div class={cn("flex flex-col border-b-2 border-line bg-ink/40", collapsed ? "gap-2.5 px-1.5 py-3" : "gap-3 px-3 py-3.5")}>
			<a href="/" class={cn("block transition-opacity hover:opacity-80", collapsed ? "text-center" : "flex items-baseline gap-2.5 px-1")} aria-label="Nanos Arcade home">
				{#if collapsed}
					<span class="arc-title tone-yellow block text-[0.55rem]">Nanos</span>
				{:else}
					<span class="arc-title tone-yellow text-[0.95rem] tracking-wide">Nanos</span>
					<span class="arc-title tone-pink text-[0.7rem] tracking-[0.3em]">Arcade</span>
				{/if}
			</a>
			<TokenBadge compact={collapsed} />
		</div>

		<nav class={cn("nav-scroll flex-1 overflow-y-auto px-2 pb-2", collapsed ? "pt-2" : "pt-3")} aria-label="Games" onscroll={hideTip}>
			<NavBarGames {collapsed} />
		</nav>

		<!-- One row of icon buttons (a column when the menu is shrunk); each says what it is on hover. -->
		<div class={cn("grid border-t-2 border-line bg-ink/30", collapsed ? "grid-cols-1 px-2 py-2" : "grid-cols-3 gap-2 p-2.5")}>
			{@render pageLink("/profile", "Profile", "tone-pink", UserRound)}
			{@render pageLink("/about", "About & FAQ", "tone-cyan", CircleQuestionMark)}
			<button
				type="button"
				onclick={toggleCollapsed}
				class={cn("tone-violet", collapsed ? "arc-tile" : "arc-btn arc-btn-ghost px-0")}
				aria-label={collapsed ? "Expand menu" : "Shrink menu"}
				data-tip={collapsed ? "Expand menu" : "Shrink menu"}
			>
				{#if collapsed}
					<ChevronRight size="19" strokeWidth={2.5} />
				{:else}
					<ChevronLeft size="14" strokeWidth={3} />
				{/if}
			</button>
		</div>
	</div>
</aside>

{#if tip}
	<div
		class={cn(
			"navTip font-pixel-label pointer-events-none fixed z-[70] border-2 border-(--tone) bg-ink px-2.5 py-1.5 whitespace-nowrap text-(--tone) shadow-[4px_4px_0_0_#000]",
			tip.side
		)}
		style={`--tone:${tip.tone};left:${tip.x}px;top:${tip.y}px;`}
		aria-hidden="true"
	>
		{tip.text}
	</div>
{/if}

<nav class="fixed inset-x-0 top-3 z-50 px-3 sm:px-6 md:hidden" aria-label="Primary navigation">
	<div class="mx-auto max-w-6xl">
		<div class="arc-panel flex items-center justify-between gap-3 px-3 py-2.5">
			<a href="/" class="flex items-baseline gap-2" onclick={close} aria-label="Nanos Arcade home">
				<span class="arc-title tone-yellow text-[0.8rem]">Nanos</span>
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
			<div class="arc-panel animate-pop-in mt-3 flex max-h-[calc(100dvh-6.25rem)] flex-col gap-3 p-3">
				<div class="nav-scroll min-h-0 flex-1 overflow-y-auto"><NavBarGames onnavigate={close} /></div>
				<div class="grid shrink-0 grid-cols-2 gap-2.5 border-t-2 border-line pt-3">
					<a href="/profile" class="arc-btn arc-btn-ghost tone-pink" onclick={close}>
						<UserRound size="14" strokeWidth={2.5} /> Profile
					</a>
					<a href="/about" class="arc-btn arc-btn-ghost tone-cyan" onclick={close}>
						<CircleQuestionMark size="14" strokeWidth={2.5} /> About
					</a>
				</div>
			</div>
		{/if}
	</div>
</nav>

<div class="layout" style={`--sidebar-w:${sidebarWidth};`} inert={showMoved || (casinoLocked && mounted && $casinoConsent === null)}>
	{@render children?.()}
</div>

{#if showMoved}
	<MovedNotice onclose={() => (showMoved = false)} />
{:else if casinoGame && casinoLocked}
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
	<!-- Over the page's title, clear of the game and its controls: on a phone there is room for two. -->
	<div
		class="pointer-events-none fixed inset-x-4 top-19 z-[80] flex flex-col items-center gap-3 md:top-2 md:right-3 md:left-[calc(var(--sidebar-w)+0.75rem)] md:flex-row md:flex-wrap md:items-start md:justify-center"
		style={`--sidebar-w:${sidebarWidth};`}
		aria-live="polite"
		aria-atomic="false"
	>
		{#each $achievementToasts as toast (toast.id)}
			<section class={cn("arc-panel animate-pop-in pointer-events-auto w-full max-w-[23rem] p-3 max-md:nth-last-[n+3]:hidden md:w-auto md:max-w-[30rem]", toastTone[toast.category])}>
				<div class="flex items-start gap-3">
					<div class="grid size-11 shrink-0 place-items-center border-2 border-black bg-neon-yellow text-ink shadow-[inset_-3px_-3px_0_rgb(0_0_0/0.3)] [perspective:160px]">
						<span class="trophySpin block [transform-style:preserve-3d]">
							<Extrude layers={5} step={0.9} shade="#7a5a00"><Trophy size="22" strokeWidth={2.75} class="block" /></Extrude>
						</span>
					</div>
					<div class="min-w-0 flex-1">
						<p class="font-pixel-label text-[0.5rem] text-(--tone)">Achievement unlocked!</p>
						<p class="mt-1 truncate text-xl leading-tight text-phosphor">{toast.title}</p>
						<p class="line-clamp-2 text-base leading-snug text-dim max-md:hidden">{toast.description}</p>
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
