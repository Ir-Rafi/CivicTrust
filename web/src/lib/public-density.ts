// Public "where problems are" map for the home page. The public must never see exact report
// locations, so issues are counted in a coarse grid (about 450 m) and each cell is drawn at the
// grid cell's centre, never at an issue's own position. Pure, so the privacy rule is tested.

/** Grid size in degrees: 0.004° is about 445 m north–south and 405 m east–west in Dhaka. */
export const DENSITY_CELL_DEG = 0.004;

export type DensityCell = { lat: number; lng: number; count: number; maxSeverity: number };

export function densityCells(issues: { lat: number; lng: number; severity: number; status: string }[]): DensityCell[] {
  const cells = new Map<string, DensityCell>();
  for (const i of issues) {
    if (i.status === "rejected" || !Number.isFinite(i.lat) || !Number.isFinite(i.lng)) continue;
    const row = Math.floor(i.lat / DENSITY_CELL_DEG);
    const col = Math.floor(i.lng / DENSITY_CELL_DEG);
    const key = `${row}:${col}`;
    const cell = cells.get(key) ?? {
      lat: Number(((row + 0.5) * DENSITY_CELL_DEG).toFixed(4)),
      lng: Number(((col + 0.5) * DENSITY_CELL_DEG).toFixed(4)),
      count: 0,
      maxSeverity: 0,
    };
    cell.count += 1;
    cell.maxSeverity = Math.max(cell.maxSeverity, i.severity);
    cells.set(key, cell);
  }
  return [...cells.values()].sort((a, b) => b.count - a.count || b.maxSeverity - a.maxSeverity);
}
