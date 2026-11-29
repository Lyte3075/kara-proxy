import { useEffect, useRef, useState } from "react";

type Props = { enabled: boolean; mascot: string; action: string };
type Position = { x: number; y: number };

const ACTIONS = new Set(["idle", "loading", "happy", "surprised", "thinking", "sleepy", "excited", "sad", "peeking"]);
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

export default function ProxyPal({ enabled, mascot, action }: Props) {
  const [position, setPosition] = useState<Position>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("kara.proxyPals.position") || "null");
      if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) return saved;
    } catch {}
    return { x: Math.max(12, window.innerWidth - 190), y: Math.max(12, window.innerHeight - 250) };
  });
  const [useFallback, setUseFallback] = useState(false);
  const drag = useRef<{ x: number; y: number; startX: number; startY: number } | null>(null);
  const currentAction = action === "error" ? "surprised" : ACTIONS.has(action) ? action : "idle";

  useEffect(() => {
    const resize = () => setPosition((p: Position) => ({ x: clamp(p.x, 0, Math.max(0, window.innerWidth - 70)), y: clamp(p.y, 0, Math.max(0, window.innerHeight - 90)) }));
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  useEffect(() => {
    try { localStorage.setItem("kara.proxyPals.position", JSON.stringify(position)); } catch {}
  }, [position]);

  useEffect(() => setUseFallback(false), [mascot, currentAction]);

  if (!enabled) return null;

  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button")) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: position.x, y: position.y, startX: event.clientX, startY: event.clientY };
  };
  const moveDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    setPosition({
      x: clamp(drag.current.x + event.clientX - drag.current.startX, 0, Math.max(0, window.innerWidth - 70)),
      y: clamp(drag.current.y + event.clientY - drag.current.startY, 0, Math.max(0, window.innerHeight - 90)),
    });
  };
  const stopDrag = () => { drag.current = null; };

  const base = "/mascots/" + mascot + "/" + mascot + "-" + currentAction;
  return (
    <div
      className="kara-proxy-pal"
      style={{ left: position.x, top: position.y }}
      onPointerDown={startDrag}
      onPointerMove={moveDrag}
      onPointerUp={stopDrag}
      onPointerCancel={stopDrag}
      aria-label={mascot + " Proxy Pal"}
    >
      <img
        src={base + (useFallback ? ".svg" : ".png")}
        onError={() => { if (!useFallback) setUseFallback(true); }}
        draggable={false}
        alt={mascot + " " + currentAction}
      />
      <span className="kara-proxy-pal-grip" aria-hidden="true">⠿</span>
    </div>
  );
}
