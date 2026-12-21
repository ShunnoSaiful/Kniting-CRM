// Form rules (zod). Each message is "labelKey|rule"; check() turns the first failure into a sentence in the current language.
// The server checks everything again, so these only give quick feedback before a request is sent.
import { z } from 'zod';

const text = (label) => z.string(`${label}|required`).trim().min(1, `${label}|required`);
const amount = (label = 'amount') => z.coerce.number(`${label}|positive`).positive(`${label}|positive`);
const date = (label = 'date') => z.string(`${label}|date`).regex(/^\d{4}-\d{2}-\d{2}$/, `${label}|date`);
const id = (label) => z.coerce.number(`${label}|required`).int(`${label}|required`).positive(`${label}|required`);

export const LoginSchema = z.object({ username: text('username'), password: text('password') });
export const PartySchema = z.object({ name_en: text('nameEn') });
export const BankSchema = z.object({ holder_name: text('bkHolder'), bank_name: text('bkBank'), account_no: text('bkAccNo') });
export const TxnSchema = z.object({ account_id: id('bkAccount'), kind: z.enum(['deposit', 'withdraw'], 'bkType|required'), amount: amount(), txn_date: date() });
export const CreditSchema = z.object({ party_id: id('party'), paid_on: date(), method: z.enum(['cash', 'account', 'cheque', 'lc'], 'crMethod|required'), amount: amount() });
export const ExpenseSchema = z.object({ entry_date: date(), amount: amount() });

// Returns null when the values are fine, otherwise a message such as "Amount: must be more than zero".
export function check(schema, values, t) {
  const r = schema.safeParse(values);
  if (r.success) return null;
  const [key, rule = 'required'] = String(r.error.issues[0].message).split('|');
  return `${t(key)}: ${t(`v_${rule}`)}`;
}
