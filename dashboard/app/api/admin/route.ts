import { NextRequest, NextResponse } from 'next/server';
import {
  getAdminConfig,
  updateAdminConfig,
  deleteIncident,
  resetIncidents,
  getTelemetry,
  updateTelemetry,
  queueDeviceCommand,
} from '@/lib/store';
import { verifyAdminPassword, isValidAdminPassword } from '@/lib/auth';

export async function GET(request: NextRequest) {
  const authError = verifyAdminPassword(request);
  if (authError) {
    return authError;
  }

  const [config, telemetry] = await Promise.all([getAdminConfig(), getTelemetry()]);
  return NextResponse.json({
    success: true,
    config,
    telemetry,
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { action, password } = body;

    if (action === 'auth') {
      if (!(process.env.ADMIN_PASSWORD || '').trim()) {
        return NextResponse.json(
          {
            success: false,
            authenticated: false,
            error: 'Server misconfiguration: ADMIN_PASSWORD is not configured',
          },
          { status: 500 }
        );
      }
      if (isValidAdminPassword(password)) {
        const [config, telemetry] = await Promise.all([getAdminConfig(), getTelemetry()]);
        return NextResponse.json({
          success: true,
          authenticated: true,
          config,
          telemetry,
        });
      }
      return NextResponse.json(
        {
          success: false,
          authenticated: false,
          error: 'Incorrect admin password',
        },
        { status: 401 }
      );
    }

    const authError = verifyAdminPassword(request, body);
    if (authError) {
      return authError;
    }

    if (action === 'update_config') {
      const { emailRecipient, emailAlertsEnabled, minConfidenceThreshold } = body;
      if (
        typeof emailRecipient === 'string' &&
        emailRecipient.trim() !== '' &&
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRecipient.trim())
      ) {
        return NextResponse.json(
          { success: false, error: 'Invalid emailRecipient format' },
          { status: 400 }
        );
      }
      const clampedThreshold =
        typeof minConfidenceThreshold === 'number' && Number.isFinite(minConfidenceThreshold)
          ? Math.min(1, Math.max(0, minConfidenceThreshold))
          : undefined;
      const updated = await updateAdminConfig({
        ...(typeof emailRecipient === 'string' ? { emailRecipient: emailRecipient.trim() } : {}),
        ...(typeof emailAlertsEnabled === 'boolean' ? { emailAlertsEnabled } : {}),
        ...(clampedThreshold !== undefined ? { minConfidenceThreshold: clampedThreshold } : {}),
      });

      return NextResponse.json({
        success: true,
        message: 'Admin settings saved successfully',
        config: updated,
      });
    }

    if (action === 'actuator') {
      const { command, angle, ledColor } = body;
      if (
        command !== 'reset_servos' &&
        command !== 'deploy_servos' &&
        command !== 'set_leds' &&
        command !== 'capture_now'
      ) {
        return NextResponse.json(
          { success: false, error: 'Invalid actuator command' },
          { status: 400 }
        );
      }
      if (
        angle !== undefined &&
        (typeof angle !== 'number' || !Number.isFinite(angle) || angle < 0 || angle > 180)
      ) {
        return NextResponse.json(
          { success: false, error: 'Angle must be a number between 0 and 180' },
          { status: 400 }
        );
      }
      if (
        ledColor !== undefined &&
        ledColor !== 'green' &&
        ledColor !== 'yellow' &&
        ledColor !== 'red'
      ) {
        return NextResponse.json({ success: false, error: 'Invalid ledColor' }, { status: 400 });
      }

      const cmd = await queueDeviceCommand(command, { angle, ledColor });

      // Best-effort mirror to legacy cloud queue if reachable (non-blocking for Redis /api/commands)
      try {
        await fetch('https://api.restful-api.dev/objects/ff808181a09d98f701a1f6f5bf537d79', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(2500),
          body: JSON.stringify({
            name: 'tingley_command_queue',
            data: {
              command,
              angle: angle ?? (command === 'reset_servos' ? 0 : 180),
              ledColor: ledColor ?? (command === 'reset_servos' ? 'green' : 'red'),
              timestamp: Date.now(),
            },
          }),
        });
      } catch {
        // Ignore legacy public queue errors; /api/commands in Redis is primary
      }

      let telemetry = await getTelemetry();
      if (command === 'reset_servos') {
        telemetry = await updateTelemetry({
          servoAngles: [0, 0],
          ledState: { green: true, yellow: false, red: false },
        });
      } else if (command === 'deploy_servos') {
        telemetry = await updateTelemetry({
          servoAngles: [180, 180],
          ledState: { green: false, yellow: false, red: true },
        });
      } else if (command === 'set_leds') {
        telemetry = await updateTelemetry({
          ledState: {
            green: ledColor === 'green',
            yellow: ledColor === 'yellow',
            red: ledColor === 'red',
          },
        });
      }

      return NextResponse.json({
        success: true,
        message: `Command '${command}' queued for edge unit`,
        command: cmd,
        telemetry,
      });
    }

    if (action === 'delete_incident') {
      const { id } = body;
      if (typeof id !== 'string' || !id) {
        return NextResponse.json({ success: false, error: 'Incident id is required' }, { status: 400 });
      }
      const deleted = await deleteIncident(id);
      return NextResponse.json({
        success: deleted,
        message: deleted ? `Incident ${id} deleted` : 'Incident not found',
      });
    }

    if (action === 'reset_incidents') {
      const { incidents, telemetry } = await resetIncidents();
      return NextResponse.json({
        success: true,
        message: 'Incidents restored to baseline',
        count: incidents.length,
        incidents,
        telemetry,
      });
    }

    return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: 'Admin operation failed',
        details: String(error),
      },
      { status: 500 }
    );
  }
}
