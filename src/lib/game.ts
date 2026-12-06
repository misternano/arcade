import { setLastGame } from "./lastGame"

export type GameId = "sudoku" | "tictactoe" | "snake" | "blackjack" | "minesweeper" | "dotsboxes"

export type GameMeta = {
	slug: GameId
	name: string
	path: string
	tagline: string
	/** Accent utility class from app.css (tone-*), used by the retro theme. */
	tone: string
}

export const GAMES: GameMeta[] = [
	{
		slug: "tictactoe",
		name: "Tic-Tac-Toe",
		path: "/tictactoe",
		tagline: "Quick online duels — read the board, steal the win.",
		tone: "tone-pink"
	},
	{
		slug: "sudoku",
		name: "Sudoku",
		path: "/sudoku",
		tagline: "Daily logic, clean interface, full keyboard support.",
		tone: "tone-violet"
	},
	{
		slug: "snake",
		name: "Snake",
		path: "/snake",
		tagline: "Classic arcade survival. Chase the length, dodge yourself.",
		tone: "tone-lime"
	},
	{
		slug: "blackjack",
		name: "Black Jack",
		path: "/blackjack",
		tagline: "Hit, stand, double — chase 21 without busting.",
		tone: "tone-orange"
	},
	{
		slug: "minesweeper",
		name: "Minesweeper",
		path: "/minesweeper",
		tagline: "Clear the grid. Trust the numbers. Don't explode.",
		tone: "tone-cyan"
	},
	{
		slug: "dotsboxes",
		name: "Dots & Boxes",
		path: "/dotsboxes",
		tagline: "Draw lines, close boxes, steal the whole chain.",
		tone: "tone-red"
	}
] as const

export const normalizePathname = (pathname: string): string => {
	if (!pathname) return "/";
	if (pathname === "/") return "/";
	return pathname.replace(/\/+$/, "");
}

export const syncLastGameFromPath = (pathname: string) => {
	const p = normalizePathname(pathname);
	const g = GAMES.find((x) => x.path === p);
	if (!g) return null;
	setLastGame({ slug: g.slug, name: g.name, path: g.path, updatedAt: Date.now() });
	return g;
};
