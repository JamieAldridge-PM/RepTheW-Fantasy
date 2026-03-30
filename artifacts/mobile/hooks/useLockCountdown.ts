import { useEffect, useRef, useState } from "react";

export interface LockCountdown {
  isLocked: boolean;
  label: string;
  lockAt: Date | null;
}

function computeCountdown(lockAt: Date | null): LockCountdown {
  if (!lockAt) return { isLocked: false, label: "", lockAt: null };

  const now = new Date();
  const diff = lockAt.getTime() - now.getTime();

  if (diff <= 0) {
    return { isLocked: true, label: "Picks locked", lockAt };
  }

  const totalSeconds = Math.floor(diff / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  let label: string;
  if (hours > 0) {
    label = `Locks in ${hours}h ${String(minutes).padStart(2, "0")}m`;
  } else if (minutes > 0) {
    label = `Locks in ${minutes}m ${String(seconds).padStart(2, "0")}s`;
  } else {
    label = `Locks in ${seconds}s`;
  }

  return { isLocked: false, label, lockAt };
}

export function useLockCountdown(allTipOffTimes: string[]): LockCountdown {
  const lockAt = allTipOffTimes.length > 0
    ? new Date(Math.min(...allTipOffTimes.map((t) => new Date(t).getTime())))
    : null;

  const [state, setState] = useState<LockCountdown>(() => computeCountdown(lockAt));
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!lockAt) {
      setState({ isLocked: false, label: "", lockAt: null });
      return;
    }

    setState(computeCountdown(lockAt));

    intervalRef.current = setInterval(() => {
      const next = computeCountdown(lockAt);
      setState(next);
      if (next.isLocked && intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    }, 1000);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [lockAt?.getTime()]);

  return state;
}
