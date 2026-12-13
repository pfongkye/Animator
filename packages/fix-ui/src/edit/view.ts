// Zoom rules. Zoom is a percent: 100 % shows one image pixel as one screen pixel.

/** Zoom range from the spec: 100 to 3200 %. */
export const ZOOM = { min: 100, max: 3200 } as const;
/** The pixel grid shows at this zoom and above. From the spec: 800 %. */
export const GRID_FROM = 800;

export const clampZoom = (pct: number) => Math.min(ZOOM.max, Math.max(ZOOM.min, Math.round(pct)));
export const showGrid = (zoomPct: number) => zoomPct >= GRID_FROM;
