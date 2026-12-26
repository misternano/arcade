<script lang="ts">
	import { onMount } from "svelte";
	import { Check, CircleQuestionMark, Lock } from "@lucide/svelte";
	import { ACHIEVEMENTS, achievements, refreshAchievements, unlockAchievement } from "#lib/achievements.ts";
	import type { AchievementCategory } from "#lib/achievements.ts";
	import { crtLines, NAME_MAX, playerName, setCrtLines, setPlayerName } from "#lib/profile.ts";
	import { readNumberStorage, STORAGE_KEYS } from "#lib/storage.ts";
	import { tokens } from "#lib/wallet.ts";

	const categoryOrder: AchievementCategory[] = ["arcade", "tictactoe", "sudoku", "snake", "blackjack", "minesweeper", "dotsboxes", "battleship", "horseracing", "bricks", "fourinarow", "crazyeights", "reversi", "checkers", "chess"];

	const categoryMeta: Record<AchievementCategory, { label: string; eyebrow: string; tone: string }> = {
		arcade: { label: "Arcade", eyebrow: "Cabinet-wide", tone: "tone-yellow" },
		tictactoe: { label: "Tic-Tac-Toe", eyebrow: "Lines & traps", tone: "tone-pink" },
		sudoku: { label: "Sudoku", eyebrow: "Logic board", tone: "tone-violet" },
		snake: { label: "Snake", eyebrow: "Score chase", tone: "tone-lime" },
		blackjack: { label: "Blackjack", eyebrow: "Cards & tokens", tone: "tone-orange" },
		minesweeper: { label: "Minesweeper", eyebrow: "Flags & nerve", tone: "tone-cyan" },
		dotsboxes: { label: "Dots & Boxes", eyebrow: "Lines & chains", tone: "tone-red" },
		battleship: { label: "Battleship", eyebrow: "Hunt & sink", tone: "tone-blue" },
		horseracing: { label: "Horse Racing", eyebrow: "Night meeting", tone: "tone-yellow" },
		bricks: { label: "Brick Breaker", eyebrow: "Wall breaker", tone: "tone-pink" },
		fourinarow: { label: "Four in a Row", eyebrow: "Stack & connect", tone: "tone-yellow" },
		crazyeights: { label: "Crazy Eights", eyebrow: "Wild cards", tone: "tone-lime" },
		reversi: { label: "Reversi", eyebrow: "Trap & flip", tone: "tone-cyan" },
		checkers: { label: "Checkers", eyebrow: "Jump & crown", tone: "tone-pink" },
		chess: { label: "Chess", eyebrow: "Check & mate", tone: "tone-violet" }
	};

	// Everything here lives in the browser, so the server's copy of the page leaves it blank.
	let mounted = $state(false);
	/** The name as typed; the profile keeps the tidied version. */
	let draft = $state("");
	let best = $state({ snake: 0, bricks: 0 });

	onMount(() => {
		mounted = true;
		draft = $playerName;
		best = {
			snake: readNumberStorage(STORAGE_KEYS.games.snake.hiScore, 0, { min: 0 }),
			bricks: readNumberStorage(STORAGE_KEYS.games.bricks.hiScore, 0, { min: 0 })
		};
		unlockAchievement("open-achievements");
		refreshAchievements();
	});

	let unlocked = $derived($achievements.filter((achievement) => achievement.unlocked).length);
	let percent = $derived(Math.round((unlocked / ACHIEVEMENTS.length) * 100));
	const stats = $derived([
		{ label: "Tokens", value: $tokens },
		{ label: "Snake best", value: best.snake },
		{ label: "Bricks best", value: best.bricks }
	]);
	let groupedAchievements = $derived(categoryOrder.map((category) => {
		const items = $achievements.filter((achievement) => achievement.category === category);
		const done = items.filter((achievement) => achievement.unlocked).length;
		return {
			category,
			items,
			done,
			total: items.length,
			percent: items.length ? Math.round((done / items.length) * 100) : 0
		};
	}));

	const formatUnlockedAt = (value: number | null) => {
		if (!value) return "Locked";
		return new Intl.DateTimeFormat(undefined, {
			month: "short",
			day: "numeric",
			year: "numeric"
		}).format(new Date(value));
	};
</script>

<!-- 20-segment meter, like an arcade power bar. -->
{#snippet meter(pct: number, segments = 20)}
	<div class="flex gap-0.5" role="presentation">
		{#each Array.from({ length: segments }, (_, n) => n) as n (n)}
			<span class={`h-3 flex-1 border border-black ${n < Math.ceil((pct / 100) * segments) ? "bg-(--tone)" : "bg-ink"}`}></span>
		{/each}
	</div>
{/snippet}

<main class="min-h-screen px-5 pt-28 pb-16 md:pt-14">
	<section class="mx-auto w-full max-w-7xl">
		<header>
			<p class="font-pixel-label arc-glow text-[0.55rem] text-neon-cyan">&gt; Profile</p>
			<h1 class="arc-title tone-pink mt-4 text-2xl leading-tight break-words sm:text-5xl" data-player-name>
				{mounted ? $playerName || "Player 1" : "\u00a0"}
			</h1>
		</header>

		<div class="mt-8 grid gap-5 lg:grid-cols-2">
			<section class="arc-panel tone-cyan flex flex-col justify-center gap-4 p-4 sm:p-5" aria-label="Settings">
				<form
					class="flex items-center justify-between gap-4"
					onsubmit={(e) => {
						e.preventDefault();
						e.currentTarget.querySelector("input")?.blur();
					}}
				>
					<label for="player-name" class="font-pixel-label shrink-0 text-[0.55rem] text-phosphor">Name</label>
					<input
						id="player-name"
						class="arc-input w-full max-w-60 min-w-0 px-3 py-1"
						placeholder="Player 1"
						maxlength={NAME_MAX}
						autocomplete="nickname"
						spellcheck={false}
						bind:value={draft}
						oninput={() => setPlayerName(draft)}
						onblur={() => (draft = $playerName)}
					/>
				</form>
				<div class="flex items-center justify-between gap-4">
					<span id="crt-label" class="font-pixel-label text-[0.55rem] text-phosphor">CRT lines</span>
					<button
						type="button"
						role="switch"
						aria-checked={$crtLines}
						aria-labelledby="crt-label"
						class="arc-well flex h-8 w-16 items-center p-0.5"
						onclick={() => setCrtLines(!$crtLines)}
					>
						<span
							class={`h-full w-7 border-2 border-black transition-transform duration-100 ${$crtLines ? "translate-x-full bg-(--tone)" : "bg-faint"}`}
						></span>
					</button>
				</div>
			</section>

			<section class="arc-panel tone-yellow flex flex-col justify-center gap-4 p-4 sm:p-5" aria-label="Stats">
				<dl class="grid grid-cols-3 gap-3">
					{#each stats as stat (stat.label)}
						<div class="min-w-0">
							<dt class="font-pixel-label truncate text-[0.45rem] text-dim">{stat.label}</dt>
							<dd class="mt-1 truncate text-3xl leading-none text-phosphor tabular-nums">{mounted ? stat.value.toLocaleString() : "…"}</dd>
						</div>
					{/each}
				</dl>
				<div>
					<div class="font-pixel-label mb-2 flex items-baseline justify-between gap-3 text-[0.45rem] text-dim">
						<span>Trophies</span>
						<span class="tabular-nums">{unlocked} / {ACHIEVEMENTS.length}</span>
					</div>
					{@render meter(percent)}
				</div>
			</section>
		</div>

		<h2 class="font-pixel-label mt-12 mb-5 flex items-center gap-4 text-[0.65rem] text-phosphor">
			Trophies
			<span class="h-0.5 flex-1 bg-[repeating-linear-gradient(90deg,var(--color-line)_0_8px,transparent_8px_14px)]"></span>
		</h2>

		<!-- Masonry: panels flow down columns at least 30rem wide, each sitting right under the one above. -->
		<section class="gap-6 lg:columns-[30rem] *:mb-6 *:break-inside-avoid">
			{#each groupedAchievements as group (group.category)}
				{@const meta = categoryMeta[group.category]}
				<section class={`arc-panel p-3 sm:p-4 ${meta.tone}`}>
					<div class="mb-3">
						<div class="flex min-w-0 items-center gap-3">
							<h3 class="arc-title truncate text-[0.75rem] text-(--tone)">{meta.label}</h3>
							<p class="hidden truncate text-lg leading-none text-faint sm:block">{meta.eyebrow}</p>
							<span class="arc-chip ml-auto shrink-0 tabular-nums">{group.done}/{group.total}</span>
						</div>
						<div class="mt-3">{@render meter(group.percent, 24)}</div>
					</div>

					<div class="grid gap-2 sm:grid-cols-2">
						{#each group.items as achievement (achievement.id)}
							<article
								class={`relative border-2 px-2.5 py-2 ${
									achievement.unlocked
										? "border-(--tone) bg-(--tone)/10"
										: "border-line bg-ink/70"
								}`}
							>
								<div class="flex min-h-7 items-center justify-between gap-2">
									<h4 class={`min-w-0 flex-1 text-lg leading-tight break-words ${achievement.unlocked ? "text-phosphor" : "text-faint"}`}>
										{achievement.title}
									</h4>
									<div class="flex shrink-0 items-center gap-1">
										<div
											class={`grid size-6 place-items-center border-2 ${achievement.unlocked ? "border-black bg-(--tone) text-ink" : "border-line bg-ink text-faint"}`}
											title={achievement.unlocked ? "Unlocked" : "Locked"}
										>
											{#if achievement.unlocked}
												<Check size="13" strokeWidth={3} />
											{:else}
												<Lock size="12" strokeWidth={2.5} />
											{/if}
										</div>
										<button
											type="button"
											class="peer grid size-6 place-items-center border-2 border-line bg-ink text-dim hover:border-(--tone) hover:text-(--tone) focus-visible:border-(--tone) focus-visible:text-(--tone)"
											aria-label={`Achievement clue: ${achievement.description}`}
										>
											<CircleQuestionMark size="13" strokeWidth={2.5} />
										</button>
										<div class="arc-panel pointer-events-none absolute top-11 right-1 z-20 w-56 p-3 opacity-0 transition-opacity peer-hover:opacity-100 peer-focus:opacity-100">
											<p class="text-lg leading-snug text-phosphor">{achievement.description}</p>
											<p class="font-pixel-label mt-2 text-[0.45rem] text-(--tone)">{formatUnlockedAt(achievement.unlockedAt)}</p>
										</div>
									</div>
								</div>
							</article>
						{/each}
					</div>
				</section>
			{/each}
		</section>
	</section>
</main>
