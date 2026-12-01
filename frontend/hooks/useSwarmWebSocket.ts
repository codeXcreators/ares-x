"use client";

import { useEffect, useState } from "react";
import type { SwarmState } from "@/types/swarm";

export function backendUrl(path: string) {
  const base = process.env.NEXT_PUBLIC_ARES_API?.trim()
    || `${window.location.protocol}//${window.location.hostname}:8000`;
  return new URL(path, base);
}

export async function backendRequest<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(backendUrl(path), {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(typeof error?.detail === "string" ? error.detail : `Backend request failed (${response.status})`);
  }
  return response.json();
}

export function useSwarmWebSocket() {
  const [telemetry, setTelemetry] = useState<{
    frame: SwarmState | null; history: SwarmState[]; status: "connecting" | "live" | "stale";
  }>({ frame: null, history: [], status: "connecting" });

  useEffect(() => {
    let disposed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    let socket: WebSocket | undefined;
    const connect = () => {
      const url = backendUrl("/ws");
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(url);
      socket = ws;
      const armWatchdog = () => {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => ws.close(), 4500);
      };
      ws.onopen = armWatchdog;
      ws.onmessage = event => {
        if (disposed) return;
        try {
          const frame = JSON.parse(event.data) as SwarmState;
          if (typeof frame.timestamp !== "number" || !frame.uavs || !Array.isArray(frame.links) || !frame.metrics) return;
          armWatchdog();
          setTelemetry(previous => {
            const samples = previous.frame?.metrics.session_id === frame.metrics.session_id ? previous.history : [];
            const tail = samples.at(-1);
            return {
              frame,
              status: "live",
              history: tail?.timestamp === frame.timestamp ? [...samples.slice(0, -1), frame]
                : [...samples.slice(-599), frame],
            };
          });
        } catch {
          // Keep the last confirmed frame when a malformed message arrives.
        }
      };
      ws.onerror = () => ws.close();
      ws.onclose = () => {
        clearTimeout(watchdog);
        if (disposed) return;
        setTelemetry(previous => ({ ...previous, status: "stale" }));
        retry = setTimeout(connect, 2000);
      };
    };
    connect();
    return () => {
      disposed = true;
      clearTimeout(retry);
      clearTimeout(watchdog);
      socket?.close();
    };
  }, []);

  return telemetry;
}
