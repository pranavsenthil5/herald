import { useState } from "react";
import { techById } from "../../shared/tech-catalog.mjs";
import { cn } from "@/lib/utils";

function initials(name: string): string {
  const parts = String(name || "")
    .replace(/\([^)]*\)/g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function monogramHue(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h % 360;
}

export function TechLogo({
  name,
  catalogId,
  size = 28,
  className,
}: {
  name: string;
  catalogId?: string;
  size?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const entry = catalogId ? techById(catalogId) : null;
  const hue = monogramHue(name || "?");
  const radius = Math.max(4, Math.round(size * 0.28));
  const showImg = Boolean(entry?.slug) && !failed;

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden",
        className,
      )}
      style={{ width: size, height: size, borderRadius: radius }}
      aria-hidden="true"
    >
      <span
        className="flex size-full items-center justify-center font-semibold text-white"
        style={{
          background: `linear-gradient(135deg, hsl(${hue} 55% 48%), hsl(${(hue + 28) % 360} 52% 38%))`,
          fontSize: Math.round(size * 0.42),
        }}
      >
        {initials(name)}
      </span>
      {showImg && entry ? (
        <img
          src={`/api/tech-logo?slug=${encodeURIComponent(entry.slug)}`}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className="absolute inset-0 size-full object-contain bg-background transition-opacity"
          style={{
            opacity: loaded ? 1 : 0,
            padding: Math.max(2, Math.round(size * 0.16)),
          }}
        />
      ) : null}
    </span>
  );
}
