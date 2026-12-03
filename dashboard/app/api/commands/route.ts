import { NextRequest, NextResponse } from 'next/server';
import { consumePendingDeviceCommands } from '@/lib/store';
import { verifyDeviceKey } from '@/lib/auth';

export async function GET(request: NextRequest) {
  const authError = verifyDeviceKey(request);
  if (authError) {
    return authError;
  }

  const commands = await consumePendingDeviceCommands();

  return NextResponse.json({
    success: true,
    count: commands.length,
    commands,
  });
}
