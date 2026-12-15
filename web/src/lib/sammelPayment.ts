import type { SammelPaymentSummary, SammelStatus } from '../../../api/lib/sammelbestellung-model';
import type { StatusTone } from './status';

interface PaymentLabel {
  label: string;
  tone: StatusTone;
}

/** The same payment state always gets the same text and warning, even if a reference exists. */
export function paymentSummary(
  payment: Pick<SammelPaymentSummary, 'state' | 'requestSentAt'> | null | undefined
): PaymentLabel {
  if (!payment) return { label: 'Noch kein CampFlow-Beitrag angelegt', tone: 'neutral' };
  switch (payment.state) {
    case 'attempted':
    case 'uncertain':
      return { label: 'Ergebnis unklar. Bitte in CampFlow prüfen.', tone: 'warning' };
    case 'prepared':
      return { label: 'CampFlow-Beitrag vorbereitet', tone: 'neutral' };
    case 'created':
      return payment.requestSentAt
        ? { label: 'CampFlow-Beitrag angelegt. Versand manuell bestätigt.', tone: 'success' }
        : { label: 'CampFlow-Beitrag angelegt. Versand noch nicht bestätigt.', tone: 'warning' };
  }
}

/**
 * Status, payment and delivery of an order as one label, e.g. „Bestellt · Unbezahlt · Nicht
 * ausgeliefert“. It is green only when the order has arrived, is paid and was handed out.
 */
export function orderStateLabel(order: {
  status: SammelStatus;
  paid: boolean;
  delivered: boolean;
}): PaymentLabel {
  const parts = [
    order.status,
    order.paid ? 'Bezahlt' : 'Unbezahlt',
    order.delivered ? 'Ausgeliefert' : 'Nicht ausgeliefert',
  ];
  const done = order.status === 'Eingetroffen' && order.paid && order.delivered;
  return { label: parts.join(' · '), tone: done ? 'success' : 'neutral' };
}
