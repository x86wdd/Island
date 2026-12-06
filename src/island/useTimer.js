import { useEffect, useRef, useState } from "react";
import { useTicker } from "../hooks";

// Minuteur simple + Pomodoro (concentration / petite pause / grande pause)
export function useTimer(settings, onEvent) {
  const mins = (k, d) => Math.max(1, Number(settings[k]) || d) * 60000;
  const durations = {
    focus: mins("pomoFocus", 25),
    short: mins("pomoShort", 5),
    long: mins("pomoLong", 15),
  };
  const cycles = Math.max(1, Number(settings.pomoCycles) || 4);

  const [t, setT] = useState({
    kind: "timer", // timer | pomo
    phase: "focus",
    cycle: 1,
    duration: 5 * 60000,
    remaining: 5 * 60000,
    endAt: null,
  });
  const cb = useRef(onEvent);
  cb.current = onEvent;

  const running = t.endAt != null;
  useTicker(250, running);
  const left = running ? Math.max(0, t.endAt - Date.now()) : t.remaining;

  // Fin d'une période
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      if (Date.now() < t.endAt) return;
      if (t.kind === "timer") {
        setT((x) => ({ ...x, endAt: null, remaining: x.duration }));
        cb.current({ kind: "timer" });
        return;
      }
      // Pomodoro : on passe à la période suivante
      let phase, cycle = t.cycle;
      if (t.phase === "focus") {
        phase = t.cycle % cycles === 0 ? "long" : "short";
      } else {
        phase = "focus";
        cycle = t.phase === "long" ? 1 : t.cycle + 1;
      }
      const d = durations[phase];
      const auto = settings.pomoAuto !== false;
      setT((x) => ({ ...x, phase, cycle, duration: d, remaining: d, endAt: auto ? Date.now() + d : null }));
      cb.current({ kind: "pomo", phase, minutes: Math.round(d / 60000), endedPhase: t.phase });
    }, 250);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, t.endAt, t.kind, t.phase, t.cycle, cycles, settings.pomoAuto]);

  // Si on change les durées dans les réglages pendant que rien ne tourne
  useEffect(() => {
    if (t.kind !== "pomo" || running) return;
    const d = durations[t.phase];
    setT((x) => ({ ...x, duration: d, remaining: d }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.pomoFocus, settings.pomoShort, settings.pomoLong]);

  return {
    ...t,
    running,
    left,
    focusing: t.kind === "pomo" && t.phase === "focus" && running,
    cycles,
    setKind(kind) {
      const d = kind === "pomo" ? durations.focus : 5 * 60000;
      setT({ kind, phase: "focus", cycle: 1, duration: d, remaining: d, endAt: null });
    },
    startPause() {
      setT((x) =>
        x.endAt != null
          ? { ...x, endAt: null, remaining: Math.max(0, x.endAt - Date.now()) }
          : { ...x, endAt: Date.now() + (x.remaining > 0 ? x.remaining : x.duration) },
      );
    },
    set(ms) {
      setT((x) => ({ ...x, kind: "timer", duration: ms, remaining: ms, endAt: null }));
    },
    add(ms) {
      setT((x) => {
        if (x.endAt != null) return { ...x, endAt: Math.max(Date.now() + 1000, x.endAt + ms) };
        const v = Math.max(60000, x.remaining + ms);
        return { ...x, duration: v, remaining: v };
      });
    },
    reset() {
      setT((x) =>
        x.kind === "pomo"
          ? { ...x, phase: "focus", cycle: 1, duration: durations.focus, remaining: durations.focus, endAt: null }
          : { ...x, endAt: null, remaining: x.duration },
      );
    },
    skip() {
      setT((x) => ({ ...x, endAt: Date.now() })); // déclenche le passage à la période suivante
    },
  };
}

export const PHASES = {
  focus: { label: "Concentration", color: "#ff6b5a" },
  short: { label: "Petite pause", color: "#30d158" },
  long: { label: "Grande pause", color: "#64d2ff" },
};
