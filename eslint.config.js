import js from "@eslint/js";
import svelte from "eslint-plugin-svelte";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import ts from "typescript-eslint";

export default defineConfig(
	globalIgnores([".svelte-kit/", "build/", "node_modules/", ".wrangler/"]),
	js.configs.recommended,
	ts.configs.recommended,
	svelte.configs.recommended,
	{
		languageOptions: {
			globals: { ...globals.browser, ...globals.node }
		},
		rules: {
			// Best-effort socket/clipboard/storage calls intentionally swallow errors.
			"no-empty": ["error", { allowEmptyCatch: true }],
			"@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }],
			// Grids are rendered by index, so keys add nothing; links need no base-path resolution.
			"svelte/require-each-key": "off",
			"svelte/no-navigation-without-resolve": "off"
		}
	},
	{
		files: ["**/*.ts", "**/*.js"],
		rules: {
			// Tuple destructuring reassigns some targets, so only flag when all could be const.
			"prefer-const": ["error", { destructuring: "all" }]
		}
	},
	{
		files: ["**/*.svelte", "**/*.svelte.ts", "**/*.svelte.js"],
		languageOptions: {
			parserOptions: {
				projectService: true,
				extraFileExtensions: [".svelte"],
				parser: ts.parser
			}
		}
	}
);
