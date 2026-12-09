import { Anchor, ChessKing, Contrast, Disc3, Bomb, BrickWall, ChessKnight, CircleDot, Club, Grid2x2Check, Grip, LayoutGrid, Spade, Worm } from "@lucide/svelte";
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
	reversi: Contrast,
	checkers: Disc3,
	chess: ChessKing
};
