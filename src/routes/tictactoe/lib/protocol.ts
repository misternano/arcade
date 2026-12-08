import { gameSocketUrl } from "#lib/arcadeSocket.ts";
import { Move } from "./util";

/**
 * Wire protocol for the ncc-api arcade worker's `tictactoe` rooms (URL built by `gameSocketUrl`).
 *
 * Empty cells arrive as `null`; they are mapped to `Move.Empty` so the shared board logic can use them.
 */

export const ROOM_CODE_LENGTH = 6;
export const MAX_PLAYERS = 2;

export type Mark = Move.X | Move.O;

export type Player = { id?: string; mark: "X" | "O"; name: string };

export type JoinedEvent = { type: "joined"; room: string; mark: Mark; id?: string; name?: string };

export type StateEvent = {
	type: "state";
	board: Move[][];
	turn: Mark;
	/** Server-authoritative result: a mark, "draw", or null while playing. */
	winner: Mark | "draw" | null;
	/** The mark that gave the round up, if one did. */
	forfeit: Mark | null;
	players: Player[];
};

export type CursorEvent = { type: "cursor"; id: string; name: string; mark: "X" | "O"; x: number; y: number; ts: number };
export type CursorLeaveEvent = { type: "cursor_leave"; id: string; ts: number };
export type ErrorEvent = { type: "error"; message: string };

export type ServerEvent = JoinedEvent | StateEvent | CursorEvent | CursorLeaveEvent | ErrorEvent;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const asMark = (v: unknown): Mark | null => (v === Move.X ? Move.X : v === Move.O ? Move.O : null);
const asString = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 ? v : undefined);

export const normalizeRoomCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, ROOM_CODE_LENGTH);

export const roomUrl = (code: string) => gameSocketUrl("tictactoe", code);

const BOARD_SIZE = 3;

export const emptyBoard = (): Move[][] =>
	Array.from({ length: BOARD_SIZE }, () => Array.from({ length: BOARD_SIZE }, () => Move.Empty));

/** Converts the server board (null / "" for empty) into the client's `Move` grid; null if malformed. */
export const normalizeBoard = (raw: unknown): Move[][] | null => {
	if (!Array.isArray(raw) || raw.length !== BOARD_SIZE) return null;
	const out: Move[][] = [];
	for (const row of raw) {
		if (!Array.isArray(row) || row.length !== BOARD_SIZE) return null;
		const next: Move[] = [];
		for (const cell of row) {
			if (cell === null) next.push(Move.Empty);
			else {
				const m = asMark(cell);
				if (!m) return null;
				next.push(m);
			}
		}
		out.push(next);
	}
	return out;
};

const normalizePlayers = (raw: unknown): Player[] => {
	if (!Array.isArray(raw)) return [];
	const out: Player[] = [];
	for (const p of raw) {
		if (!isRecord(p)) continue;
		const mark = asMark(p.mark);
		if (!mark) continue;
		out.push({ id: asString(p.id), mark, name: asString(p.name) ?? `Player ${mark}` });
	}
	return out;
};

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Parses one raw WebSocket frame into a typed event, or null if it is unusable. */
export const parseServerMessage = (data: unknown, now = Date.now()): ServerEvent | null => {
	let msg: unknown;
	try {
		msg = JSON.parse(String(data));
	} catch {
		return null;
	}
	if (!isRecord(msg)) return null;

	switch (msg.type) {
		case "joined": {
			const room = asString(msg.room);
			const mark = asMark(msg.mark);
			if (!room || !mark) return null;
			return { type: "joined", room, mark, id: asString(msg.id), name: asString(msg.name) };
		}
		case "state": {
			const board = normalizeBoard(msg.board);
			const turn = asMark(msg.turn);
			if (!board || !turn) return null;
			const winner = msg.winner === "draw" ? "draw" : asMark(msg.winner);
			return { type: "state", board, turn, winner, forfeit: asMark(msg.forfeit), players: normalizePlayers(msg.players) };
		}
		case "cursor": {
			const id = asString(msg.id);
			const mark = asMark(msg.mark);
			const x = Number(msg.x);
			const y = Number(msg.y);
			if (!id || !mark || !Number.isFinite(x) || !Number.isFinite(y)) return null;
			if (x < 0 || x > 1 || y < 0 || y > 1) return null;
			// The worker does not timestamp cursor frames; stamp on receipt so staleness checks work.
			return { type: "cursor", id, mark, name: asString(msg.name) ?? `Player ${mark}`, x: clamp01(x), y: clamp01(y), ts: now };
		}
		case "cursor_leave": {
			const id = asString(msg.id);
			if (!id) return null;
			return { type: "cursor_leave", id, ts: now };
		}
		case "error":
			return { type: "error", message: asString(msg.message) ?? "Error" };
		default:
			return null;
	}
};
