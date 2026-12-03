import { NextRequest, NextResponse } from 'next/server';
import {
  getLiveFrame,
  setLiveFrame,
  getTelemetry,
  updateTelemetry,
  sanitizeImageUrl,
} from '@/lib/store';
import { verifyDeviceOrAdmin, isDeviceAuthenticated } from '@/lib/auth';

export async function GET() {
  const [frame, telemetry] = await Promise.all([getLiveFrame(), getTelemetry()]);
  return NextResponse.json({
    success: true,
    frame,
    telemetry,
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const authError = verifyDeviceOrAdmin(request, body);
    if (authError) {
      return authError;
    }

    const rawFrame = body.imageUrl ?? body.imageBase64 ?? body.frameUrl;
    const sanitized = sanitizeImageUrl(rawFrame, 2_000_000);
    if (sanitized === '/placeholder.svg') {
      return NextResponse.json(
        { success: false, error: 'Valid imageUrl or imageBase64 frame payload is required' },
        { status: 400 }
      );
    }

    const isDevice = isDeviceAuthenticated(request, body);
    const frame = await setLiveFrame({
      imageUrl: sanitized,
      capturedAt:
        typeof body.capturedAt === 'string' && !Number.isNaN(Date.parse(body.capturedAt))
          ? body.capturedAt
          : new Date().toISOString(),
      deviceId: typeof body.deviceId === 'string' && body.deviceId.trim() ? body.deviceId.trim() : 'tingley-pi4-01',
      source:
        body.source === 'simulator' || body.source === 'manual_capture'
          ? body.source
          : 'pi_camera',
    });

    if (isDevice) {
      await updateTelemetry(
        {
          cameraStatus: 'ready',
          ...(typeof body.deviceId === 'string' && body.deviceId.trim()
            ? { deviceId: body.deviceId.trim() }
            : {}),
        },
        { touchHeartbeat: true }
      );
    }

    return NextResponse.json({
      success: true,
      frame: { ...frame, fresh: true },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: 'Failed to ingest live camera frame', details: String(error) },
      { status: 500 }
    );
  }
}
