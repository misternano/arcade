<script lang="ts">
	import { page } from "$app/state";
	import { GAMES, normalizePathname } from "#lib/game.ts";
	import { GAME_ICONS } from "#lib/gameIcons.ts";

	interface Props {
		collapsed?: boolean;
		onnavigate?: () => void;
	}

	let { collapsed = false, onnavigate }: Props = $props();

	const pathname = $derived(normalizePathname(page.url.pathname));
</script>

<ul class="flex flex-col gap-1.5">
	{#each GAMES as g (g.slug)}
		{@const Icon = GAME_ICONS[g.slug]}
		{@const active = pathname === g.path}
		<li>
			<a
				href={g.path}
				onclick={() => onnavigate?.()}
				aria-current={active ? "page" : undefined}
				aria-label={collapsed ? g.name : undefined}
				title={collapsed ? g.name : undefined}
				class={`group flex items-center gap-3 border-2 py-1.5 transition-colors duration-100 ${g.tone}
					${collapsed ? "justify-center px-0" : "px-2"}
					${active
						? "border-(--tone) bg-(--tone)/15 text-(--tone)"
						: "border-transparent text-dim hover:border-line hover:bg-panel-2 hover:text-(--tone)"}`}
			>
				<span
					class={`grid size-7 shrink-0 place-items-center border-2 border-current
						${active ? "bg-(--tone) text-ink" : "bg-ink/60"}`}
				>
					<Icon size={14} strokeWidth={2.5} />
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
