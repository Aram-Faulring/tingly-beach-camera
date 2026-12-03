import { NextRequest, NextResponse } from 'next/server';
import {
  getTelemetry,
  updateTelemetry,
  setLiveFrame,
  sanitizeImageUrl,
} from '@/lib/store';
import { verifyDeviceOrAdmin, isDeviceAuthenticated } from '@/lib/auth';

export async function GET() {
  return NextResponse.json({
    success: true,
    telemetry: await getTelemetry(),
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
    const allowedUpdates: Record<string, unknown> = {};
    const stringFields = ['deviceId', 'name', 'powerSource', 'wifiSsid'] as const;
    const numberFields = [
      'uptimeHours',
      'voltageV',
      'cpuTempC',
      'cpuUsagePct',
      'memoryUsageMb',
      'memoryTotalMb',
      'wifiSignalDbm',
    ] as const;

    if (typeof body.online === 'boolean' && isDevice) {
      allowedUpdates.online = body.online;
    }
    if (typeof body.isSimulator === 'boolean') {
      allowedUpdates.isSimulator = body.isSimulator;
    }
    for (const field of stringFields) {
      if (typeof body[field] === 'string' && body[field].trim()) {
        allowedUpdates[field] = body[field].trim();
      }
    }
    for (const field of numberFields) {
      if (typeof body[field] === 'number' && Number.isFinite(body[field])) {
        allowedUpdates[field] = body[field];
      }
    }
    if (
      body.cameraStatus === 'ready' ||
      body.cameraStatus === 'capturing' ||
      body.cameraStatus === 'error' ||
      body.cameraStatus === 'offline'
    ) {
      allowedUpdates.cameraStatus = body.cameraStatus;
    }
    if (body.pirSensorStatus === 'idle' || body.pirSensorStatus === 'triggered') {
      allowedUpdates.pirSensorStatus = body.pirSensorStatus;
    }
    if (
      Array.isArray(body.servoAngles) &&
      body.servoAngles.length === 2 &&
      body.servoAngles.every(
        (a: unknown) => typeof a === 'number' && Number.isFinite(a) && a >= 0 && a <= 180
      )
    ) {
      allowedUpdates.servoAngles = body.servoAngles as [number, number];
    }
    if (body.ledState && typeof body.ledState === 'object') {
      const { green, yellow, red } = body.ledState as Record<string, unknown>;
      if (typeof green === 'boolean' && typeof yellow === 'boolean' && typeof red === 'boolean') {
        allowedUpdates.ledState = { green, yellow, red };
      }
    }

    const updated = await updateTelemetry(allowedUpdates, { touchHeartbeat: isDevice });

    if (body.frameUrl || body.imageBase64) {
      const sanitizedFrame = sanitizeImageUrl(body.frameUrl || body.imageBase64, 2_000_000);
      if (sanitizedFrame !== '/placeholder.svg') {
        await setLiveFrame({
          imageUrl: sanitizedFrame,
          capturedAt: new Date().toISOString(),
          deviceId: updated.deviceId,
          source: body.isSimulator ? 'simulator' : 'pi_camera',
        });
      }
    }

    return NextResponse.json({
      success: true,
      telemetry: updated,
    });
  } catch (error) {
    return NextResponse.json(
      { error: 'Failed to update telemetry', details: String(error) },
      { status: 500 }
    );
  }
}
