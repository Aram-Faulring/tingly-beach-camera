import { NextRequest, NextResponse } from 'next/server';
import {
  getIncidents,
  addIncident,
  getAdminConfig,
  updateTelemetry,
  setLiveFrame,
  sanitizeImageUrl,
} from '@/lib/store';
import { verifyDeviceOrAdmin, isDeviceAuthenticated } from '@/lib/auth';
import { sendIncidentEmail, EMAIL_REGEX } from '@/lib/email';
import { Incident, IncidentType, IncidentStatus, IncidentSeverity } from '@/types/incident';

const VALID_TYPES: IncidentType[] = ['dead_wildlife', 'illegal_fishing', 'routine_snapshot'];
const VALID_SEVERITIES: IncidentSeverity[] = ['critical', 'high', 'medium', 'info'];
const VALID_ZONES: Incident['pondZone'][] = ['central_pond', 'south_pond', 'children_pond', 'bosque_bank'];

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const type = searchParams.get('type') as IncidentType | null;
  const status = searchParams.get('status') as IncidentStatus | null;

  let list = await getIncidents();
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

    const isDevice = isDeviceAuthenticated(request, body);
    const adminConfig = await getAdminConfig();

    const incidentType: IncidentType = VALID_TYPES.includes(body.type)
      ? body.type
      : 'dead_wildlife';
    const rawConfidence =
      typeof body.confidence === 'number' && Number.isFinite(body.confidence)
        ? Math.min(1, Math.max(0, body.confidence))
        : 0.91;
    const severity: IncidentSeverity = VALID_SEVERITIES.includes(body.severity)
      ? body.severity
      : incidentType === 'routine_snapshot'
      ? 'info'
      : 'critical';
    const pondZone: Incident['pondZone'] = VALID_ZONES.includes(body.pondZone)
      ? body.pondZone
      : 'central_pond';
    const imageUrl = sanitizeImageUrl(body.imageUrl || body.imageBase64);

    const newIncident: Incident = {
      id: `inc-${Date.now().toString().slice(-6)}-${Math.random().toString(36).substring(2, 5)}`,
      timestamp:
        typeof body.timestamp === 'string' && !Number.isNaN(Date.parse(body.timestamp))
          ? body.timestamp
          : new Date().toISOString(),
      trigger:
        body.trigger === 'hourly_timer' || body.trigger === 'manual_trigger'
          ? body.trigger
          : 'pir_motion',
      type: incidentType,
      title: typeof body.title === 'string' ? body.title : 'Edge AI Detection Triggered',
      description:
        typeof body.description === 'string'
          ? body.description
          : 'Raspberry Pi 4 detected anomaly at Tingley Beach.',
      species: typeof body.species === 'string' ? body.species : undefined,
      confidence: rawConfidence,
      status: incidentType === 'routine_snapshot' ? 'resolved' : 'unreviewed',
      severity,
      location: typeof body.location === 'string' ? body.location : 'Tingley Beach - Central Pond',
      pondZone,
      imageUrl,
      boundingBoxes: Array.isArray(body.boundingBoxes) ? body.boundingBoxes : [],
      servosTriggered:
        typeof body.servosTriggered === 'boolean'
          ? body.servosTriggered
          : incidentType !== 'routine_snapshot',
      servoAngle: incidentType !== 'routine_snapshot' ? 180 : 0,
      ledState:
        incidentType === 'routine_snapshot'
          ? { green: true, yellow: false, red: false }
          : { green: false, yellow: false, red: true },
      emailAlertSent: false,
      emailRecipient: adminConfig.emailRecipient,
      notes:
        typeof body.notes === 'string' ? body.notes : 'Ingested from Raspberry Pi 4 edge camera.',
    };

    const shouldSendEmail =
      adminConfig.emailAlertsEnabled &&
      body.sendEmail !== false &&
      incidentType !== 'routine_snapshot' &&
      EMAIL_REGEX.test(adminConfig.emailRecipient || '');

    if (shouldSendEmail) {
      try {
        const emailOutcome = await sendIncidentEmail({
          incident: newIncident,
          recipient: adminConfig.emailRecipient,
        });
        newIncident.emailAlertSent = emailOutcome.success;
      } catch (err) {
        console.error('Automatic incident email dispatch failed:', err);
      }
    }

    await addIncident(newIncident, { touchHeartbeat: isDevice });

    if (isDevice && imageUrl !== '/placeholder.svg') {
      await setLiveFrame({
        imageUrl,
        capturedAt: newIncident.timestamp,
        deviceId: typeof body.deviceId === 'string' && body.deviceId.trim() ? body.deviceId.trim() : 'tingley-pi4-01',
        source: 'pi_camera',
      });
    }

    await updateTelemetry(
      {
        cameraStatus: 'ready',
        pirSensorStatus: body.trigger === 'pir_motion' ? 'triggered' : 'idle',
        servoAngles: newIncident.servosTriggered ? [180, 180] : [0, 0],
        ledState: newIncident.ledState,
      },
      { touchHeartbeat: isDevice }
    );

    return NextResponse.json(
      {
        success: true,
        message: 'Incident ingested successfully',
        incident: newIncident,
      },
      { status: 201 }
    );
  } catch (error) {
    return NextResponse.json(
      {
        error: 'Failed to process incident payload',
        details: String(error),
      },
      { status: 500 }
    );
  }
}
