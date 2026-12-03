import { Resend } from 'resend';
import { Incident } from '@/types/incident';
import { escapeHtml } from './auth';

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface SendAlertEmailInput {
  incident?: Incident | null;
  recipient: string;
  customMessage?: unknown;
}

export interface SendAlertEmailResult {
  success: boolean;
  provider: 'resend' | 'simulated';
  deliveryId?: string;
  recipient: string;
  subject: string;
  error?: string;
}

export async function sendIncidentEmail({
  incident,
  recipient,
  customMessage,
}: SendAlertEmailInput): Promise<SendAlertEmailResult> {
  const targetEmail = recipient.trim();
  const safeTitle = escapeHtml(incident?.title || 'Incident Notification');
  const safeLocation = escapeHtml(incident?.location || 'Tingley Beach - Albuquerque, NM');
  const safeSpecies = escapeHtml(incident?.species);
  const safeCustomMessage = escapeHtml(customMessage);
  const safeDescription = escapeHtml(
    incident?.description || 'Automated detection triggered by edge camera unit.'
  );
  const safeIncidentType =
    incident?.type === 'dead_wildlife'
      ? 'Dead Wildlife / Carcass'
      : incident?.type === 'illegal_fishing'
      ? 'Illegal / Unauthorized Fishing'
      : 'Routine Snapshot';

  const subject = incident
    ? `🚨 [ALERT] Tingley Beach Sentinel: ${incident.title}`
    : '🚨 [TEST ALERT] Tingley Beach Camera Monitoring System';

  const htmlContent = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
      <div style="background-color: #dc2626; color: white; padding: 12px 16px; border-radius: 8px; font-weight: bold; font-size: 16px;">
        <span>🚨 TINGLEY BEACH CAMERA ALERT</span>
      </div>

      <h2 style="color: #0f172a; margin-top: 20px; margin-bottom: 8px;">${safeTitle}</h2>
      <p style="color: #64748b; font-size: 14px; margin-top: 0;">Captured at ${escapeHtml(
        new Date(incident?.timestamp || Date.now()).toLocaleString('en-US', {
          timeZone: 'America/Denver',
        })
      )} (MDT)</p>

      <div style="background-color: #f8fafc; border-left: 4px solid #ef4444; padding: 12px 16px; margin: 16px 0; border-radius: 4px;">
        <p style="margin: 0; color: #334155; font-size: 14px; line-height: 1.5;">
          <strong>Location:</strong> ${safeLocation}<br/>
          <strong>Incident Type:</strong> ${safeIncidentType}<br/>
          ${safeSpecies ? `<strong>Identified Species:</strong> ${safeSpecies}<br/>` : ''}
          <strong>AI Confidence:</strong> ${incident ? (incident.confidence * 100).toFixed(1) + '%' : '94.2%'}<br/>
          <strong>Trigger:</strong> ${incident?.trigger === 'pir_motion' ? 'PIR Motion Sensor Interrupt' : 'Hourly Scheduled Timer'}<br/>
          <strong>Physical Actuators:</strong> 2x Micro Servos Rotated 180° | Red Alert LED Active
        </p>
      </div>

      ${
        safeCustomMessage
          ? `<p style="color: #1e293b; background: #fef3c7; padding: 10px; border-radius: 6px;"><strong>Dispatcher Note:</strong> ${safeCustomMessage}</p>`
          : ''
      }

      <p style="color: #475569; font-size: 14px; line-height: 1.5;">${safeDescription}</p>

      <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #94a3b8; text-align: center;">
        <p>Tingley Beach Wildlife Sentinel • Raspberry Pi 4 Autonomous Unit • Albuquerque Open Space</p>
      </div>
    </div>
  `;

  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  if (!apiKey) {
    return {
      success: true,
      provider: 'simulated',
      recipient: targetEmail,
      subject,
    };
  }

  const resend = new Resend(apiKey);
  const emailResult = await resend.emails.send({
    from: (process.env.EMAIL_FROM || 'Tingley Sentinel <alerts@sandiapreprobotics.me>').trim(),
    to: [targetEmail],
    subject,
    html: htmlContent,
  });

  if (emailResult.error) {
    return {
      success: false,
      provider: 'resend',
      recipient: targetEmail,
      subject,
      error: emailResult.error.message || 'Resend API rejected email delivery',
    };
  }

  return {
    success: true,
    provider: 'resend',
    deliveryId: emailResult.data?.id,
    recipient: targetEmail,
    subject,
  };
}
