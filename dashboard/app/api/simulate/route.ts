import { NextRequest, NextResponse } from 'next/server';
import { addIncident, updateTelemetry, resetIncidents, getTelemetry } from '@/lib/store';
import { createSimulatedIncident, SIMULATION_SCENARIOS } from '@/lib/simulation-engine';
import { verifyAdminPassword } from '@/lib/auth';

export async function GET() {
  return NextResponse.json({
    success: true,
    scenarios: Object.values(SIMULATION_SCENARIOS),
    telemetry: await getTelemetry(),
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const authError = verifyAdminPassword(request, body);
    if (authError) {
      return authError;
    }
    const scenario = body.scenario || 'dead_duck';

    if (scenario === 'actuate_servos') {
      const rawAngle = typeof body.angle === 'number' && Number.isFinite(body.angle) ? body.angle : 180;
      const angle = Math.min(180, Math.max(0, rawAngle));
      const updated = await updateTelemetry({
        servoAngles: [angle, angle],
        ledState:
          angle === 0
            ? { green: true, yellow: false, red: false }
            : { green: false, yellow: false, red: true },
      });
      return NextResponse.json({
        success: true,
        message: `Servos actuated to ${angle}°`,
        telemetry: updated,
      });
    }

    if (scenario === 'set_leds') {
      const ledColor = body.ledColor || 'green';
      const updated = await updateTelemetry({
        ledState: {
          green: ledColor === 'green',
          yellow: ledColor === 'yellow',
          red: ledColor === 'red',
        },
      });
      return NextResponse.json({
        success: true,
        message: `Traffic LEDs set to ${ledColor}`,
        telemetry: updated,
      });
    }

    if (scenario === 'trigger_pir') {
      const updated = await updateTelemetry({
        pirSensorStatus: 'triggered',
      });
      return NextResponse.json({
        success: true,
        message: 'PIR motion sensor interrupt triggered',
        telemetry: updated,
      });
    }

    if (scenario === 'reset') {
      const { incidents, telemetry } = await resetIncidents();
      return NextResponse.json({
        success: true,
        message: 'Simulation reset to baseline state',
        incidents,
        telemetry,
      });
    }

    const newIncident = createSimulatedIncident(scenario);
    await addIncident(newIncident);

    await updateTelemetry({
      pirSensorStatus: newIncident.trigger === 'pir_motion' ? 'triggered' : 'idle',
      servoAngles: newIncident.servosTriggered ? [180, 180] : [0, 0],
      ledState: newIncident.ledState,
    });

    return NextResponse.json(
      {
        success: true,
        message: `Scenario '${scenario}' simulated successfully`,
        incident: newIncident,
      },
      { status: 201 }
    );
  } catch (error) {
    return NextResponse.json(
      { error: 'Failed to simulate scenario', details: String(error) },
      { status: 500 }
    );
  }
}
