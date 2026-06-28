import { useEffect, useState } from "react";
import { useStore } from "./store";

/** Live elapsed milliseconds since analysis started; freezes when finished. */
export function useElapsed(): number {
  const startedAt = useStore((s) => s.startedAt);
  const finishedAt = useStore((s) => s.finishedAt);
  const [, tick] = useState(0);

  useEffect(() => {
    if (startedAt === null || finishedAt !== null) return;
    let raf = 0;
    const loop = () => {
      tick((x) => x + 1);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [startedAt, finishedAt]);

  if (startedAt === null) return 0;
  return (finishedAt ?? performance.now()) - startedAt;
}
