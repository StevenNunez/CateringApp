/** Reglas de los datos de pago (los carga el admin en Panel → Pagos). */
export const ACCOUNT_TYPES = ['Cuenta corriente', 'Cuenta vista / CuentaRUT', 'Cuenta de ahorro'];

const filled = (v) => Boolean(String(v || '').trim());

/** Hay algún dato bancario: se le muestra al cliente (mejor algo que nada). */
export const hasBankData = (s) =>
  ['bankName', 'accountType', 'accountNumber', 'holderName', 'holderRut'].some((k) => filled(s?.[k]));

/** Datos completos para transferir: banco, número de cuenta, titular y RUT. */
export const bankDataComplete = (s) => ['bankName', 'accountNumber', 'holderName', 'holderRut'].every((k) => filled(s?.[k]));

/** Lo que falta para que los clientes puedan pagar (vacío = todo listo). */
export function paymentSetupIssues(s) {
  if (!s) return [];
  if (s.mercadopagoEnabled && bankDataComplete(s)) return [];
  const issues = [];
  if (!bankDataComplete(s)) {
    const missing = [
      ['bankName', 'banco'],
      ['accountNumber', 'número de cuenta'],
      ['holderName', 'titular'],
      ['holderRut', 'RUT'],
    ]
      .filter(([k]) => !filled(s[k]))
      .map(([, label]) => label);
    issues.push(`Transferencia: falta ${missing.join(', ')}.`);
  }
  if (!s.mercadopagoEnabled) issues.push('Mercado Pago: no está activado.');
  return issues;
}

/** El cliente tiene al menos una forma de pagar. */
export const canCustomersPay = (s) => Boolean(s?.mercadopagoEnabled) || bankDataComplete(s);
