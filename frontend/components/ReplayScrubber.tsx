"use client";

import React, { useState, useEffect, useRef } from "react";
import { Play, Pause, History, X, Film } from "lucide-react";
import { SwarmState } from "@/types/swarm";

interface ReplayScrubberProps {
  currentTime: number;
  duration?: number;
  isPaused: boolean;
  onTogglePause: () => void;
  onSeek?: (time: number) => void;
  replayFrame: SwarmState | null;
  onFrame: (frame: SwarmState | null) => void;
}

interface RunMeta {
  session_id: string;
  frames: number;
  first_ts: number;
  last_ts: number;
  size_kb: number;
}

const API_BASE = typeof window !== "undefined" ? `http://${window.location.hostname}:8000` : "http://localhost:8000";

export default function ReplayScrubber({
  currentTime,
  duration = 600,
  isPaused,
  onTogglePause,
  replayFrame,
  onFrame,
}: ReplayScrubberProps) {
  const incidents = [
    { time: 180, label: "UAV 03 Failure", color: "bg-red-500" },
    { time: 240, label: "RF Packet Loss", color: "bg-amber-500" },
    { time: 300, label: "SOS Flash Alert", color: "bg-purple-500" },
  ];

  const [runs, setRuns] = useState<RunMeta[]>([]);
  const [showRuns, setShowRuns] = useState(false);
  const [loading, setLoading] = useState(false);
  const [frames, setFrames] = useState<SwarmState[]>([]);
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const idxRef = useRef(0);

  useEffect(() => {
    idxRef.current = idx;
  }, [idx]);

  const inReplay = replayFrame !== null;

  useEffect(() => {
    if (!showRuns && runs.length === 0) {
      fetch(`${API_BASE}/api/runs`)
        .then((r) => r.json())
        .then((d) => setRuns(d.runs ?? []))
        .catch(() => setRuns([]));
    }
  }, [showRuns, runs.length]);

  useEffect(() => {
    if (playing && frames.length > 0) {
      timerRef.current = setInterval(() => {
        const next = idxRef.current + 1;
        if (next >= frames.length) {
          setPlaying(false);
        } else {
          setIdx(next);
          idxRef.current = next;
          onFrame(frames[next]);
        }
      }, 400);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [playing, frames, onFrame]);

  const loadRun = async (sessionId: string) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/runs/${sessionId}?stride=20&max_frames=600`);
      const data = await res.json();
      if (data.frames && data.frames.length > 0) {
        setFrames(data.frames);
        setIdx(0);
        idxRef.current = 0;
        setPlaying(false);
        onFrame(data.frames[0]);
        setShowRuns(false);
      }
    } finally {
      setLoading(false);
    }
  };

  const exitReplay = () => {
    setPlaying(false);
    setFrames([]);
    setIdx(0);
    idxRef.current = 0;
    onFrame(null);
  };


  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  // ---------- REPLAY MODE ----------
  if (inReplay && replayFrame) {
    const total = frames.length;
    return (
      <div className="w-full bg-purple-950/40 rounded-xl border border-purple-700/60 px-4 py-2.5 flex items-center gap-4 font-mono">
        <div className="flex items-center gap-2">
          <Film size={16} className="text-purple-300" />
          <span className="text-xs font-bold text-purple-200 uppercase tracking-wider hidden sm:inline">Replay</span>
        </div>
        <button
          onClick={() => setPlaying((p) => !p)}
          className="p-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-purple-400 text-slate-300 hover:text-purple-300 transition"
        >
          {playing ? <Pause size={14} /> : <Play size={14} />}
        </button>
        <div className="text-xs text-purple-200 font-bold w-14">{formatTime(replayFrame.timestamp)}</div>
        <input
          type="range"
          min={0}
          max={Math.max(0, total - 1)}
          value={idx}
          onChange={(e) => {
            const n = Number(e.target.value);
            setIdx(n);
            onFrame(frames[n]);
            setPlaying(false);
          }}
          className="flex-1 accent-purple-400"
        />
        <div className="text-xs text-slate-400">
          frame {idx + 1}/{total}
        </div>
        <button
          onClick={exitReplay}
          className="flex items-center gap-1 text-[11px] px-2 py-1 rounded bg-slate-900 border border-slate-700 hover:border-purple-400 text-slate-300 transition"
        >
          <X size={12} /> LIVE
        </button>
      </div>
    );
  }

  // ---------- LIVE MODE ----------
  const progressPercent = Math.min(100, (currentTime / duration) * 100);

  return (
    <div className="w-full bg-slate-950 rounded-xl border border-slate-800 px-4 py-2.5 flex items-center gap-4 font-mono relative">
      <div className="flex items-center gap-2">
        <History size={16} className="text-cyan-400" />
        <span className="text-xs font-bold text-slate-300 uppercase tracking-wider hidden sm:inline">Mission Timeline</span>
      </div>
      <button
        onClick={onTogglePause}
        className="p-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-cyan-500 text-slate-300 hover:text-cyan-400 transition"
      >
        {isPaused ? <Play size={14} /> : <Pause size={14} />}
      </button>
      <div className="text-xs text-cyan-300 font-bold w-14">{formatTime(currentTime)}</div>
      <div className="flex-1 relative flex items-center">
        <div className="w-full bg-slate-800 h-2 rounded-full relative overflow-visible">
          <div
            className="h-full bg-gradient-to-r from-cyan-500 to-blue-500 rounded-full transition-all duration-150"
            style={{ width: `${progressPercent}%` }}
          />
          {incidents.map((inc, i) => {
            const pinPercent = (inc.time / duration) * 100;
            return (
              <div
                key={i}
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 group cursor-pointer"
                style={{ left: `${pinPercent}%` }}
                title={`${inc.label} at T+${inc.time}s`}
              >
                <div className={`w-2.5 h-2.5 rounded-full ${inc.color} border border-slate-900 ring-2 ring-slate-950 shadow-[0_0_6px_currentColor]`} />
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 hidden group-hover:block bg-slate-900 text-slate-200 text-[10px] px-2 py-1 rounded border border-slate-700 whitespace-nowrap shadow-lg z-30">
                  {inc.label} (T+{inc.time}s)
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="text-xs text-slate-500 font-mono">{formatTime(duration)}</div>
      <div className="relative">
        <button
          onClick={() => setShowRuns((v) => !v)}
          className="flex items-center gap-1 text-[11px] px-2 py-1 rounded bg-slate-900 border border-slate-700 hover:border-cyan-500 text-slate-300 transition"
        >
          <Film size={12} /> {loading ? "..." : `REPLAY (${runs.length})`}
        </button>
        {showRuns && (
          <div className="absolute bottom-9 right-0 w-72 max-h-56 overflow-y-auto bg-slate-900 border border-slate-700 rounded-lg shadow-2xl z-40">
            {runs.length === 0 && <div className="p-3 text-[11px] text-slate-500">No recorded runs found.</div>}
            {runs.map((r) => (
              <button
                key={r.session_id}
                onClick={() => loadRun(r.session_id)}
                className="w-full text-left px-3 py-2 hover:bg-slate-800 border-b border-slate-800 last:border-0 transition"
              >
                <div className="text-[11px] font-bold text-slate-200 font-mono">{r.session_id}</div>
                <div className="text-[10px] text-slate-500 font-mono">
                  {r.frames} frames · T+{r.first_ts.toFixed(0)}–{r.last_ts.toFixed(0)}s · {r.size_kb} KB
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
