'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Incident, DeviceTelemetry, LiveCameraFrame } from '@/types/incident';
import { Navbar } from '@/components/Navbar';
import { MetricsCards } from '@/components/MetricsCards';
import { IncidentGallery } from '@/components/IncidentGallery';
import { LiveCameraFeed } from '@/components/LiveCameraFeed';
import { IncidentModal } from '@/components/IncidentModal';
import { AdminPanelModal } from '@/components/AdminPanelModal';

function getAdminToken(): string | null {
  return typeof window !== 'undefined' ? sessionStorage.getItem('tingley_admin_token') : null;
}

export default function DashboardPage() {
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [telemetry, setTelemetry] = useState<DeviceTelemetry | null>(null);
  const [liveFrame, setLiveFrame] = useState<(LiveCameraFrame & { fresh?: boolean }) | null>(null);
  const [activeFilter, setActiveFilter] = useState('all');
  const [selectedIncident, setSelectedIncident] = useState<Incident | null>(null);
  const [isAdminOpen, setIsAdminOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isCapturingFrame, setIsCapturingFrame] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<NodeJS.Timeout | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 3500);
  }, []);

  const fetchIncidents = useCallback(async () => {
    try {
      const res = await fetch('/api/alerts');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.incidents)) {
          setIncidents(data.incidents);
        }
      }
    } catch (err) {
      console.error('Failed to load incidents', err);
    }
  }, []);

  const fetchTelemetryAndStream = useCallback(async () => {
    try {
      const res = await fetch('/api/stream');
      if (res.ok) {
        const data = await res.json();
        if (data.telemetry) {
          setTelemetry(data.telemetry);
        }
        setLiveFrame(data.frame ?? null);
      }
    } catch (err) {
      console.error('Failed to load stream telemetry', err);
    }
  }, []);

  const handleManualRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await Promise.all([fetchIncidents(), fetchTelemetryAndStream()]);
    } finally {
      setIsRefreshing(false);
    }
  }, [fetchIncidents, fetchTelemetryAndStream]);

  useEffect(() => {
    queueMicrotask(() => {
      fetchIncidents();
      fetchTelemetryAndStream();
    });

    const timer = setInterval(() => {
      fetchIncidents();
      fetchTelemetryAndStream();
    }, 5000);

    return () => clearInterval(timer);
  }, [fetchIncidents, fetchTelemetryAndStream]);

  const handleCaptureNow = useCallback(async () => {
    const adminToken = getAdminToken();
    if (!adminToken) {
      showToast('Unlock Admin panel first to request a remote camera capture');
      setIsAdminOpen(true);
      return;
    }

    setIsCapturingFrame(true);
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminToken,
        },
        body: JSON.stringify({
          action: 'actuator',
          command: 'capture_now',
        }),
      });
      const data = await res.json();
      if (res.ok) {
        showToast('📸 Capture command queued for edge unit');
        setTimeout(() => {
          fetchTelemetryAndStream();
          fetchIncidents();
        }, 1500);
      } else {
        showToast(data.error || 'Failed to queue capture command');
      }
    } catch {
      showToast('Network error requesting frame capture');
    } finally {
      setIsCapturingFrame(false);
    }
  }, [showToast, fetchTelemetryAndStream, fetchIncidents]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-emerald-500 selection:text-white">
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/95 px-4 py-3 text-xs font-medium text-white shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-2 duration-200">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      <Navbar
        telemetry={telemetry}
        onOpenAdmin={() => setIsAdminOpen(true)}
        onRefresh={handleManualRefresh}
        isRefreshing={isRefreshing}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 space-y-6">
        <LiveCameraFeed
          frame={liveFrame}
          telemetry={telemetry}
          onCaptureNow={handleCaptureNow}
          isCapturing={isCapturingFrame}
        />

        <MetricsCards
          incidents={incidents}
          onFilterChange={(filter) => {
            setActiveFilter(filter);
          }}
          activeFilter={activeFilter}
        />

        <IncidentGallery
          incidents={incidents}
          onSelectIncident={setSelectedIncident}
          activeFilter={activeFilter}
          setActiveFilter={setActiveFilter}
        />
      </main>

      <footer className="border-t border-slate-900 bg-slate-950 py-6 text-center text-xs text-slate-500">
        <p>Tingley Beach Sentinel • City of Albuquerque Open Space Division • Powered by Raspberry Pi 4 Edge AI</p>
        <p className="mt-1 text-[11px] text-slate-600">
          {telemetry?.online
            ? `Connected to ${telemetry.deviceId} (${telemetry.isSimulator ? 'Mac Simulator' : 'Raspberry Pi 4'})`
            : 'Waiting for Raspberry Pi 4 Heartbeat'}
        </p>
      </footer>

      <IncidentModal incident={selectedIncident} onClose={() => setSelectedIncident(null)} />

      <AdminPanelModal
        isOpen={isAdminOpen}
        onClose={() => setIsAdminOpen(false)}
        telemetry={telemetry}
        onRefreshAll={handleManualRefresh}
        onTelemetryUpdate={(nextTelemetry) => setTelemetry(nextTelemetry)}
        onIncidentsUpdate={(nextIncidents) => setIncidents(nextIncidents)}
        showToast={showToast}
      />
    </div>
  );
}
