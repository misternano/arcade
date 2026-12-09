import { setLastGame } from "./lastGame"

export type GameId = "sudoku" | "tictactoe" | "snake" | "blackjack" | "minesweeper" | "dotsboxes" | "battleship" | "horseracing" | "bricks" | "fourinarow" | "crazyeights" | "reversi" | "checkers" | "chess"

export type GameGroup = "solo" | "casino" | "multiplayer"

/** Sidebar sections, in display order. */
export const GAME_GROUPS: ReadonlyArray<{ id: GameGroup; label: string }> = [
	{ id: "solo", label: "Solo" },
	{ id: "casino", label: "Casino" },
	{ id: "multiplayer", label: "Multiplayer" }
]

export type GameMeta = {
	slug: GameId
	name: string
	path: string
	tagline: string
	/** Accent utility class from app.css (tone-*), used by the retro theme. */
	tone: string
	group: GameGroup
}

export const GAMES: GameMeta[] = [
	{
		slug: "tictactoe",
		name: "Tic-Tac-Toe",
		path: "/tictactoe",
		tagline: "Quick online duels — read the board, steal the win.",
		tone: "tone-pink",
		group: "multiplayer"
	},
	{
		slug: "sudoku",
		name: "Sudoku",
		path: "/sudoku",
		tagline: "Daily logic, clean interface, full keyboard support.",
		tone: "tone-violet",
		group: "solo"
	},
	{
		slug: "snake",
		name: "Snake",
		path: "/snake",
		tagline: "Classic arcade survival. Chase the length, dodge yourself.",
		tone: "tone-lime",
		group: "solo"
	},
	{
		slug: "bricks",
		name: "Brick Breaker",
		path: "/bricks",
		tagline: "Smash the neon wall. Catch power-ups, keep the ball alive.",
		tone: "tone-pink",
		group: "solo"
	},
	{
		slug: "blackjack",
		name: "Black Jack",
		path: "/blackjack",
		tagline: "Hit, stand, double — chase 21 without busting.",
		tone: "tone-orange",
		group: "casino"
	},
	{
		slug: "horseracing",
		name: "Horse Racing",
		path: "/horseracing",
		tagline: "Read the form, back a horse, watch it run under the lights.",
		tone: "tone-yellow",
		group: "casino"
	},
	{
		slug: "minesweeper",
		name: "Minesweeper",
		path: "/minesweeper",
		tagline: "Clear the grid. Trust the numbers. Don't explode.",
		tone: "tone-cyan",
		group: "solo"
	},
	{
		slug: "dotsboxes",
		name: "Dots & Boxes",
		path: "/dotsboxes",
		tagline: "Draw lines, close boxes, steal the whole chain.",
		tone: "tone-red",
		group: "multiplayer"
	},
	{
		slug: "battleship",
		name: "Battleship",
		path: "/battleship",
		tagline: "Hide your fleet, call your shots, sink theirs first.",
		tone: "tone-blue",
		group: "multiplayer"
	},
	{
		slug: "fourinarow",
		name: "Four in a Row",
		path: "/fourinarow",
		tagline: "Drop discs, stack them up, line up four before they do.",
		tone: "tone-yellow",
		group: "multiplayer"
	},
	{
		slug: "crazyeights",
		name: "Crazy Eights",
		path: "/crazyeights",
		tagline: "Match the suit or the rank. Eights are wild. Empty your hand first.",
		tone: "tone-lime",
		group: "multiplayer"
	},
	{
		slug: "reversi",
		name: "Reversi",
		path: "/reversi",
		tagline: "Trap their discs between yours and flip the board your way.",
		tone: "tone-cyan",
		group: "multiplayer"
	},
	{
		slug: "checkers",
		name: "Checkers",
		path: "/checkers",
		tagline: "Jump their pieces, chain your captures, get crowned.",
		tone: "tone-pink",
		group: "multiplayer"
	},
	{
		slug: "chess",
		name: "Chess",
		path: "/chess",
		tagline: "The full game: castle, promote, and checkmate their king.",
		tone: "tone-violet",
		group: "multiplayer"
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
