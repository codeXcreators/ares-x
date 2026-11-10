"use client";

import React, { useEffect, useState } from "react";

type StoreListener = () => void;

interface SwarmStoreState {
  broken: boolean;
  surveyorsLinked: number;
  totalSurveyors: number;
  relaysFlying: number;
  totalRelays: number;
  backupsAvailable: number;
  totalBackups: number;
  lastRepairTime: number | null;
  repairJustCompleted: boolean;
}

let state: SwarmStoreState = {
  broken: false,
  surveyorsLinked: 5,
  totalSurveyors: 5,
  relaysFlying: 4,
  totalRelays: 4,
  backupsAvailable: 3,
  totalBackups: 3,
  lastRepairTime: null,
  repairJustCompleted: false,
};

const listeners = new Set<StoreListener>();

export const swarmStore = {
  getState: () => state,
  setState: (updater: Partial<SwarmStoreState> | ((prev: SwarmStoreState) => Partial<SwarmStoreState>)) => {
    const next = typeof updater === "function" ? updater(state) : updater;
    state = { ...state, ...next };
    listeners.forEach((l) => l());
  },
  subscribe: (listener: StoreListener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export function useSwarmStore<T>(selector: (s: SwarmStoreState) => T): T {
  const [val, setVal] = useState<T>(() => selector(state));

  useEffect(() => {
    const unsub = swarmStore.subscribe(() => {
      setVal(selector(swarmStore.getState()));
    });
    return unsub;
  }, [selector]);

  return val;
}
