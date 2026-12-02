import { NextRequest, NextResponse } from 'next/server';
import { getIncidents, addIncident, getAdminConfig, updateTelemetry } from '@/lib/store';
import { verifyDeviceOrAdmin } from '@/lib/auth';
import { Incident, IncidentType, IncidentStatus, IncidentSeverity } from '@/types/incident';

const VALID_TYPES: IncidentType[] = ['dead_wildlife', 'illegal_fishing', 'routine_snapshot'];
const VALID_SEVERITIES: IncidentSeverity[] = ['critical', 'high', 'medium', 'info'];

function sanitizeImageUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '/placeholder.svg';
  const trimmed = raw.trim();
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

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const type = searchParams.get('type') as IncidentType | null;
  const status = searchParams.get('status') as IncidentStatus | null;

  let list = getIncidents();
  if (type) {
    list = list.filter((i) => i.type === type);
  }
  if (status) {
    list = list.filter((i) => i.status === status);
  }

  return NextResponse.json({
    success: true,
    count: list.length,
    incidents: list,
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const authError = verifyDeviceOrAdmin(request, body);
    if (authError) {
      return authError;
    }

    const adminConfig = getAdminConfig();

    const incidentType: IncidentType = VALID_TYPES.includes(body.type)
      ? body.type
      : 'dead_wildlife';
    const rawConfidence = typeof body.confidence === 'number' && Number.isFinite(body.confidence)
      ? Math.min(1, Math.max(0, body.confidence))
      : 0.91;
    const severity: IncidentSeverity = VALID_SEVERITIES.includes(body.severity)
      ? body.severity
      : incidentType === 'routine_snapshot'
      ? 'info'
      : 'critical';

    const newIncident: Incident = {
      id: `inc-${Date.now().toString().slice(-6)}`,
      timestamp: typeof body.timestamp === 'string' ? body.timestamp : new Date().toISOString(),
      trigger: body.trigger === 'hourly_timer' ? 'hourly_timer' : 'pir_motion',
      type: incidentType,
      title: typeof body.title === 'string' ? body.title : 'Edge AI Detection Triggered',
      description: typeof body.description === 'string' ? body.description : 'Raspberry Pi 4 detected anomaly at Tingley Beach.',
      species: typeof body.species === 'string' ? body.species : undefined,
      confidence: rawConfidence,
      status: 'unreviewed',
      severity,
      location: typeof body.location === 'string' ? body.location : 'Tingley Beach - Central Pond',
      pondZone: body.pondZone || 'central_pond',
      imageUrl: sanitizeImageUrl(body.imageUrl || body.imageBase64),
      boundingBoxes: Array.isArray(body.boundingBoxes) ? body.boundingBoxes : [],
      servosTriggered: typeof body.servosTriggered === 'boolean' ? body.servosTriggered : (incidentType !== 'routine_snapshot'),
      servoAngle: incidentType !== 'routine_snapshot' ? 180 : 0,
      ledState: incidentType === 'routine_snapshot' 
        ? { green: true, yellow: false, red: false }
        : { green: false, yellow: false, red: true },
      emailAlertSent: adminConfig.emailAlertsEnabled && body.sendEmail !== false,
      emailRecipient: adminConfig.emailRecipient,
      notes: typeof body.notes === 'string' ? body.notes : 'Ingested from Raspberry Pi 4 edge camera.',
    };

    addIncident(newIncident);

    // Update telemetry state
    updateTelemetry({
      lastHeartbeat: new Date().toISOString(),
      cameraStatus: 'ready',
      pirSensorStatus: body.trigger === 'pir_motion' ? 'triggered' : 'idle',
      servoAngles: newIncident.servosTriggered ? [180, 180] : [0, 0],
      ledState: newIncident.ledState,
    });

    return NextResponse.json({
      success: true,
      message: 'Incident ingested successfully',
      incident: newIncident,
    }, { status: 201 });
  } catch (error) {
    return NextResponse.json({
      error: 'Failed to process incident payload',
      details: String(error),
    }, { status: 500 });
  }
}
