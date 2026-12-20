// Amount in words for bills and vouchers, in the Bangladeshi system (thousand, lakh, crore), as on the client's forms:
// 12440 -> "Twelve thousand Four hundred Forty taka only". Paisa are written as "and Fifty paisa".
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen',
  'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function below100(n) { return n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : ''); }
function below1000(n) {
  const h = Math.floor(n / 100), r = n % 100;
  return [h ? ONES[h] + ' hundred' : '', r ? below100(r) : ''].filter(Boolean).join(' ');
}
function integerWords(n) {
  if (n === 0) return 'Zero';
  const parts = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thousand = Math.floor(n / 1e3); n %= 1e3;
  if (crore) parts.push(integerWords(crore) + ' crore');
  if (lakh) parts.push(below100(lakh) + ' lakh');
  if (thousand) parts.push(below100(thousand) + ' thousand');
  if (n) parts.push(below1000(n));
  return parts.join(' ');
}

export function takaInWords(amount) {
  const cents = Math.round(Number(amount) * 100);
  if (!Number.isFinite(cents) || cents < 0) return '';
  const taka = Math.floor(cents / 100), paisa = cents % 100;
  let out = integerWords(taka) + ' taka';
  if (paisa) out += ' and ' + below100(paisa) + ' paisa';
  return out + ' only';
}

// Bangla version: 12440 -> "বারো হাজার চারশ চল্লিশ টাকা মাত্র". Bangla number names 1 to 99 are all different words,
// so they are listed in full. Have a Bangla reader check this list once.
const BN = ('শূন্য এক দুই তিন চার পাঁচ ছয় সাত আট নয় দশ এগারো বারো তেরো চৌদ্দ পনেরো ষোল সতেরো আঠারো ঊনিশ ' +
  'বিশ একুশ বাইশ তেইশ চব্বিশ পঁচিশ ছাব্বিশ সাতাশ আটাশ ঊনত্রিশ ত্রিশ একত্রিশ বত্রিশ তেত্রিশ চৌত্রিশ পঁয়ত্রিশ ছত্রিশ সাঁইত্রিশ আটত্রিশ ঊনচল্লিশ ' +
  'চল্লিশ একচল্লিশ বিয়াল্লিশ তেতাল্লিশ চুয়াল্লিশ পঁয়তাল্লিশ ছেচল্লিশ সাতচল্লিশ আটচল্লিশ ঊনপঞ্চাশ ' +
  'পঞ্চাশ একান্ন বাহান্ন তিপ্পান্ন চুয়ান্ন পঞ্চান্ন ছাপ্পান্ন সাতান্ন আটান্ন ঊনষাট ' +
  'ষাট একষট্টি বাষট্টি তেষট্টি চৌষট্টি পঁয়ষট্টি ছেষট্টি সাতষট্টি আটষট্টি ঊনসত্তর ' +
  'সত্তর একাত্তর বাহাত্তর তিয়াত্তর চুয়াত্তর পঁচাত্তর ছিয়াত্তর সাতাত্তর আটাত্তর ঊনআশি ' +
  'আশি একাশি বিরাশি তিরাশি চুরাশি পঁচাশি ছিয়াশি সাতাশি অষ্টাশি ঊননব্বই ' +
  'নব্বই একানব্বই বিরানব্বই তিরানব্বই চুরানব্বই পঁচানব্বই ছিয়ানব্বই সাতানব্বই আটানব্বই নিরানব্বই').split(' ');
const BN_HUNDRED = ['', 'একশ', 'দুইশ', 'তিনশ', 'চারশ', 'পাঁচশ', 'ছয়শ', 'সাতশ', 'আটশ', 'নয়শ'];

function bnBelow1000(n) {
  const h = Math.floor(n / 100), r = n % 100;
  return [BN_HUNDRED[h], r ? BN[r] : ''].filter(Boolean).join(' ');
}
function bnInteger(n) {
  if (n === 0) return BN[0];
  const parts = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thousand = Math.floor(n / 1e3); n %= 1e3;
  if (crore) parts.push(bnInteger(crore) + ' কোটি');
  if (lakh) parts.push(BN[lakh] + ' লক্ষ');
  if (thousand) parts.push(BN[thousand] + ' হাজার');
  if (n) parts.push(bnBelow1000(n));
  return parts.join(' ');
}

export function takaInWordsBn(amount) {
  const cents = Math.round(Number(amount) * 100);
  if (!Number.isFinite(cents) || cents < 0) return '';
  const taka = Math.floor(cents / 100), paisa = cents % 100;
  return bnInteger(taka) + ' টাকা' + (paisa ? ' এবং ' + BN[paisa] + ' পয়সা' : '') + ' মাত্র';
}

// In the language the user has chosen.
export const amountInWords = (amount, lang) => (lang === 'bn' ? takaInWordsBn(amount) : takaInWords(amount));
