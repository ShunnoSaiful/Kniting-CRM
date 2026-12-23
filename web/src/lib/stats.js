export const todayDhaka = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
export const sumBy = (rows, f) => rows.reduce((a, r) => a + (Number(f(r)) || 0), 0);
export const fmt = (n, max = 3) => Number(n).toLocaleString('en-US', { maximumFractionDigits: max });
