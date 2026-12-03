'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Incident, DeviceTelemetry, TriggerSource, LiveCameraFrame } from '@/types/incident';
import { Navbar } from '@/components/Navbar';
import { MetricsCards } from '@/components/MetricsCards';
import { IncidentGallery } from '@/components/IncidentGallery';
import { SimulatedControlDeck } from '@/components/SimulatedControlDeck';
import { LiveCameraFeed } from '@/components/LiveCameraFeed';
import { IncidentModal } from '@/components/IncidentModal';
import { AdminPanelModal } from '@/components/AdminPanelModal';
import {
  createSimulatedTelemetry,
  simulateTelemetryTick,
  SIMULATION_SCENARIOS,
} from '@/lib/simulation-engine';

const AUTO_SCENARIOS = ['dead_duck', 'illegal_fishing', 'dead_fish', 'dead_goose', 'routine_day'];

function getAdminToken(): string | null {
  return typeof window !== 'undefined' ? sessionStorage.getItem('tingley_admin_token') : null;
}

async function postAdminTelemetry(payload: Record<string, unknown>): Promise<void> {
  const adminToken = getAdminToken();
  if (!adminToken) return;
  await fetch('/api/telemetry', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-password': adminToken,
    },
    body: JSON.stringify(payload),
  });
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

  const [isSimulatedMode, setIsSimulatedMode] = useState<boolean>(true);
  const [isAutoSimulate, setIsAutoSimulate] = useState<boolean>(false);
  const [autoCountdown, setAutoCountdown] = useState<number>(20);
  const autoScenarioIndex = useRef(0);
  const toastTimerRef = useRef<NodeJS.Timeout | null>(null);
  const autoResetTimerRef = useRef<NodeJS.Timeout | null>(null);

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
      if (isSimulatedMode) {
        await fetchIncidents();
      } else {
        await Promise.all([fetchIncidents(), fetchTelemetryAndStream()]);
      }
    } finally {
      setIsRefreshing(false);
    }
  }, [isSimulatedMode, fetchIncidents, fetchTelemetryAndStream]);

  // Initial load on mount
  useEffect(() => {
    let isSim = true;
    try {
      const saved = localStorage.getItem('tingley_simulated_mode');
      if (saved !== null) {
        isSim = saved === 'true';
      }
    } catch {
      // Ignore storage failures
    }
    queueMicrotask(() => {
      setIsSimulatedMode(isSim);

      if (isSim) {
        setTelemetry((curr) => curr || createSimulatedTelemetry());
      } else {
        fetchTelemetryAndStream();
      }

      fetchIncidents();
    });
  }, [fetchIncidents, fetchTelemetryAndStream]);

  // Periodic background refresh for Live Pi mode ONLY
  useEffect(() => {
    if (isSimulatedMode || isAutoSimulate) return;

    const timer = setInterval(() => {
      fetchIncidents();
      fetchTelemetryAndStream();
    }, 5000);

    return () => clearInterval(timer);
  }, [isSimulatedMode, isAutoSimulate, fetchIncidents, fetchTelemetryAndStream]);

  // Clean state transition outside React state updater
  const setMode = useCallback(
    (nextSimulated: boolean) => {
      setIsSimulatedMode(nextSimulated);
      try {
        localStorage.setItem('tingley_simulated_mode', String(nextSimulated));
      } catch {
        // Ignore storage failures
      }
      if (nextSimulated) {
        setTelemetry(createSimulatedTelemetry());
        showToast('⚡ Simulated Mode Activated — Online Sentinel Sandbox Ready');
      } else {
        setIsAutoSimulate(false);
        showToast('Switched to Live Edge Camera feed');
        fetchIncidents();
        fetchTelemetryAndStream();
      }
    },
    [showToast, fetchIncidents, fetchTelemetryAndStream]
  );

  const toggleSimulatedMode = useCallback(() => {
    setMode(!isSimulatedMode);
  }, [isSimulatedMode, setMode]);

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

  const handleSimulateIncident = useCallback(
    async (scenarioKey: string) => {
      const scenario = SIMULATION_SCENARIOS[scenarioKey] || SIMULATION_SCENARIOS.dead_duck;
      const isRoutine = scenario.type === 'routine_snapshot';
      const trigger: TriggerSource = isRoutine ? 'hourly_timer' : 'pir_motion';

      const payload = {
        deviceId: 'tingley-pi4-01',
        timestamp: new Date().toISOString(),
        trigger,
        type: scenario.type,
        title: scenario.title,
        description: scenario.description,
        species: scenario.species,
        confidence: scenario.confidence,
        location: scenario.location,
        pondZone: scenario.pondZone,
        imageUrl: scenario.imageUrl,
        boundingBoxes: scenario.boundingBoxes || [],
        servosTriggered: scenario.servosTriggered,
        servoAngle: scenario.servoAngle,
        ledState: scenario.ledState,
        sendEmail: scenario.servosTriggered,
        notes: scenario.notes,
      };

      const localIncident: Incident = {
        id: `inc-${Date.now().toString().slice(-6)}`,
        ...payload,
        status: isRoutine ? 'resolved' : 'unreviewed',
        severity: scenario.severity,
        emailAlertSent: scenario.servosTriggered,
      };
      setIncidents((prev) => [localIncident, ...prev.filter((i) => i.id !== localIncident.id)]);

      setTelemetry((prev) => {
        const base = prev || createSimulatedTelemetry();
        return {
          ...base,
          online: true,
          lastHeartbeat: new Date().toISOString(),
          servoAngles: scenario.servosTriggered ? [180, 180] : [0, 0],
          ledState: { ...scenario.ledState },
          pirSensorStatus: !isRoutine ? 'triggered' : 'idle',
        };
      });

      showToast(`🚨 Ingested: ${scenario.title} (${scenario.severity.toUpperCase()})`);

      const adminToken = getAdminToken();
      if (adminToken) {
        try {
          const res = await fetch('/api/alerts', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-admin-password': adminToken,
            },
            body: JSON.stringify(payload),
          });

          if (res.ok) {
            const data = await res.json();
            if (data.incident) {
              setIncidents((prev) => [
                data.incident,
                ...prev.filter((i) => i.id !== localIncident.id && i.id !== data.incident.id),
              ]);
            }
          }
        } catch (err) {
          console.warn('Network alert post deferred', err);
        }
      }

      if (scenario.servosTriggered) {
        if (autoResetTimerRef.current) clearTimeout(autoResetTimerRef.current);
        autoResetTimerRef.current = setTimeout(() => {
          setTelemetry((prev) => {
            if (!prev) return null;
            return {
              ...prev,
              servoAngles: [0, 0],
              ledState: { green: true, yellow: false, red: false },
              pirSensorStatus: 'idle',
            };
          });

          postAdminTelemetry({
            servoAngles: [0, 0],
            ledState: { green: true, yellow: false, red: false },
            pirSensorStatus: 'idle',
          }).catch(() => {});

          showToast('⏱️ Dual servos auto-reset to 0° (Green Ready) after 15s display');
        }, 15000);
      }
    },
    [showToast]
  );

  const handleActuateServos = useCallback(
    async (angle: number) => {
      setTelemetry((prev) => {
        const base = prev || createSimulatedTelemetry();
        return {
          ...base,
          servoAngles: [angle, angle],
          ledState:
            angle >= 90
              ? { green: false, yellow: false, red: true }
              : { green: true, yellow: false, red: false },
        };
      });

      showToast(
        `Dual SG90 Servos rotated to ${angle}° (${angle >= 90 ? 'Alert Flag' : 'Rest Position'})`
      );

      try {
        await postAdminTelemetry({
          servoAngles: [angle, angle],
          ledState:
            angle >= 90
              ? { green: false, yellow: false, red: true }
              : { green: true, yellow: false, red: false },
        });
      } catch (err) {
        console.warn('Backend actuator sync deferred', err);
      }
    },
    [showToast]
  );

  const handleSetLeds = useCallback(
    async (color: 'green' | 'yellow' | 'red') => {
      setTelemetry((prev) => {
        const base = prev || createSimulatedTelemetry();
        return {
          ...base,
          ledState: {
            green: color === 'green',
            yellow: color === 'yellow',
            red: color === 'red',
          },
        };
      });

      showToast(`Traffic Light Modules set to ${color.toUpperCase()}`);

      try {
        await postAdminTelemetry({
          ledState: {
            green: color === 'green',
            yellow: color === 'yellow',
            red: color === 'red',
          },
        });
      } catch (err) {
        console.warn('Backend LED sync deferred', err);
      }
    },
    [showToast]
  );

  const handlePulsePir = useCallback(() => {
    setTelemetry((prev) => {
      const base = prev || createSimulatedTelemetry();
      return {
        ...base,
        pirSensorStatus: 'triggered',
      };
    });

    showToast('📡 PIR Motion Sensor Interrupt Fired (GPIO 17 High)');
    postAdminTelemetry({ pirSensorStatus: 'triggered' }).catch(() => {});

    setTimeout(() => {
      setTelemetry((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          pirSensorStatus: 'idle',
        };
      });
      postAdminTelemetry({ pirSensorStatus: 'idle' }).catch(() => {});
    }, 3200);
  }, [showToast]);

  const handleResetSimulation = useCallback(async () => {
    if (autoResetTimerRef.current) clearTimeout(autoResetTimerRef.current);
    setTelemetry(createSimulatedTelemetry());
    showToast('Resetting sentinel data back to clean baseline...');

    const adminToken = getAdminToken();
    if (adminToken) {
      try {
        const res = await fetch('/api/simulate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-admin-password': adminToken,
          },
          body: JSON.stringify({ scenario: 'reset' }),
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.incidents)) {
            setIncidents(data.incidents);
          }
          showToast('Sentinel demo incidents and actuators restored to baseline');
          return;
        }
      } catch {
        // Fall through to fetchIncidents
      }
    }

    await fetchIncidents();
    showToast('Sentinel demo incidents and actuators restored to baseline');
  }, [showToast, fetchIncidents]);

  useEffect(() => {
    if (!isAutoSimulate) {
      queueMicrotask(() => setAutoCountdown(20));
      return;
    }

    const interval = setInterval(() => {
      setAutoCountdown((prev) => {
        if (prev <= 1) {
          const scenario = AUTO_SCENARIOS[autoScenarioIndex.current % AUTO_SCENARIOS.length];
          autoScenarioIndex.current += 1;
          handleSimulateIncident(scenario);
          setTelemetry((curr) => simulateTelemetryTick(curr));
          return 20;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [isAutoSimulate, handleSimulateIncident]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-emerald-500 selection:text-white">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/95 px-4 py-3 text-xs font-medium text-white shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-2 duration-200">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Top Navbar */}
      <Navbar
        telemetry={telemetry}
        isSimulatedMode={isSimulatedMode}
        onToggleSimulatedMode={toggleSimulatedMode}
        onOpenAdmin={() => setIsAdminOpen(true)}
        onRefresh={handleManualRefresh}
        isRefreshing={isRefreshing}
      />

      {/* Main Content Area */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 space-y-6">
        {isSimulatedMode ? (
          <SimulatedControlDeck
            telemetry={telemetry}
            onSimulateIncident={handleSimulateIncident}
            onActuateServos={handleActuateServos}
            onSetLeds={handleSetLeds}
            onPulsePir={handlePulsePir}
            onResetSimulation={handleResetSimulation}
            isAutoSimulate={isAutoSimulate}
            setIsAutoSimulate={setIsAutoSimulate}
            autoCountdown={autoCountdown}
          />
        ) : (
          <LiveCameraFeed
            frame={liveFrame}
            telemetry={telemetry}
            onCaptureNow={handleCaptureNow}
            onEnableSimulator={() => setMode(true)}
            isCapturing={isCapturingFrame}
          />
        )}

        {/* Metric Cards Banner */}
        <MetricsCards
          incidents={incidents}
          onFilterChange={(filter) => {
            setActiveFilter(filter);
          }}
          activeFilter={activeFilter}
        />

        {/* Core Sentinel Live Gallery */}
        <IncidentGallery
          incidents={incidents}
          onSelectIncident={setSelectedIncident}
          activeFilter={activeFilter}
          setActiveFilter={setActiveFilter}
        />
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-900 bg-slate-950 py-6 text-center text-xs text-slate-500">
        <p>Tingley Beach Sentinel • City of Albuquerque Open Space Division • Powered by Raspberry Pi 4 Edge AI</p>
        <p className="mt-1 text-[11px] text-slate-600">
          {isSimulatedMode
            ? 'Operating in Deterministic Simulated Sandbox (Cloud & Browser Native)'
            : telemetry?.online
            ? `Connected to ${telemetry.deviceId} (${telemetry.isSimulator ? 'Mac Simulator' : 'Raspberry Pi 4'})`
            : 'Live Mode — Waiting for Raspberry Pi 4 Heartbeat'}
        </p>
      </footer>

      {/* Modals */}
      <IncidentModal incident={selectedIncident} onClose={() => setSelectedIncident(null)} />

      <AdminPanelModal
        isOpen={isAdminOpen}
        onClose={() => setIsAdminOpen(false)}
        telemetry={telemetry}
        onRefreshAll={handleManualRefresh}
        onTelemetryUpdate={(nextTelemetry) => {
          if (!isSimulatedMode || nextTelemetry.online) {
            setTelemetry(nextTelemetry);
          } else {
            setTelemetry((curr) =>
              curr
                ? {
                    ...curr,
                    servoAngles: nextTelemetry.servoAngles,
                    ledState: nextTelemetry.ledState,
                  }
                : nextTelemetry
            );
          }
        }}
        onIncidentsUpdate={(nextIncidents) => setIncidents(nextIncidents)}
        showToast={showToast}
        onSimulateIncident={handleSimulateIncident}
        isSimulatedMode={isSimulatedMode}
      />
    </div>
  );
}
