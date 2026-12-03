import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';

function getEnvSecret(name: string): string {
  return (process.env[name] || '').trim();
}

function safeCompare(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function extractDeviceKey(request: NextRequest, body?: Record<string, unknown>): string {
  const raw =
    request.headers.get('x-api-key') ||
    (typeof body?.apiKey === 'string' ? body.apiKey : '');
  return raw.trim();
}

function extractAdminPassword(request: NextRequest, body?: Record<string, unknown>): string {
  const raw =
    request.headers.get('x-admin-password') ||
    (typeof body?.adminPassword === 'string' ? body.adminPassword : '');
  return raw.trim();
}

export function isDeviceAuthenticated(
  request: NextRequest,
  body?: Record<string, unknown>
): boolean {
  const expectedKey = getEnvSecret('DEVICE_API_KEY');
  const provided = extractDeviceKey(request, body);
  return Boolean(expectedKey && provided && safeCompare(provided, expectedKey));
}

export function verifyDeviceKey(
  request: NextRequest,
  body?: Record<string, unknown>
): NextResponse | null {
  const expectedKey = getEnvSecret('DEVICE_API_KEY');
  if (!expectedKey) {
    return NextResponse.json(
      { error: 'Server misconfiguration: DEVICE_API_KEY is not set' },
      { status: 500 }
    );
  }

  const provided = extractDeviceKey(request, body);
  if (!provided || !safeCompare(provided, expectedKey)) {
    return NextResponse.json({ error: 'Unauthorized device key' }, { status: 401 });
  }

  return null;
}

export function verifyAdminPassword(
  request: NextRequest,
  body?: Record<string, unknown>
): NextResponse | null {
  const expectedPassword = getEnvSecret('ADMIN_PASSWORD');
  if (!expectedPassword) {
    return NextResponse.json(
      { error: 'Server misconfiguration: ADMIN_PASSWORD is not set' },
      { status: 500 }
    );
  }

  const provided = extractAdminPassword(request, body);
  if (!provided || !safeCompare(provided, expectedPassword)) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized. Admin credentials required.' },
      { status: 403 }
    );
  }

  return null;
}

export function verifyDeviceOrAdmin(
  request: NextRequest,
  body?: Record<string, unknown>
): NextResponse | null {
  const expectedDeviceKey = getEnvSecret('DEVICE_API_KEY');
  const expectedAdminPwd = getEnvSecret('ADMIN_PASSWORD');

  if (!expectedDeviceKey && !expectedAdminPwd) {
    return NextResponse.json(
      { error: 'Server misconfiguration: No authentication secret configured' },
      { status: 500 }
    );
  }

  if (isDeviceAuthenticated(request, body)) {
    return null;
  }

  const adminPwd = extractAdminPassword(request, body);
  if (expectedAdminPwd && adminPwd && safeCompare(adminPwd, expectedAdminPwd)) {
    return null;
  }

  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
}

export function isValidAdminPassword(candidate: unknown): boolean {
  const expectedPassword = getEnvSecret('ADMIN_PASSWORD');
  if (!expectedPassword || typeof candidate !== 'string') {
    return false;
  }
  const trimmed = candidate.trim();
  if (!trimmed) {
    return false;
  }
  return safeCompare(trimmed, expectedPassword);
}

export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
