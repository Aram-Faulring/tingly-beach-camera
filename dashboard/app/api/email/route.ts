import { NextRequest, NextResponse } from 'next/server';
import { getIncidentById, updateIncident, getAdminConfig } from '@/lib/store';
import { verifyAdminPassword } from '@/lib/auth';
import { sendIncidentEmail, EMAIL_REGEX } from '@/lib/email';

export async function GET(request: NextRequest) {
  const authError = verifyAdminPassword(request);
  if (authError) {
    return authError;
  }

  const config = await getAdminConfig();
  return NextResponse.json({
    emailRecipient: config.emailRecipient,
    emailAlertsEnabled: config.emailAlertsEnabled,
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const authError = verifyAdminPassword(request, body);
    if (authError) {
      return authError;
    }

    const { incidentId, recipient, customMessage } = body;

    const config = await getAdminConfig();
    const incident = incidentId ? await getIncidentById(incidentId) : null;
    const targetEmail =
      (typeof recipient === 'string' && recipient.trim()) ||
      config.emailRecipient ||
      (process.env.ALERT_EMAIL_RECIPIENT || '').trim() ||
      '';

    if (!targetEmail || !EMAIL_REGEX.test(targetEmail)) {
      return NextResponse.json(
        { success: false, error: 'A valid recipient email address is required.' },
        { status: 400 }
      );
    }

    if (!config.emailAlertsEnabled && !recipient) {
      return NextResponse.json(
        {
          success: false,
          error: 'Automated email alerts are currently disabled in Admin settings.',
          message: 'Automated email alerts are currently disabled in Admin settings.',
        },
        { status: 400 }
      );
    }

    const result = await sendIncidentEmail({
      incident,
      recipient: targetEmail,
      customMessage,
    });

    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          error: result.error || 'Email delivery failed',
        },
        { status: 502 }
      );
    }

    if (incidentId) {
      await updateIncident(incidentId, {
        emailAlertSent: true,
        emailRecipient: targetEmail,
      });
    }

    return NextResponse.json({
      success: true,
      provider: result.provider,
      deliveryId: result.deliveryId,
      message:
        result.provider === 'resend'
          ? `Email sent via Resend to ${targetEmail}`
          : `Email simulated to ${targetEmail} (RESEND_API_KEY not configured)`,
      recipient: result.recipient,
      subject: result.subject,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to send alert email',
        details: String(error),
      },
      { status: 500 }
    );
  }
}
