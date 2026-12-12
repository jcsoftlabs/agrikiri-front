'use client';

import { useEffect } from 'react';
import { getPendingPaymentSession } from '@/lib/payment-session';

/**
 * Return URL MonCash (fixée dans le portail MonCash) : https://agrikiri.com/payment-result
 *
 * Elle reçoit les clients d'AGRIKIRI et ceux des marchands Exapay. On aiguille :
 * - référence GW-… dans l'URL → Exapay
 * - référence AGRO-… ou paiement AGRIKIRI récent dans ce navigateur → /payment/return (inchangé)
 * - sinon → Exapay, qui identifie le paiement auprès de MonCash et renvoie ici
 *   (/payment/return?…&exapay_checked=1) si ce n'est pas un paiement Exapay.
 *
 * Sans NEXT_PUBLIC_EXAPAY_RETURN_URL, tout part vers /payment/return comme avant.
 */
const EXAPAY_RETURN_URL = process.env.NEXT_PUBLIC_EXAPAY_RETURN_URL || '';
const EXAPAY_REFERENCE = /GW-[2-9A-HJ-NP-Z]{10}/;
const AGRIKIRI_REFERENCE = /AGRO-[A-Z0-9]+/;
const RECENT_SESSION_MS = 2 * 60 * 60 * 1000;

function hasRecentAgrikiriCheckout(): boolean {
  const session = getPendingPaymentSession();
  if (!session) return false;
  const createdAt = Date.parse(session.createdAt);
  return Number.isFinite(createdAt) && Date.now() - createdAt < RECENT_SESSION_MS;
}

function safeDecode(value: string) {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

function resolveDestination(search: string): string {
  const agrikiriReturn = `/payment/return${search}`;
  if (!EXAPAY_RETURN_URL) return agrikiriReturn;

  const decoded = safeDecode(search);
  if (EXAPAY_REFERENCE.test(decoded)) return `${EXAPAY_RETURN_URL}${search}`;
  if (AGRIKIRI_REFERENCE.test(decoded) || hasRecentAgrikiriCheckout()) return agrikiriReturn;

  return `${EXAPAY_RETURN_URL}${search}`;
}

export default function PaymentResultPage() {
  useEffect(() => {
    window.location.replace(resolveDestination(window.location.search));
  }, []);

  return (
    <div className="min-h-screen bg-agri-cream flex items-center justify-center p-6">
      <div className="text-center">
        <div className="w-12 h-12 border-4 border-agri-green-600 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
        <p className="text-sm text-gray-500">Vérification du paiement…</p>
      </div>
    </div>
  );
}
