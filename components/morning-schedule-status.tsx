"use client";

import { useEffect, useState } from "react";
import type { MorningScheduleStatus } from "@/lib/server/morning-brief";

const stateText: Record<MorningScheduleStatus["state"], string> = {
  paused: "Automatic briefs are paused.",
  weekend: "Automatic briefs run on weekdays.",
  scheduled: "Today’s brief is waiting for its scheduled time.",
  due: "Today’s brief is due and still waiting to be saved.",
  saved: "Today’s brief is saved.",
  unavailable: "Today’s saved brief could not be read.",
};

const automaticText = {
  running: "Automatic check started at",
  saved: "Automatic check confirmed a saved brief at",
  idle: "Automatic check finished at",
  failed: "Automatic check could not finish at",
};

const dayLabel = (date: string) =>
  new Date(date + "T12:00:00Z").toLocaleDateString(undefined, {
    timeZone: "UTC",
    weekday: "long",
    month: "short",
    day: "numeric",
  });

function clockLabel(time: string) {
  return new Date("2000-01-01T" + time + ":00Z").toLocaleTimeString(undefined, {
    timeZone: "UTC",
    hour: "numeric",
    minute: "2-digit",
  });
}

function localClock(instant: string, timezone: string) {
  return new Date(instant).toLocaleTimeString(undefined, {
    timeZone: timezone,
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function MorningScheduleStatusCard({
  revision,
}: {
  revision: number;
}) {
  const [status, setStatus] = useState<MorningScheduleStatus | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    let pending = false;
    setStatus(null);
    setError(false);
    async function read() {
      if (
        pending ||
        abort.signal.aborted ||
        document.visibilityState !== "visible"
      )
        return;
      pending = true;
      try {
        const result = await fetch("/api/sync/brief/morning/status", {
          signal: abort.signal,
        });
        if (!result.ok) throw Error();
        const data: MorningScheduleStatus = await result.json();
        if (abort.signal.aborted) return;
        setStatus(data);
        setError(false);
      } catch {
        if (abort.signal.aborted) return;
        setStatus(null);
        setError(true);
      } finally {
        pending = false;
      }
    }
    void read();
    const timer = window.setInterval(read, 60_000);
    document.addEventListener("visibilitychange", read);
    return () => {
      abort.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", read);
    };
  }, [revision]);

  return (
    <section className="nexus-card" aria-label="Saved morning brief schedule">
      <h3>Saved morning brief schedule</h3>
      <p role="status">
        {status
          ? stateText[status.state]
          : error
            ? "Schedule status is unavailable."
            : "Checking the saved schedule…"}
      </p>
      {status && (
        <>
          {status.nextDate && (
            <p>
              Next target ·{" "}
              <time dateTime={status.nextDate + "T" + status.targetTime}>
                {status.nextDate === status.date
                  ? "Today"
                  : dayLabel(status.nextDate)}
                {" at "}
                {clockLabel(status.targetTime)}
              </time>
            </p>
          )}
          {status.snapshot && (
            <p>
              Saved today at{" "}
              <time dateTime={status.snapshot.generatedAt}>
                {localClock(status.snapshot.generatedAt, status.timezone)}
              </time>
              {status.snapshot.targetTime && (
                <> · Target {clockLabel(status.snapshot.targetTime)}</>
              )}
              {status.snapshot.late && <> · Generated late</>}
            </p>
          )}
          {status.automaticCheck && (
            <p>
              {automaticText[status.automaticCheck.state]}{" "}
              <time dateTime={status.automaticCheck.at}>
                {new Date(status.automaticCheck.at).toLocaleString(undefined, {
                  timeZone: status.timezone,
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })}
              </time>
            </p>
          )}
          <p>
            Status read at{" "}
            <time dateTime={status.checkedAt}>
              {localClock(status.checkedAt, status.timezone)}
            </time>{" "}
            · {status.timezone}
          </p>
        </>
      )}
    </section>
  );
}
