/**
 * How far, in cells, the 3D layer reaches past each edge of the 10 × 10 board, so leaning masts and
 * drifting smoke are not clipped. Smoke climbs up and to the right on screen, so those edges get more room.
 * Shared by the board's markup (which sizes the canvas) and the scene (which sets the camera to match).
 */
export const SCENE_MARGIN = { top: 1.1, right: 0.8, bottom: 0.5, left: 0.5 } as const
