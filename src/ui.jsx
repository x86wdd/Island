import { useLayoutEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Music2, Sun, Moon, Cloud, CloudSun, CloudMoon, CloudFog, CloudDrizzle, CloudRain, CloudSnow, CloudLightning,
} from "lucide-react";

// Ondes sonores : animation simple, ou vrai niveau sonore quand "live"
export function Bars({ playing, live, color, height = 14 }) {
  return (
    <div className={`bars ${playing ? "on" : ""} ${playing && live ? "live" : ""}`} style={{ "--accent": color, height }}>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} style={{ "--i": `var(--v${i}, 0)`, animationDelay: `${[-0.2, -0.55, -0.35, -0.8][i]}s` }} />
      ))}
    </div>
  );
}

export function Art({ src, size, radius, trackKey, dir = 0 }) {
  return (
    <div className="art" style={{ width: size, height: size, borderRadius: radius }}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.div
          key={trackKey || "none"}
          className="art-inner"
          initial={{ opacity: 0, x: dir * 18, scale: 0.9 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, x: -dir * 18, scale: 0.9 }}
          transition={{ duration: 0.28 }}
        >
          {src ? <img src={src} alt="" draggable={false} /> : <Music2 size={size * 0.45} />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

// Texte qui défile quand il est trop long
export function Marquee({ text, className }) {
  const box = useRef(null);
  const inner = useRef(null);
  const [overflow, setOverflow] = useState(0);
  useLayoutEffect(() => {
    if (!box.current || !inner.current) return;
    const diff = inner.current.scrollWidth - box.current.clientWidth;
    setOverflow(diff > 4 ? diff : 0);
  }, [text]);
  return (
    <div ref={box} className={`marquee ${className || ""}`}>
      <span
        ref={inner}
        className={overflow ? "scrolling" : ""}
        style={overflow ? { "--shift": `-${overflow + 16}px`, "--dur": `${4 + overflow / 25}s` } : undefined}
      >
        {text}
      </span>
    </div>
  );
}

export function IconBtn({ onClick, disabled, big, small, active, children, label }) {
  return (
    <button
      className={`icon-btn ${big ? "big" : ""} ${small ? "small" : ""} ${active ? "active" : ""}`}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.();
      }}
    >
      {children}
    </button>
  );
}

export function WeatherIcon({ icon, size = 18 }) {
  const map = {
    sun: Sun, moon: Moon, cloud: Cloud, "sun-cloud": CloudSun, "moon-cloud": CloudMoon,
    fog: CloudFog, drizzle: CloudDrizzle, rain: CloudRain, snow: CloudSnow, storm: CloudLightning,
  };
  const C = map[icon] || Cloud;
  return <C size={size} />;
}
