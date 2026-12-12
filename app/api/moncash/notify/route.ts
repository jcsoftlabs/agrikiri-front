const DEFAULT_API_URL = 'https://agrikiri-backend-production.up.railway.app/api';

// Paiements Exapay : MonCash envoie leurs alertes ici (URL fixée dans le portail MonCash),
// on les relaie vers Exapay. Sans EXAPAY_NOTIFY_URL, tout part au backend AGRIKIRI comme avant.
const EXAPAY_NOTIFY_URL = process.env.EXAPAY_NOTIFY_URL || '';
const EXAPAY_RELAY_SECRET = process.env.EXAPAY_RELAY_SECRET || '';

const EXAPAY_REFERENCE = /GW-[2-9A-HJ-NP-Z]{10}/;
const AGRIKIRI_REFERENCE = /AGRO-[A-Z0-9]+/;

type Target = 'agrikiri' | 'exapay';

function getBackendNotifyUrl() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || DEFAULT_API_URL;
  return `${apiUrl.replace(/\/+$/, '').replace(/\/api$/, '')}/api/moncash/notify`;
}

function safeDecode(value: string) {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

/** Les références sont cherchées dans la query et le corps : AGRO-… pour AGRIKIRI, GW-… pour Exapay. */
function resolveTargets(search: string, body: string): Target[] {
  if (!EXAPAY_NOTIFY_URL) return ['agrikiri'];

  const haystack = `${safeDecode(search)} ${safeDecode(body)}`;
  if (EXAPAY_REFERENCE.test(haystack)) return ['exapay'];
  if (AGRIKIRI_REFERENCE.test(haystack)) return ['agrikiri'];

  // Référence absente (transactionId seul) : les deux vérifient auprès de MonCash et ignorent ce qui ne les concerne pas.
  return ['agrikiri', 'exapay'];
}

async function forwardTo(target: Target, request: Request, search: string, body: string | undefined) {
  const targetUrl = new URL(target === 'exapay' ? EXAPAY_NOTIFY_URL : getBackendNotifyUrl());
  targetUrl.search = search;

  const headers = new Headers();
  const contentType = request.headers.get('content-type');
  if (contentType) headers.set('content-type', contentType);
  headers.set('x-forwarded-from', 'agrikiri-vercel-moncash-proxy');
  if (target === 'exapay' && EXAPAY_RELAY_SECRET) headers.set('x-exapay-relay-secret', EXAPAY_RELAY_SECRET);

  return fetch(targetUrl.toString(), {
    method: request.method,
    headers,
    body,
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  });
}

async function relay(request: Request) {
  const search = new URL(request.url).search;
  const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.text();
  const targets = resolveTargets(search, body ?? '');

  const results = await Promise.allSettled(targets.map((target) => forwardTo(target, request, search, body)));

  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      console.error(`[moncash-relay] échec du relais vers ${targets[index]}`, result.reason);
    }
  });

  // La réponse renvoyée à MonCash est celle d'AGRIKIRI quand AGRIKIRI est concerné, sinon celle d'Exapay.
  const agrikiriIndex = targets.indexOf('agrikiri');
  const primary = results[agrikiriIndex >= 0 ? agrikiriIndex : 0];

  if (primary.status === 'rejected') {
    return Response.json({ received: false }, { status: 502 });
  }

  return new Response(await primary.value.text(), {
    status: primary.value.status,
    headers: {
      'content-type': primary.value.headers.get('content-type') || 'application/json; charset=utf-8',
    },
  });
}

export async function GET(request: Request) {
  return relay(request);
}

export async function POST(request: Request) {
  return relay(request);
}
