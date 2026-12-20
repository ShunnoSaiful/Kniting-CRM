import { takaInWords as w } from './words.js';
const cases = [[12440, 'Twelve thousand Four hundred Forty taka only'], [0, 'Zero taka only'], [200795, 'Two lakh Seven hundred Ninety Five taka only'],
  [10000000, 'One crore taka only'], [119067.5, 'One lakh Nineteen thousand Sixty Seven taka and Fifty paisa only'], [100, 'One hundred taka only']];
let bad = 0;
for (const [n, e] of cases) if (w(n) !== e) { bad++; console.log('FAIL', n, '->', w(n), '| want', e); }
console.log(bad ? 'failed' : 'words ok');
import { takaInWordsBn as b } from './words.js';
const bc = [[12440, 'বারো হাজার চারশ চল্লিশ টাকা মাত্র'], [200795, 'দুই লক্ষ সাতশ পঁচানব্বই টাকা মাত্র'], [0, 'শূন্য টাকা মাত্র'],
  [10000000, 'এক কোটি টাকা মাত্র'], [119067.5, 'এক লক্ষ ঊনিশ হাজার সাতষট্টি টাকা এবং পঞ্চাশ পয়সা মাত্র'], [100, 'একশ টাকা মাত্র']];
let bad2 = 0;
for (const [n, e] of bc) if (b(n) !== e) { bad2++; console.log('FAIL bn', n, '->', b(n), '| want', e); }
console.log(bad2 ? 'bn failed' : 'bn words ok');
