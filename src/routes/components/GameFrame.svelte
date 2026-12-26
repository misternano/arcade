<script lang="ts">
	import type { Snippet } from "svelte"
	import type { HTMLAttributes } from "svelte/elements"
	import { GAMES, type GameId } from "#lib/game.ts"
	import HowToPlay from "./HowToPlay.svelte"

	/**
	 * The cabinet every game is played in: its name, then one panel with the scores along the top, the game on
	 * its screen and the controls underneath, and the rules folded away below. A square board `w-(--board)`
	 * fills the screen while keeping the whole cabinet in view; other shapes go by the room there is,
	 * `--screen-w` by `--screen-h`.
	 */
	interface Props extends Omit<HTMLAttributes<HTMLElement>, "children" | "class"> {
		game: GameId
		/** The line over the name. */
		kicker: string
		/** For games that need the room, such as two boards side by side. */
		wide?: boolean
		/** For a card table or a track, which goes right up to the edges of the screen. */
		flush?: boolean
		/** Rows of controls beyond the usual one, which the board makes room for. */
		moreRows?: number
		/** The scores or the players. */
		top?: Snippet
		children: Snippet
		/** Cards over the screen: the coin slot, the result. */
		overlay?: Snippet
		controls?: Snippet
		rules?: Snippet
	}

	let { game, kicker, wide = false, flush = false, moreRows = 0, top, children, overlay, controls, rules, ...rest }: Props = $props()

	const { name, tone } = $derived(GAMES.find((g) => g.slug === game)!)
</script>

<main class="@container flex min-h-screen flex-col items-center overflow-x-clip px-2 pt-26 pb-4 sm:px-5 md:pt-6 md:pb-3" {...rest}>
	<header class="mb-4 text-center">
		<p class="font-pixel-label arc-glow text-[0.55rem] text-neon-cyan">&gt; {kicker}</p>
		<!-- Every letter is as wide as it is tall, so this is the size at which the name still fits. -->
		<h1 class={`arc-title mt-2.5 whitespace-nowrap ${tone}`} style={`font-size:min(2.25rem, calc(94cqw / ${name.length}))`}>{name}</h1>
	</header>

	<section class={`cabinet arc-panel flex w-full flex-col gap-2 p-2 sm:gap-3 sm:p-3 max-w-(--most) ${tone}`} style={`--most:${wide ? 64 : 44}rem;--more:${moreRows * 3.25}rem`} aria-label={name}>
		{@render top?.()}
		<div class={`arc-well relative grid min-w-0 place-items-center ${flush ? "" : "p-1 sm:p-3"}`} data-screen>
			{@render children()}
			{@render overlay?.()}
		</div>
		{@render controls?.()}
	</section>

	{#if rules}<HowToPlay class="mt-3.5">{@render rules()}</HowToPlay>{/if}
</main>

<style>
	/* What the panel's edges leave across the window, and everything above and below the screen leaves down it. */
	.cabinet {
		--screen-w: calc(min(100cqw, var(--most)) - 2rem);
		--screen-h: max(20rem, 100svh - 20.5rem - var(--more));
		--board: min(var(--screen-w), var(--screen-h), 36rem);
	}

	@media (width >= 40rem) {
		.cabinet {
			--screen-w: calc(min(100cqw, var(--most)) - 3.5rem);
		}
	}

	/* The line about what is going on moves under the scores. */
	@container (width < 44rem) {
		.cabinet {
			--screen-h: max(20rem, 100svh - 22.875rem - var(--more));
		}
	}
</style>
