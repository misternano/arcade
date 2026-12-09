<script lang="ts">
	import { page } from "$app/state";
	import { GAMES, GAME_GROUPS, normalizePathname } from "#lib/game.ts";
	import { GAME_ICONS } from "#lib/gameIcons.ts";

	interface Props {
		collapsed?: boolean;
		onnavigate?: () => void;
	}

	let { collapsed = false, onnavigate }: Props = $props();

	const pathname = $derived(normalizePathname(page.url.pathname));
</script>

<div class="flex flex-col gap-3">
	{#each GAME_GROUPS as group (group.id)}
		<section aria-label={group.label}>
			{#if collapsed}
				<div class="mx-auto mb-1.5 h-0.5 w-6 bg-line" aria-hidden="true"></div>
			{:else}
				<p class="font-pixel-label mb-1.5 px-2 text-[0.5rem] text-faint">{group.label}</p>
			{/if}
			<ul class="flex flex-col gap-0.5">
				{#each GAMES.filter((x) => x.group === group.id) as g (g.slug)}
					{@const Icon = GAME_ICONS[g.slug]}
					{@const active = pathname === g.path}
					<li>
						<a
							href={g.path}
							onclick={() => onnavigate?.()}
							aria-current={active ? "page" : undefined}
							aria-label={collapsed ? g.name : undefined}
							title={collapsed ? g.name : undefined}
							class={`group flex items-center gap-2.5 border-2 transition-colors duration-100 ${g.tone}
								${collapsed ? "justify-center px-0 py-0.5 [@media(max-height:880px)]:py-0" : "px-2 py-1 [@media(max-height:880px)]:py-0.5"}
								${active
									? "border-(--tone) bg-(--tone)/15 text-(--tone)"
									: "border-transparent text-dim hover:border-line hover:bg-panel-2 hover:text-(--tone)"}`}
						>
							<span
								class={`grid size-6 shrink-0 place-items-center border-2 border-current [@media(max-height:760px)]:size-5
									${active ? "bg-(--tone) text-ink" : "bg-ink/60"}`}
							>
								<Icon size={13} strokeWidth={2.5} />
							</span>
							{#if !collapsed}
								<span class="font-pixel-label truncate">{g.name}</span>
								<span
									class={`ml-auto font-pixel text-[0.625rem] ${active ? "animate-blink" : "opacity-0 group-hover:opacity-100"}`}
									aria-hidden="true"
								>
									◀
								</span>
							{/if}
						</a>
					</li>
				{/each}
			</ul>
		</section>
	{/each}
</div>
