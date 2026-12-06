import { NextResponse } from 'next/server';

/** Protection anti-robot temporairement désactivée sur le parcours d’inscription. */
export async function POST() {
  return NextResponse.json(
    { error: 'Le contrôle anti-robot est temporairement désactivé.' },
    { status: 410 }
  );
}
