import { useCallback, useEffect, useRef, useState } from "react";

// File d'alertes : une à la fois. Le survol met l'alerte en pause.
// Les alertes "volume" se remplacent au lieu de s'empiler.
export function useAlerts(paused) {
  const [queue, setQueue] = useState([]);
  const timer = useRef(null);
  const current = queue[0] || null;

  const push = useCallback((alert, ms = 2500) => {
    const item = { ...alert, ms, uid: `${Date.now()}-${Math.random()}` };
    setQueue((q) => {
      if (q[0] && q[0].kind === item.kind && item.replace) return [item, ...q.slice(1)];
      const rest = item.replace ? q.filter((x) => x.kind !== item.kind) : q;
      return [...rest, item].slice(0, 8);
    });
  }, []);

  const dismiss = useCallback(() => setQueue((q) => q.slice(1)), []);

  useEffect(() => {
    clearTimeout(timer.current);
    if (!current || paused) return;
    timer.current = setTimeout(dismiss, paused === false && current.resumed ? 2000 : current.ms);
    return () => clearTimeout(timer.current);
  }, [current?.uid, paused, dismiss]);

  return { current, push, dismiss };
}
