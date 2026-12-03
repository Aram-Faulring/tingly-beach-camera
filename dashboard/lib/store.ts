import { Redis } from '@upstash/redis';
import { Incident, DeviceTelemetry, LiveCameraFrame } from '@/types/incident';
import { SAMPLE_IMAGES } from './sample-images';

export interface AdminConfig {
  emailRecipient: string;
  emailAlertsEnabled: boolean;
  minConfidenceThreshold: number;
  autoActuateServos: boolean;
  maintenanceMode: boolean;
}

export interface DeviceCommand {
  id: string;
  command: string;
  params?: Record<string, unknown>;
  timestamp: string;
}

const REDIS_PREFIX = 'tingley_sentinel:v1';
const KEY_INCIDENTS = `${REDIS_PREFIX}:incidents`;
const KEY_TELEMETRY = `${REDIS_PREFIX}:telemetry`;
const KEY_LIVE_FRAME = `${REDIS_PREFIX}:live_frame`;
const KEY_ADMIN_CONFIG = `${REDIS_PREFIX}:admin_config`;
const KEY_COMMANDS = `${REDIS_PREFIX}:commands`;

const MAX_INCIDENTS = 50;
const MAX_DEVICE_COMMANDS = 50;
const MAX_INCIDENT_STORE_BYTES = 850_000;
export const HEARTBEAT_TIMEOUT_MS = 45_000;
export const LIVE_FRAME_FRESH_MS = 120_000;

declare global {
  var __tingley_redis_client: Redis | undefined;
  var __tingley_incidents: Incident[] | undefined;
  var __tingley_telemetry: DeviceTelemetry | undefined;
  var __tingley_live_frame: LiveCameraFrame | null | undefined;
  var __tingley_admin_config: AdminConfig | undefined;
  var __tingley_device_commands: DeviceCommand[] | undefined;
}

function getRedisClient(): Redis | null {
  const url =
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL ||
    process.env.STORAGE_REST_API_URL ||
    process.env.STORAGE_URL;
  const token =
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.STORAGE_REST_API_TOKEN ||
    process.env.STORAGE_TOKEN;

  if (!url || !token) return null;

  if (!global.__tingley_redis_client) {
    global.__tingley_redis_client = new Redis({ url: url.trim(), token: token.trim() });
  }
  return global.__tingley_redis_client;
}

function buildInitialAdminConfig(): AdminConfig {
  return {
    emailRecipient: (process.env.ALERT_EMAIL_RECIPIENT || '').trim(),
    emailAlertsEnabled: true,
    minConfidenceThreshold: 0.65,
    autoActuateServos: true,
    maintenanceMode: false,
  };
}

function buildInitialIncidents(): Incident[] {
  const recipient = (process.env.ALERT_EMAIL_RECIPIENT || '').trim() || 'alerts@example.com';
  const now = Date.now();
  return [
    {
      id: 'inc-001',
      timestamp: new Date(now - 1000 * 60 * 25).toISOString(),
      trigger: 'pir_motion',
      type: 'dead_wildlife',
      title: 'Deceased Waterfowl Detected: Mallard Duck',
      description:
        'PIR motion sensor triggered frame capture. YOLO edge inference flagged motionless deceased adult male Mallard duck floating near the eastern reeds of Central Pond.',
      species: 'Mallard Duck (Anas platyrhynchos)',
      confidence: 0.942,
      status: 'unreviewed',
      severity: 'critical',
      location: 'Tingley Beach - Central Pond (East Bank Reeds)',
      pondZone: 'central_pond',
      imageUrl: SAMPLE_IMAGES.dead_duck,
      boundingBoxes: [
        {
          label: 'Dead Mallard Duck',
          confidence: 0.942,
          box: [57, 40, 77, 61],
        },
      ],
      servosTriggered: true,
      servoAngle: 180,
      ledState: { green: false, yellow: false, red: true },
      emailAlertSent: true,
      emailRecipient: recipient,
      notes: 'Micro servos actuated 180° to deploy physical marker flag. High priority wildlife carcass retrieval needed.',
    },
    {
      id: 'inc-002',
      timestamp: new Date(now - 1000 * 60 * 180).toISOString(),
      trigger: 'pir_motion',
      type: 'illegal_fishing',
      title: 'Unauthorized Night Fishing in Restricted Pond',
      description:
        'Motion sensor triggered after park closing hours (dusk cutoff). Person detected actively deploying fishing rod and line on Children’s Pond bank.',
      confidence: 0.887,
      status: 'investigating',
      severity: 'high',
      location: "Tingley Beach - Children's & Model Boat Pond",
      pondZone: 'children_pond',
      imageUrl: SAMPLE_IMAGES.illegal_fishing,
      boundingBoxes: [
        {
          label: 'Suspect',
          confidence: 0.914,
          box: [51, 55, 79, 63],
        },
        {
          label: 'Fishing Rod (Restricted Zone)',
          confidence: 0.887,
          box: [45, 38, 60, 56],
        },
      ],
      servosTriggered: true,
      servoAngle: 180,
      ledState: { green: false, yellow: true, red: true },
      emailAlertSent: true,
      emailRecipient: recipient,
      notes: 'Reported to Open Space Rangers. Zone is strictly reserved for youth under 12 and model boats during park daylight hours.',
    },
    {
      id: 'inc-003',
      timestamp: new Date(now - 1000 * 60 * 60 * 5).toISOString(),
      trigger: 'hourly_timer',
      type: 'dead_wildlife',
      title: 'Deceased Rainbow Trout Washed on Shoreline',
      description:
        'Hourly scheduled baseline snapshot captured deceased Rainbow Trout washed ashore in shallow gravel bank. Fish showed zero movement across subsequent verification frames.',
      species: 'Rainbow Trout (Oncorhynchus mykiss)',
      confidence: 0.968,
      status: 'resolved',
      severity: 'medium',
      location: 'Tingley Beach - South Catch & Release Pond',
      pondZone: 'south_pond',
      imageUrl: SAMPLE_IMAGES.dead_fish,
      boundingBoxes: [
        {
          label: 'Dead Rainbow Trout',
          confidence: 0.968,
          box: [41, 38, 61, 65],
        },
      ],
      servosTriggered: true,
      servoAngle: 180,
      ledState: { green: false, yellow: false, red: true },
      emailAlertSent: true,
      emailRecipient: recipient,
      notes: 'Specimen removed by groundskeeper at 09:30. Water quality logged normal.',
    },
    {
      id: 'inc-004',
      timestamp: new Date(now - 1000 * 60 * 60 * 1).toISOString(),
      trigger: 'hourly_timer',
      type: 'routine_snapshot',
      title: 'Hourly Baseline Environmental Check',
      description:
        'Scheduled hourly heartbeat capture. Water level nominal, no surface obstructions, no wildlife distress, no unauthorized persons present.',
      confidence: 0.99,
      status: 'resolved',
      severity: 'info',
      location: 'Tingley Beach - Central Pond North Pier View',
      pondZone: 'central_pond',
      imageUrl: SAMPLE_IMAGES.routine_day,
      servosTriggered: false,
      servoAngle: 0,
      ledState: { green: true, yellow: false, red: false },
      emailAlertSent: false,
      notes: 'All clear. Ambient temperature 18.5°C, calm winds.',
    },
  ];
}

function buildInitialTelemetry(): DeviceTelemetry {
  return {
    deviceId: 'tingley-pi4-01',
    name: 'Tingley Beach Sentinel Pi 4',
    online: false,
    lastHeartbeat: '',
    uptimeHours: 0,
    powerSource: 'AC Wall Adapter (USB-C 5V / 3A)',
    voltageV: 0,
    cpuTempC: 0,
    cpuUsagePct: 0,
    memoryUsageMb: 0,
    memoryTotalMb: 4096,
    wifiSsid: 'Not connected',
    wifiSignalDbm: -100,
    cameraStatus: 'offline',
    pirSensorStatus: 'idle',
    servoAngles: [0, 0],
    ledState: { green: true, yellow: false, red: false },
  };
}

export function sanitizeImageUrl(raw: unknown, maxLength = 1_500_000): string {
  if (typeof raw !== 'string') return '/placeholder.svg';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > maxLength) return '/placeholder.svg';
  if (
    trimmed.startsWith('/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:image/')
  ) {
    return trimmed;
  }
  return '/placeholder.svg';
}

export function withComputedOnlineStatus(telemetry: DeviceTelemetry): DeviceTelemetry {
  const hbMs = telemetry.lastHeartbeat ? Date.parse(telemetry.lastHeartbeat) : NaN;
  const isRecent = Number.isFinite(hbMs) && Date.now() - hbMs <= HEARTBEAT_TIMEOUT_MS;
  if (!isRecent) {
    return {
      ...telemetry,
      online: false,
      cameraStatus: telemetry.cameraStatus === 'error' ? 'error' : 'offline',
      pirSensorStatus: 'idle',
    };
  }
  return {
    ...telemetry,
    online: true,
  };
}

async function readJson<T>(key: string): Promise<T | null> {
  const redis = getRedisClient();
  if (!redis) return null;
  try {
    const val = await redis.get<T | string>(key);
    if (val === null || val === undefined) return null;
    if (typeof val === 'string') {
      return JSON.parse(val) as T;
    }
    return val;
  } catch (err) {
    console.error(`Redis read failed for ${key}:`, err);
    return null;
  }
}

async function writeJson<T>(key: string, value: T, exSeconds?: number): Promise<void> {
  const redis = getRedisClient();
  if (!redis) return;
  try {
    if (exSeconds) {
      await redis.set(key, value, { ex: exSeconds });
    } else {
      await redis.set(key, value);
    }
  } catch (err) {
    console.error(`Redis write failed for ${key}:`, err);
  }
}

function fitIncidentsPayload(incidents: Incident[]): Incident[] {
  const capped = incidents.slice(0, MAX_INCIDENTS);
  while (capped.length > 1 && JSON.stringify(capped).length > MAX_INCIDENT_STORE_BYTES) {
    capped.pop();
  }
  return capped;
}

export async function getAdminConfig(): Promise<AdminConfig> {
  const cached = await readJson<AdminConfig>(KEY_ADMIN_CONFIG);
  if (cached) {
    global.__tingley_admin_config = cached;
    return cached;
  }
  if (!global.__tingley_admin_config) {
    global.__tingley_admin_config = buildInitialAdminConfig();
    await writeJson(KEY_ADMIN_CONFIG, global.__tingley_admin_config);
  }
  return global.__tingley_admin_config;
}

export async function updateAdminConfig(updates: Partial<AdminConfig>): Promise<AdminConfig> {
  const config = { ...(await getAdminConfig()), ...updates };
  global.__tingley_admin_config = config;
  await writeJson(KEY_ADMIN_CONFIG, config);
  return config;
}

export async function getIncidents(): Promise<Incident[]> {
  const stored = await readJson<Incident[]>(KEY_INCIDENTS);
  if (Array.isArray(stored)) {
    global.__tingley_incidents = stored;
    return stored;
  }
  if (!global.__tingley_incidents) {
    global.__tingley_incidents = buildInitialIncidents();
    await writeJson(KEY_INCIDENTS, global.__tingley_incidents);
  }
  return global.__tingley_incidents;
}

export async function getIncidentById(id: string): Promise<Incident | undefined> {
  const incidents = await getIncidents();
  return incidents.find((inc) => inc.id === id);
}

export async function addIncident(
  incident: Incident,
  options?: { touchHeartbeat?: boolean }
): Promise<Incident> {
  const incidents = [...(await getIncidents())];
  incidents.unshift(incident);
  const fitted = fitIncidentsPayload(incidents);
  global.__tingley_incidents = fitted;
  await writeJson(KEY_INCIDENTS, fitted);

  if (incident.servosTriggered || options?.touchHeartbeat) {
    await updateTelemetry(
      {
        ...(incident.servosTriggered
          ? {
              servoAngles: [180, 180],
              ledState: { green: false, yellow: false, red: true },
            }
          : {}),
        ...(options?.touchHeartbeat ? { cameraStatus: 'ready' } : {}),
      },
      { touchHeartbeat: options?.touchHeartbeat }
    );
  }

  return incident;
}

export async function updateIncident(id: string, updates: Partial<Incident>): Promise<Incident | null> {
  const incidents = [...(await getIncidents())];
  const index = incidents.findIndex((inc) => inc.id === id);
  if (index === -1) return null;

  incidents[index] = { ...incidents[index], ...updates };
  global.__tingley_incidents = incidents;
  await writeJson(KEY_INCIDENTS, incidents);
  return incidents[index];
}

export async function deleteIncident(id: string): Promise<boolean> {
  const incidents = [...(await getIncidents())];
  const index = incidents.findIndex((inc) => inc.id === id);
  if (index === -1) return false;
  incidents.splice(index, 1);
  global.__tingley_incidents = incidents;
  await writeJson(KEY_INCIDENTS, incidents);
  return true;
}

export async function resetIncidents(): Promise<{ incidents: Incident[]; telemetry: DeviceTelemetry }> {
  const incidents = buildInitialIncidents();
  const telemetry = buildInitialTelemetry();
  global.__tingley_incidents = incidents;
  global.__tingley_telemetry = telemetry;
  global.__tingley_live_frame = null;
  await Promise.all([
    writeJson(KEY_INCIDENTS, incidents),
    writeJson(KEY_TELEMETRY, telemetry),
    writeJson(KEY_LIVE_FRAME, null),
  ]);
  return { incidents, telemetry: withComputedOnlineStatus(telemetry) };
}

export async function getTelemetry(): Promise<DeviceTelemetry> {
  const stored = await readJson<DeviceTelemetry>(KEY_TELEMETRY);
  if (stored) {
    global.__tingley_telemetry = stored;
    return withComputedOnlineStatus(stored);
  }
  if (!global.__tingley_telemetry) {
    global.__tingley_telemetry = buildInitialTelemetry();
    await writeJson(KEY_TELEMETRY, global.__tingley_telemetry);
  }
  return withComputedOnlineStatus(global.__tingley_telemetry);
}

export async function updateTelemetry(
  updates: Partial<DeviceTelemetry>,
  options?: { touchHeartbeat?: boolean }
): Promise<DeviceTelemetry> {
  const current = (await readJson<DeviceTelemetry>(KEY_TELEMETRY)) || global.__tingley_telemetry || buildInitialTelemetry();
  const next: DeviceTelemetry = {
    ...current,
    ...updates,
    ...(options?.touchHeartbeat
      ? {
          online: true,
          lastHeartbeat: new Date().toISOString(),
        }
      : {}),
  };
  global.__tingley_telemetry = next;
  await writeJson(KEY_TELEMETRY, next);
  return withComputedOnlineStatus(next);
}

export async function getLiveFrame(): Promise<(LiveCameraFrame & { fresh: boolean }) | null> {
  const stored = await readJson<LiveCameraFrame | null>(KEY_LIVE_FRAME);
  const frame = stored ?? global.__tingley_live_frame ?? null;
  if (!frame || !frame.imageUrl) return null;
  global.__tingley_live_frame = frame;
  const capturedMs = Date.parse(frame.capturedAt);
  const fresh = Number.isFinite(capturedMs) && Date.now() - capturedMs <= LIVE_FRAME_FRESH_MS;
  return { ...frame, fresh };
}

export async function setLiveFrame(frame: LiveCameraFrame): Promise<LiveCameraFrame> {
  global.__tingley_live_frame = frame;
  await writeJson(KEY_LIVE_FRAME, frame, 3600);
  return frame;
}

export async function queueDeviceCommand(
  command: string,
  params?: Record<string, unknown>
): Promise<DeviceCommand> {
  const existing = (await readJson<DeviceCommand[]>(KEY_COMMANDS)) || global.__tingley_device_commands || [];
  const cmd: DeviceCommand = {
    id: `cmd-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    command,
    params,
    timestamp: new Date().toISOString(),
  };
  const next = [...existing, cmd].slice(-MAX_DEVICE_COMMANDS);
  global.__tingley_device_commands = next;
  await writeJson(KEY_COMMANDS, next);
  return cmd;
}

export async function consumePendingDeviceCommands(): Promise<DeviceCommand[]> {
  const existing = (await readJson<DeviceCommand[]>(KEY_COMMANDS)) || global.__tingley_device_commands || [];
  const returned = [...existing];
  global.__tingley_device_commands = [];
  if (returned.length > 0) {
    await writeJson(KEY_COMMANDS, []);
  }
  return returned;
}
