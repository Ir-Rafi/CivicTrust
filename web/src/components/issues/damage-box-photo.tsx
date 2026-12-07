import { shouldShowRoadDamageBoxes, type RoadDamageBox, type YoloxMode } from "@/lib/road-damage-rules";

const CLASS_STYLE: Record<RoadDamageBox["class_name"], { stroke: string; fill: string; label: string }> = {
  pothole: { stroke: "#d93025", fill: "rgba(217, 48, 37, 0.14)", label: "pothole" },
  road_crack: { stroke: "#e37400", fill: "rgba(227, 116, 0, 0.14)", label: "road crack" },
};

/**
 * Renders an issue photo with YOLOX road-damage bounding boxes ONLY when YOLOX is in `active` mode.
 * Strictly renders a plain photo without boxes while in `shadow` or `off` mode.
 */
export function DamageBoxPhoto({
  src,
  boxes,
  mode,
  maxHeight = 240,
}: {
  src: string;
  boxes?: RoadDamageBox[] | null;
  mode?: YoloxMode | null;
  maxHeight?: number;
}) {
  const show = shouldShowRoadDamageBoxes(mode, boxes);
  if (!show || !boxes) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- signed URL from private storage
      <img src={src} alt="" className="photo" style={{ maxHeight }} />
    );
  }

  return (
    <div style={{ position: "relative", display: "inline-block", width: "100%", maxHeight, overflow: "hidden", borderRadius: "var(--radius-md, 12px)" }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- signed URL from private storage */}
      <img src={src} alt="" className="photo" style={{ maxHeight, width: "100%", display: "block", objectFit: "cover" }} />
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-label="YOLOX road-damage detections"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
      >
        {boxes.map((b, idx) => {
          const [x1, y1, x2, y2] = b.bbox;
          const style = CLASS_STYLE[b.class_name];
          return (
            <rect
              key={`${b.class_name}-${idx}`}
              x={x1 * 100}
              y={y1 * 100}
              width={Math.max(0.5, (x2 - x1) * 100)}
              height={Math.max(0.5, (y2 - y1) * 100)}
              fill={style.fill}
              stroke={style.stroke}
              strokeWidth={0.7}
              vectorEffect="non-scaling-stroke"
            />
          );
        })}
      </svg>
      <div style={{ position: "absolute", left: 8, bottom: 8, display: "flex", flexWrap: "wrap", gap: 6, pointerEvents: "none" }}>
        {boxes.slice(0, 4).map((b, idx) => (
          <span
            key={`lbl-${idx}`}
            style={{
              background: CLASS_STYLE[b.class_name].stroke,
              color: "#fff",
              fontSize: "0.8125rem",
              fontWeight: 600,
              padding: "2px 6px",
              borderRadius: 6,
            }}
          >
            {CLASS_STYLE[b.class_name].label} {Math.round(b.confidence * 100)}%
          </span>
        ))}
      </div>
    </div>
  );
}
