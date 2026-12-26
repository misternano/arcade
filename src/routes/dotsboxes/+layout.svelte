<script lang="ts">
	import "../../app.css";
	interface Props {
		children?: import('svelte').Snippet;
	}

	let { children }: Props = $props();
</script>

<svelte:head>
	<title>Nanos Arcade | Dots &amp; Boxes</title>
	<link rel="icon" href="https://nanos.club/flash.png" />
	<meta property="og:type" content="website" />
	<meta property="og:locale" content="en_US" />
	<meta property="og:site_name" content="arcade.nanos.club" />
	<meta property="og:title" content="ARCADE | Dots &amp; Boxes" />
	<meta property="og:description" content="Made with <3 in SvelteKit." />
</svelte:head>

{@render children?.()}
