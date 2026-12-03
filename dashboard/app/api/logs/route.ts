import { NextRequest, NextResponse } from 'next/server';
import { getDeviceLogs, addDeviceLogs, DeviceLogEntry } from '@/lib/store';
import { verifyAdminPassword, verifyDeviceKey } from '@/lib/auth';

export async function GET(request: NextRequest) {
  const authError = verifyAdminPassword(request);
  if (authError) {
    return authError;
  }

  const logs = await getDeviceLogs();
  return NextResponse.json({
    success: true,
    count: logs.length,
    logs,
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const authError = verifyDeviceKey(request, body);
    if (authError) {
      return authError;
    }

    const rawEntries = Array.isArray(body.entries) ? body.entries : [];
    const deviceId =
      typeof body.deviceId === 'string' && body.deviceId.trim()
        ? body.deviceId.trim()
        : 'tingley-pi4-01';

    const sanitized: DeviceLogEntry[] = rawEntries
      .slice(0, 50)
      .filter((e: unknown): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
      .map((e: Record<string, unknown>) => ({
        id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        timestamp:
          typeof e.timestamp === 'string' && !Number.isNaN(Date.parse(e.timestamp))
            ? e.timestamp
            : new Date().toISOString(),
        level: typeof e.level === 'string' ? e.level.slice(0, 16) : 'INFO',
        logger: typeof e.logger === 'string' ? e.logger.slice(0, 32) : 'TingleyDaemon',
        message: typeof e.message === 'string' ? e.message.slice(0, 500) : '',
        deviceId,
      }))
      .filter((e: DeviceLogEntry) => e.message.length > 0);

    if (sanitized.length === 0) {
      return NextResponse.json({ success: true, added: 0 });
    }

    await addDeviceLogs(sanitized.reverse());
    return NextResponse.json({ success: true, added: sanitized.length });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: 'Failed to store device logs', details: String(error) },
      { status: 500 }
    );
  }
}
