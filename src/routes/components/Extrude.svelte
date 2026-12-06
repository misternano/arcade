<script lang="ts">
	import type { Snippet } from "svelte"

	/**
	 * Gives flat content (a heading, an icon) real depth by stacking copies of it behind itself in 3D, so it
	 * reads as a solid slab when the parent turns it. The parent supplies the perspective and the rotation.
	 */
	interface Props {
		children: Snippet;
		/** How many copies sit behind the face. */
		layers?: number;
		/** Gap between copies, in px. */
		step?: number;
		/** Colour of the sides. */
		shade?: string;
		/** Text shadow for the face, in place of whatever the content's own styles give it. */
		faceShadow?: string;
		class?: string;
		faceClass?: string;
	}

	let { children, layers = 6, step = 1.5, shade = "#000", faceShadow, class: className = "", faceClass = "" }: Props = $props()
</script>

<span class={`relative inline-block [transform-style:preserve-3d] ${className}`}>
	{#each { length: layers }, i (i)}
		<span
			class="pointer-events-none absolute inset-0 select-none"
			style={`transform: translateZ(${-(layers - i) * step}px); color: ${shade}; text-shadow: none; --tone: ${shade}`}
			aria-hidden="true"
		>
			{@render children()}
		</span>
	{/each}
	<span class={`relative block ${faceClass}`} style={faceShadow ? `text-shadow: ${faceShadow}` : undefined}>{@render children()}</span>
</span>
