'use client';

import React, { useState, useEffect } from 'react';
import {
  Camera,
  WifiOff,
  Radio,
  Cpu,
  Zap,
  RefreshCw,
  Thermometer,
  HardDrive,
} from 'lucide-react';
import { DeviceTelemetry, LiveCameraFrame } from '@/types/incident';

interface LiveCameraFeedProps {
  frame: (LiveCameraFrame & { fresh?: boolean }) | null;
  telemetry: DeviceTelemetry | null;
  onCaptureNow: () => Promise<void>;
  onEnableSimulator: () => void;
  isCapturing: boolean;
}

export function LiveCameraFeed({
  frame,
  telemetry,
  onCaptureNow,
  onEnableSimulator,
  isCapturing,
}: LiveCameraFeedProps) {
  const [imgError, setImgError] = useState(false);
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    const sync = () => setNowMs(Date.now());
    const initTimer = setTimeout(sync, 0);
    const interval = setInterval(sync, 5000);
    return () => {
      clearTimeout(initTimer);
      clearInterval(interval);
    };
  }, []);

  const isOnline = Boolean(telemetry?.online);
  const hasFrame = Boolean(frame?.imageUrl) && !imgError;

  const formatHeartbeatAge = (iso: string | undefined): string => {
    if (!iso) return 'Never connected';
    if (nowMs === null) return 'Checking...';
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return 'Never connected';
    const sec = Math.max(0, Math.floor((nowMs - ms) / 1000));
    if (sec < 60) return `${sec}s ago`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m ago`;
    const hr = Math.floor(min / 60);
    return `${hr}h ago`;
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/50 overflow-hidden shadow-xl">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 px-4 py-3 bg-slate-950/70">
        <div className="flex items-center gap-2.5">
          <div
            className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
              isOnline
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
            }`}
          >
            {isOnline ? <Camera className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-white">Live Edge Camera Feed</h2>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                  isOnline
                    ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                    : 'border-rose-500/30 bg-rose-500/15 text-rose-300'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isOnline ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'
                  }`}
                />
                {isOnline
                  ? telemetry?.isSimulator
                    ? 'Mac Simulator Streaming'
                    : 'Pi 4 Online'
                  : 'Device Offline'}
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              {isOnline
                ? `Device: ${telemetry?.deviceId || 'tingley-pi4-01'} • Last heartbeat: ${formatHeartbeatAge(telemetry?.lastHeartbeat)}`
                : `Last heartbeat: ${formatHeartbeatAge(telemetry?.lastHeartbeat)} • Polling /api/stream every 5s`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onCaptureNow}
            disabled={isCapturing || !isOnline}
            className="flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/15 hover:bg-sky-500/25 px-3 py-1.5 text-xs font-semibold text-sky-300 transition disabled:opacity-40 disabled:cursor-not-allowed"
            title={
              isOnline
                ? 'Request immediate frame capture from connected edge unit'
                : 'Edge unit must be online to capture a live frame'
            }
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isCapturing ? 'animate-spin' : ''}`} />
            <span>{isCapturing ? 'Requesting...' : 'Capture Frame'}</span>
          </button>

          <button
            onClick={onEnableSimulator}
            className="flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-300 transition"
          >
            <Zap className="h-3.5 w-3.5" />
            <span>Edge Simulator</span>
          </button>
        </div>
      </div>

      {/* Main Feed Canvas + Vitals */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        <div className="lg:col-span-8 relative aspect-video bg-slate-950 flex items-center justify-center border-b lg:border-b-0 lg:border-r border-slate-800">
          {hasFrame && frame ? (
            <>
              <img
                src={frame.imageUrl}
                alt="Live Edge Camera Frame"
                onError={() => setImgError(true)}
                className="h-full w-full object-contain"
              />
              <div className="absolute top-3 left-3 flex items-center gap-2 rounded-lg bg-black/70 px-2.5 py-1 text-[11px] font-mono text-white backdrop-blur-sm border border-slate-700/70">
                <span
                  className={`h-2 w-2 rounded-full ${
                    isOnline && frame.fresh ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                  }`}
                />
                <span>
                  {isOnline && frame.fresh ? 'LIVE SNAPSHOT' : 'LAST CACHED FRAME'} •{' '}
                  {formatHeartbeatAge(frame.capturedAt)}
                </span>
              </div>
            </>
          ) : (
            <div className="max-w-md px-6 py-8 text-center space-y-3">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-800 bg-slate-900 text-slate-400">
                <WifiOff className="h-6 w-6 text-rose-400" />
              </div>
              <h3 className="text-sm font-semibold text-white">
                {isOnline
                  ? 'Camera Connected — Waiting for First Frame'
                  : 'No Physical Camera Connected'}
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                {isOnline
                  ? 'The edge unit is online. Click "Capture Frame" or wait for the next snapshot upload to /api/stream.'
                  : 'Run device/service.py on the Raspberry Pi 4 (or device/device_simulator.py on your Mac) with DEVICE_API_KEY configured to stream live frames and telemetry here.'}
              </p>
            </div>
          )}
        </div>

        {/* Live Telemetry Side Panel */}
        <div className="lg:col-span-4 p-4 space-y-3 bg-slate-950/40 text-xs">
          <div className="font-semibold text-slate-300 uppercase tracking-wider text-[11px]">
            Edge Unit Telemetry
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <div className="flex items-center gap-1.5 text-slate-400 text-[11px]">
                <Thermometer className="h-3.5 w-3.5 text-indigo-400" />
                <span>CPU Temp</span>
              </div>
              <div className="mt-1 text-sm font-bold text-white font-mono">
                {isOnline ? `${telemetry?.cpuTempC ?? 0}°C` : '--'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <div className="flex items-center gap-1.5 text-slate-400 text-[11px]">
                <Cpu className="h-3.5 w-3.5 text-sky-400" />
                <span>CPU Load</span>
              </div>
              <div className="mt-1 text-sm font-bold text-white font-mono">
                {isOnline ? `${telemetry?.cpuUsagePct ?? 0}%` : '--'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <div className="flex items-center gap-1.5 text-slate-400 text-[11px]">
                <HardDrive className="h-3.5 w-3.5 text-emerald-400" />
                <span>Memory</span>
              </div>
              <div className="mt-1 text-sm font-bold text-white font-mono">
                {isOnline
                  ? `${telemetry?.memoryUsageMb ?? 0}/${telemetry?.memoryTotalMb ?? 4096} MB`
                  : '--'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <div className="flex items-center gap-1.5 text-slate-400 text-[11px]">
                <Radio className="h-3.5 w-3.5 text-amber-400" />
                <span>PIR Motion</span>
              </div>
              <div className="mt-1 text-sm font-bold text-white font-mono uppercase">
                {isOnline ? telemetry?.pirSensorStatus || 'idle' : 'offline'}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Camera Status</span>
              <span className="font-mono font-semibold text-slate-200 uppercase">
                {isOnline ? telemetry?.cameraStatus || 'ready' : 'offline'}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Wi-Fi Network</span>
              <span className="font-mono text-slate-300 truncate max-w-[160px]">
                {isOnline ? telemetry?.wifiSsid || 'Connected' : 'Disconnected'}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Servos (GPIO 12/13)</span>
              <span className="font-mono text-slate-300">
                [{telemetry?.servoAngles?.[0] ?? 0}°, {telemetry?.servoAngles?.[1] ?? 0}°]
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
