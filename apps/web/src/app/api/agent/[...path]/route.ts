import { NextRequest, NextResponse } from 'next/server';

const AGENT_URL = (process.env.AGENT_SERVER_URL || '').replace(/\/$/, '');
const AGENT_SECRET = process.env.AGENT_API_SECRET || '';

async function forward(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  if (!AGENT_URL) {
    return NextResponse.json(
      { error: 'AGENT_SERVER_URL is not configured on Vercel yet.', demo: true },
      { status: 503 },
    );
  }

  const targetUrl = `${AGENT_URL}/api/${path.map(encodeURIComponent).join('/')}`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (AGENT_SECRET) {
    headers.Authorization = `Bearer ${AGENT_SECRET}`;
  }

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const body = hasBody ? await req.text() : undefined;

  try {
    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers,
      body,
      cache: 'no-store',
    });
    const text = await upstream.text();
    return new NextResponse(text, {
      status: upstream.status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  } catch (err) {
    return NextResponse.json(
      { error: `Could not reach Second Born agent: ${(err as Error).message}` },
      { status: 502 },
    );
  }
}

export const GET = forward;
export const POST = forward;
export const DELETE = forward;
