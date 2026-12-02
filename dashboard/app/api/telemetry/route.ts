import { NextRequest, NextResponse } from 'next/server';
import { getTelemetry, updateTelemetry } from '@/lib/store';
import { verifyDeviceOrAdmin } from '@/lib/auth';

export async function GET() {
  return NextResponse.json({
    success: true,
    telemetry: getTelemetry(),
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const authError = verifyDeviceOrAdmin(request, body);
    if (authError) {
      return authError;
    }

    const allowedUpdates: Record<string, unknown> = {};
    const stringFields = ['powerSource', 'wifiSsid'] as const;
    const numberFields = [
      'uptimeHours',
      'voltageV',
      'cpuTempC',
      'cpuUsagePct',
      'memoryUsageMb',
      'memoryTotalMb',
      'wifiSignalDbm',
    ] as const;

    if (typeof body.online === 'boolean') allowedUpdates.online = body.online;
    for (const field of stringFields) {
      if (typeof body[field] === 'string') allowedUpdates[field] = body[field];
    }
    for (const field of numberFields) {
      if (typeof body[field] === 'number' && Number.isFinite(body[field])) {
        allowedUpdates[field] = body[field];
      }
    }
    if (body.cameraStatus === 'ready' || body.cameraStatus === 'capturing' || body.cameraStatus === 'error') {
      allowedUpdates.cameraStatus = body.cameraStatus;
    }
    if (body.pirSensorStatus === 'idle' || body.pirSensorStatus === 'triggered') {
      allowedUpdates.pirSensorStatus = body.pirSensorStatus;
    }
    if (
      Array.isArray(body.servoAngles) &&
      body.servoAngles.length === 2 &&
      body.servoAngles.every((a: unknown) => typeof a === 'number' && Number.isFinite(a) && a >= 0 && a <= 180)
    ) {
      allowedUpdates.servoAngles = body.servoAngles as [number, number];
    }
    if (body.ledState && typeof body.ledState === 'object') {
      const { green, yellow, red } = body.ledState as Record<string, unknown>;
      if (typeof green === 'boolean' && typeof yellow === 'boolean' && typeof red === 'boolean') {
        allowedUpdates.ledState = { green, yellow, red };
      }
    }

    const updated = updateTelemetry(allowedUpdates);
    return NextResponse.json({
      success: true,
      telemetry: updated,
    });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to update telemetry', details: String(error) }, { status: 500 });
  }
}
