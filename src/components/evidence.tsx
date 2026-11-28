import type { ViolationType } from "@/db/schema";
import { formatPlate } from "@/lib/plates";
import { VIOLATION_RULES } from "@/lib/violations/catalog";
import { cn } from "@/lib/utils";
import { VIOLATION_COLORS } from "./status";

interface EvidenceProps {
  imageUrl: string | null;
  type: ViolationType;
  plateNumber: string;
  cameraCode: string;
  detectedAt: Date;
  confidence: number;
  className?: string;
}

/**
 * Shows the evidence frame captured by the edge detector. Seeded demo records
 * have no photo, so we render a schematic CCTV frame with the same overlay the
 * detector draws (bounding box, plate read, timestamp).
 */
export function Evidence({ imageUrl, type, plateNumber, cameraCode, detectedAt, confidence, className }: EvidenceProps) {
  const stamp = detectedAt.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour12: false }).replace(",", "");
  const color = VIOLATION_COLORS[type];

  return (
    <figure className={cn("relative overflow-hidden rounded-lg bg-slate-900", className)}>
      {imageUrl ? (
        // Evidence comes from arbitrary storage hosts; a plain img avoids optimizer allow-listing.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageUrl} alt={`Evidence: ${VIOLATION_RULES[type].label}, vehicle ${plateNumber}`} className="aspect-video w-full object-cover" />
      ) : (
        <SchematicFrame type={type} plateNumber={plateNumber} color={color} />
      )}
      <figcaption className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/70 to-transparent px-3 py-2 font-mono text-[11px] text-white/90">
        <span className="flex items-center gap-1.5">
          <span className="size-1.5 animate-pulse rounded-full bg-red-500" aria-hidden /> {cameraCode}
        </span>
        <span>{stamp} IST</span>
      </figcaption>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/75 to-transparent px-3 py-2 text-[11px] text-white">
        <span className="rounded px-1.5 py-0.5 font-semibold" style={{ backgroundColor: color }}>
          {VIOLATION_RULES[type].label}
        </span>
        <span className="font-mono">conf {(confidence * 100).toFixed(0)}%</span>
      </div>
      {!imageUrl && (
        <span className="absolute top-9 right-3 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/70 backdrop-blur">
          schematic · no photo attached
        </span>
      )}
    </figure>
  );
}

function SchematicFrame({ type, plateNumber, color }: { type: ViolationType; plateNumber: string; color: string }) {
  const twoWheeler = type === "NO_HELMET" || type === "TRIPLE_RIDING";
  return (
    <svg viewBox="0 0 640 360" className="aspect-video w-full" role="img" aria-label={`Schematic evidence frame for ${plateNumber}`}>
      <defs>
        <linearGradient id="road" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1e293b" />
          <stop offset="1" stopColor="#0f172a" />
        </linearGradient>
      </defs>
      <rect width="640" height="360" fill="url(#road)" />
      {/* Road in perspective */}
      <polygon points="250,40 390,40 620,360 20,360" fill="#334155" />
      <polygon points="316,40 324,40 334,360 306,360" fill="none" />
      {[0, 1, 2, 3, 4].map((i) => (
        <rect key={i} x={318 - i * 1.5} y={60 + i * 62} width={4 + i * 3} height={24 + i * 8} fill="#e2e8f0" opacity={0.7} />
      ))}
      <line x1="250" y1="40" x2="20" y2="360" stroke="#f8fafc" strokeWidth="3" opacity="0.5" />
      <line x1="390" y1="40" x2="620" y2="360" stroke="#f8fafc" strokeWidth="3" opacity="0.5" />
      {type === "RED_LIGHT" && (
        <g>
          <rect x="60" y="210" width="520" height="8" fill="#f8fafc" opacity="0.85" />
          <rect x="560" y="40" width="34" height="90" rx="6" fill="#020617" />
          <circle cx="577" cy="62" r="10" fill="#ef4444" />
          <circle cx="577" cy="86" r="10" fill="#3f3f46" />
          <circle cx="577" cy="110" r="10" fill="#3f3f46" />
        </g>
      )}
      {/* Vehicle silhouette */}
      {twoWheeler ? (
        <g transform="translate(270 150)">
          <ellipse cx="50" cy="150" rx="18" ry="30" fill="#0f172a" />
          <rect x="35" y="60" width="30" height="90" rx="12" fill="#475569" />
          <circle cx="50" cy="40" r="20" fill="#94a3b8" />
          {type === "TRIPLE_RIDING" && (
            <>
              <circle cx="22" cy="58" r="16" fill="#94a3b8" />
              <circle cx="78" cy="58" r="16" fill="#94a3b8" />
            </>
          )}
        </g>
      ) : (
        <g transform="translate(220 140)">
          <rect x="0" y="40" width="200" height="140" rx="22" fill="#475569" />
          <rect x="22" y="0" width="156" height="80" rx="18" fill="#64748b" />
          <rect x="34" y="12" width="132" height="54" rx="10" fill="#0f172a" opacity="0.75" />
          <circle cx="30" cy="120" r="12" fill="#fde68a" opacity="0.85" />
          <circle cx="170" cy="120" r="12" fill="#fde68a" opacity="0.85" />
        </g>
      )}
      {/* Detection box + plate read, as drawn by the edge detector */}
      <rect
        x={twoWheeler ? 250 : 205}
        y={twoWheeler ? 130 : 125}
        width={twoWheeler ? 140 : 230}
        height={twoWheeler ? 205 : 210}
        fill="none"
        stroke={color}
        strokeWidth="3"
      />
      <rect x={twoWheeler ? 250 : 205} y={twoWheeler ? 106 : 101} width="180" height="24" fill={color} />
      <text x={(twoWheeler ? 250 : 205) + 8} y={(twoWheeler ? 106 : 101) + 17} fill="white" fontSize="13" fontFamily="monospace" fontWeight="700">
        {formatPlate(plateNumber)}
      </text>
    </svg>
  );
}
