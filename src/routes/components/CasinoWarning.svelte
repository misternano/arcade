<script lang="ts">
	import { onMount } from "svelte"
	import { TriangleAlert } from "@lucide/svelte"
	import { casinoNames } from "#lib/casinoConsent.ts"

	/**
	 * The casino warning, as a full-screen dialog. "ask" stands in front of a casino game the first time;
	 * "declined" shows on the home page after a player said no, and lets them change their answer.
	 */
	interface Props {
		mode: "ask" | "declined"
		/** The game the player was trying to open. */
		game: string
		onagree: () => void
		ondecline: () => void
	}

	let { mode, game, onagree, ondecline }: Props = $props()

	// Focus the dialog itself, not either answer, so neither is picked by a stray Enter.
	let dialog = $state<HTMLDivElement>()
	onMount(() => dialog?.focus({ preventScroll: true }))

	const names = casinoNames()
	const list = $derived(names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? game))
</script>

<div class="fixed inset-0 z-[70] overflow-y-auto" data-casino-warning={mode}>
	<div class="fixed inset-0 bg-ink/90 backdrop-blur-sm"></div>
	<!-- min-h-full + centring inside the scroller, so a dialog taller than a small phone scrolls from its top. -->
	<div class="relative grid min-h-full place-items-center p-3 sm:p-4">
	<div
		class="arc-panel tone-orange animate-pop-in relative w-full max-w-md p-5 outline-none sm:p-6"
		role="dialog"
		aria-modal="true"
		tabindex="-1"
		bind:this={dialog}
		aria-labelledby="casino-warning-title"
	>
		<p class="font-pixel-label flex items-center gap-2 text-[0.5rem] text-(--tone)">
			<TriangleAlert size={14} strokeWidth={2.5} />
			{mode === "ask" ? "Casino warning" : "Casino games are off"}
		</p>

		{#if mode === "ask"}
			<h2 id="casino-warning-title" class="arc-title mt-4 text-xl text-phosphor sm:text-2xl">Before you play</h2>
			<p class="mt-3 text-base leading-snug text-dim sm:text-lg">
				<span class="text-phosphor">{game}</span> is a simulated gambling game, just for fun.
			</p>
		{:else}
			<h2 id="casino-warning-title" class="arc-title mt-4 text-xl text-phosphor sm:text-2xl">You said no</h2>
			<p class="mt-3 text-base leading-snug text-dim sm:text-lg">
				You didn't agree to the casino warning, so {list} stay closed. Changed your mind? Read it again below.
			</p>
		{/if}

		<ul class="mt-3 list-disc space-y-1.5 pl-5 text-base leading-snug text-dim sm:text-lg marker:text-(--tone)">
			<li>Tokens are play money. They can't be bought, sold or cashed out, and you can't win anything real.</li>
			<li>It's meant for adults. If you're under 18 (or the gambling age where you live), please don't play.</li>
			<li>If gambling is a problem for you, give these games a miss. In the US, help is free on 1-800-GAMBLER.</li>
		</ul>

		<div class={`mt-5 flex flex-col gap-2.5 ${mode === "ask" ? "sm:flex-row-reverse" : ""}`}>
			<button type="button" class="arc-btn tone-yellow grow" onclick={onagree} data-casino-agree>
				{mode === "ask" ? "I agree, let me in" : `I agree, open ${game}`}
			</button>
			<button type="button" class="arc-btn arc-btn-ghost tone-violet grow" onclick={ondecline} data-casino-decline>
				{mode === "ask" ? "No thanks" : "Keep them off"}
			</button>
		</div>
		<p class="mt-3 text-base leading-snug text-faint">Your answer is saved on this device.</p>
	</div>
	</div>
</div>
