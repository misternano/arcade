<script lang="ts">
	import { House } from "@lucide/svelte";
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

{#snippet item(href: string, name: string, tone: string, Icon: typeof House)}
	{@const active = pathname === href}
	{#if collapsed}
		<a
			{href}
			onclick={() => onnavigate?.()}
			aria-current={active ? "page" : undefined}
			aria-label={name}
			data-tip={name}
			class={`arc-tile ${tone}`}
		>
			<Icon size={19} strokeWidth={2.25} />
		</a>
	{:else}
		<a
			{href}
			onclick={() => onnavigate?.()}
			aria-current={active ? "page" : undefined}
			class={`group flex h-8 items-center gap-2.5 border-2 px-2 transition-colors duration-100 md:h-[clamp(1.5rem,calc((100dvh-20rem)/(var(--menu-items)-3)),2.25rem)] ${tone}
				${active
					? "border-(--tone) bg-(--tone)/15 text-(--tone)"
					: "border-transparent text-dim hover:border-line hover:bg-panel-2 hover:text-(--tone)"}`}
		>
			<span
				class={`grid size-6 shrink-0 place-items-center border-2 border-current md:[@media(max-height:760px)]:size-5
					${active ? "bg-(--tone) text-ink" : "bg-ink/60"}`}
			>
				<Icon size={13} strokeWidth={2.5} />
			</span>
			<span class="font-pixel-label truncate">{name}</span>
			<span
				class={`ml-auto font-pixel text-[0.625rem] ${active ? "animate-blink" : "opacity-0 group-hover:opacity-100"}`}
				aria-hidden="true"
			>
				◀&#xFE0E;
			</span>
		</a>
	{/if}
{/snippet}

<div class={`flex flex-col ${collapsed ? "gap-2" : "gap-3"}`}>
	{@render item("/", "Home", "tone-yellow", House)}

	{#each GAME_GROUPS as group (group.id)}
		<section aria-label={group.label}>
			{#if collapsed}
				<div class="mx-auto mb-2 h-0.5 w-6 bg-line" aria-hidden="true"></div>
			{:else}
				<p class="font-pixel-label mb-1.5 px-2 text-[0.5rem] text-faint">{group.label}</p>
			{/if}
			<ul class={`flex flex-col ${collapsed ? "" : "gap-0.5"}`}>
				{#each GAMES.filter((x) => x.group === group.id) as g (g.slug)}
					<li>{@render item(g.path, g.name, g.tone, GAME_ICONS[g.slug])}</li>
				{/each}
			</ul>
		</section>
	{/each}
</div>
