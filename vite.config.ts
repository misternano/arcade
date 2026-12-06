import adapter from "@sveltejs/adapter-cloudflare";
import { sveltekit } from "@sveltejs/kit/vite";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
	server: {
		open: true
	},
	plugins: [
		tailwindcss(),
		sveltekit({
			// adapter-auto no longer detects Cloudflare Pages, so the Cloudflare adapter is set explicitly.
			// Pinned to 8.x: 9.x dropped Pages support (Workers only).
			adapter: adapter(),
			preprocess: vitePreprocess()
		})
	]
});
