<script lang="ts">
	import { tick } from "svelte";
	import { ShieldQuestionMark } from "@lucide/svelte";
	import { unlockAchievement } from "#lib/achievements.ts";

	const faqs: Array<{ q: string; a: string }> = [
		{
			q: "Do you track me or use ads?",
			a: "No ads, no analytics trackers, no accounts. The site is built for quiet, focused play."
		},
		{
			q: "What is Nanos Arcade?",
			a: "A small collection of minimal arcade-style games that load fast and stay out of your way."
		},
		{
			q: "When will X game get added?",
			a: "Send me an email at arcade@bkclb.dev with suggestions."
		},
		{
			q: "Do you have leaderboards?",
			a: "No. The goal is low-pressure play. If a game stores anything, it stays on your device."
		},
		{
			q: "How does the Daily Challenge work?",
			a: "Each day highlights a different game. It's meant as a quick suggestion, not a competitive event."
		},
		{
			q: "How do tokens work?",
			a: "Tokens are play money shared by every game. They can't be bought, sold or cashed out. Solo games take a few tokens to start and pay out when you do well. Blackjack and Horse Racing let you bet them. Free play always costs nothing and pays nothing. Tokens live in your browser like the rest of your data."
		},
		{
			q: "What happens if I run out of tokens?",
			a: "Nothing bad. If you're almost out (under 25 tokens), your balance is automatically topped back up to 1,000 the next time you start a game or open a page. It never happens in the middle of a hand or a race."
		},
		{
			q: "Why do the casino games ask me to agree to a warning?",
			a: "Blackjack and Horse Racing simulate gambling, so they ask first. If you say no, they stay closed and you'll be taken back home, where you can change your answer any time you try to open one again."
		},
		{
			q: "Why don't some games remember my progress?",
			a: "Game's data is stored in locally in your browser, switching devices or clearing your cookies can cause this."
		},
		{
			q: "Can I request a game or report a bug?",
			a: "Yes. Share feedback via the repo/issues if you have them, or send me an email at arcade@bkclb.dev with what you'd like to see."
		},
		{
			q: "Can I contribute to the project?",
			a: "Yes, you can submit fixes or features through the repo's contribute branch. Follow the instructions there."
		}
	];

	let openedIndex = $state<number | null>(null);
	let faqSectionEl = $state<HTMLElement | null>(null);

	const openFaqByQuestion = async (question: string) => {
		const idx = faqs.findIndex((f) => f.q === question);
		if (idx === -1) return;

		openedIndex = idx;
		unlockAchievement("open-faq");

		await tick();
		faqSectionEl?.scrollIntoView({ behavior: "smooth", block: "start" });
	};
</script>

<main class="min-h-screen px-5 pt-28 pb-16 md:pt-14">
	<section class="mx-auto w-full max-w-3xl">
		<p class="font-pixel-label arc-glow text-[0.55rem] text-neon-cyan">&gt; About</p>
		<h1 class="arc-title tone-pink mt-4 text-3xl sm:text-5xl">Nanos Arcade</h1>
		<p class="mt-5 text-xl leading-snug text-dim sm:text-2xl">
			A tiny arcade cabinet on the web: quick-loading games, clean UI, and nothing competing for your
			attention.
		</p>

		<div class="arc-panel tone-lime mt-8 flex items-start gap-4 p-4 sm:p-5">
			<span class="grid size-12 shrink-0 place-items-center border-2 border-black bg-(--tone) text-ink">
				<ShieldQuestionMark size={22} strokeWidth={2.5} />
			</span>
			<div class="min-w-0">
				<p class="font-pixel-label text-[0.55rem] text-(--tone)">Privacy-first by default</p>
				<p class="mt-1.5 text-xl leading-snug text-dim">
					No accounts, no ads, no trackers. If anything is saved, it stays on your device.
				</p>
				<button
					type="button"
					class="arc-btn arc-btn-ghost tone-lime mt-4"
					onclick={() => openFaqByQuestion("Do you track me or use ads?")}
				>
					Read the FAQ ▶
				</button>
			</div>
		</div>

		<div bind:this={faqSectionEl} class="arc-panel mt-8 scroll-mt-24 p-4 sm:p-6">
			<div class="mb-5 flex items-center gap-4">
				<h2 class="font-pixel-label text-[0.65rem] text-neon-yellow">FAQ</h2>
				<span class="h-0.5 flex-1 bg-[repeating-linear-gradient(90deg,var(--color-line)_0_8px,transparent_8px_14px)]"></span>
				<span class="font-pixel-label text-[0.5rem] text-faint">{faqs.length} entries</span>
			</div>
			<div class="flex flex-col gap-3">
				{#each faqs as item, i (item.q)}
					<details
						class="arc-well group open:border-neon-yellow"
						open={openedIndex === i}
					>
						<summary
							class="flex cursor-pointer list-none items-center gap-3 px-4 py-3 text-xl leading-snug text-phosphor select-none hover:text-neon-yellow [&::-webkit-details-marker]:hidden"
							onclick={(e) => {
								e.preventDefault();
								openedIndex = openedIndex === i ? null : i;
								if (openedIndex !== null) unlockAchievement("open-faq");
							}}
						>
							<span class="font-pixel text-[0.55rem] text-neon-yellow transition-transform group-open:rotate-90" aria-hidden="true">▶</span>
							{item.q}
						</summary>
						<p class="border-t-2 border-line/60 px-4 py-3 pl-10 text-lg leading-snug text-dim">{item.a}</p>
					</details>
				{/each}
			</div>
		</div>
		<p class="font-pixel-label mt-10 text-center text-[0.5rem] text-faint">
			Nanos Arcade · built for quiet, focused play
		</p>
	</section>
</main>
