import { Anchor, Bomb, BrickWall, ChessKnight, CircleDot, Club, Grid2x2Check, Grip, LayoutGrid, Spade, Swords, Worm } from "@lucide/svelte";
import type { GameId } from "./game.ts";

export const GAME_ICONS: Record<GameId, typeof LayoutGrid> = {
	tictactoe: LayoutGrid,
	sudoku: Grid2x2Check,
	snake: Worm,
	blackjack: Spade,
	minesweeper: Bomb,
	dotsboxes: Grip,
	battleship: Anchor,
	horseracing: ChessKnight,
	bricks: BrickWall,
	fourinarow: CircleDot,
	crazyeights: Club,
	war: Swords
};
