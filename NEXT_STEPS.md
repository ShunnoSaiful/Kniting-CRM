# Yarn and Fabrics Management System: where the work stands

Saved 2026-12-17 at the user's request, so work can resume after the usage limit resets.

## Context
- Project: bilingual (Bangla and English) web app for a knitting and fabrics factory (Saiful Islam, Asia/Dhaka).
- Scope doc (Claude Docs project id 4fb68559-3795-49a0-9fcd-8089ad901383), three tabs: scope, Data model, Phase 0 and 1 plan.
  The Phase 1 task list (1.1 to 1.16) is in the plan tab. Read the Decisions table in the scope tab before coding.
- Key decisions: Job ID unique and immutable; Challan `CN-YYMM###` and Bill `YYMM###` restart monthly, month from
  entry time in Asia/Dhaka, three digits widening past 999; only an Admin edits or deletes (soft delete, audited);
  Admin sets per-user, per-module view/create/see-money ticks; Store, Accounts, Production are labels only.
- Stack (Phase 0 default): Node 22, Express, PostgreSQL 16 (pg), bcryptjs, jsonwebtoken. Front end not started.
- Salary: attendance entered by hand first; ZKTeco thumb print import is a later add-on. Not part of Phase 1.

## Done (Phase 1 back end: tasks 1.1, 1.2, 1.5, 1.6, 1.7, 1.11, 1.12 in the plan, API only)
- Migration 001, numbering, audit, sign-in, permissions, user creation with label defaults, Party master API
  (search in English and Bangla with typo tolerance, similar-name warning, opening balances, Admin-only edit and
  delete, soft delete, edit history). `npm test`: 11 tests pass (50 parallel numbers, month boundary in Dhaka,
  Job ID rollover, rollback leaves no audit row, permissions, Party).
- `npm start` runs migrations, seeds an Admin (ADMIN_PASSWORD or a printed random password) and serves on PORT 3000.

## Front end (web/, React + Vite) started
- Done: sign-in, sidebar built from each user's permissions (menu order follows Part 1), Bangla/English switch with
  Noto Sans Bengali, translation layer (`web/src/i18n.jsx`), English digits and Bangladeshi grouping for money,
  Party screen (search, add with similar-name warning, Admin edit and delete, View with struck-through old values and
  print showing latest values only). Run: `node src/server.js` (port 3000) and `cd web && npx vite` (port 5173).
- Language choice is kept in the browser only; saving it to app_user.language needs a small API call.
- The Noto font loads from Google Fonts, which this workspace blocks; the page falls back to system fonts here.

## Users and password reset (done)
- Users page for the Admin (add, edit, label defaults, per-module ticks, deactivate, temporary password), email reset link
  (migration 002, `src/users.js`, `src/mailer.js`), one Admin only. 14 tests pass.
- Needs a decision: email service. Set `SMTP_URL` and `MAIL_FROM`; without them the reset link is printed in the server log.
  Also set `PUBLIC_URL` to the address users open, so the emailed link points to the right place.

## Shared parts and print (done)
- `web/src/components` (Modal, DataTable, Field, PrintSheet) and `hooks.js` (useList). Fonts are self-hosted from
  @fontsource, so they work offline and print. `PrintSheet` is a plain A4 layout with placeholder company details;
  `/print_sample` (Admin) shows a sample challan. Rendered to PDF: Bangla conjuncts look right on screen and fonts embed.
  Still to do: print it on paper and have a Bangla reader check (plan 0.3), then match the client's real slips (0.4).
- A bug found and fixed: blank opening balances from the form now mean zero.

## Client documents received (17 Dec)
- Three client files: Delivery Challan + Gate Pass (one page), Bill, Debit Voucher. Layouts are in
  `web/src/components/Documents.jsx` (ChallanSheet, BillSheet, VoucherSheet), shown on the Admin "Print sample" page.
- Company details seeded from them (GreenWave Fashion Limited); editable under Settings (Admin). Settings also holds the
  mail server for password reset emails; `src/mailer.js` reads it.
- Decided: Bill `BN-YYMM###`; Gate Pass `GP-YYMM###` (one per challan, monthly restart); Debit Voucher `001, 002, ...`
  running on with no restart; everything prints on A4. Amount in words is English for now.
- Still open: Bangla words for amounts, Challan "Description" = yarn lines, Remarks per line.

## Approval of challans (decided 17 Dec; foundation built)
- Admin ticks "Authorizer" on any user (several allowed, the Admin too). Authorizers upload their own signature under
  "My signature" (PNG or JPEG, up to 200 KB, checked by file header). `GET /api/authorizers` lists them for a picker.
- A challan prints only after an authorizer approves it; the approver's signature and name print above "Authorised By"
  (both the challan and the Gate Pass). The print layout and the signature plumbing are done (ChallanSheet `approval`
  prop). STILL TO BUILD with the challan tables in Phase 3: an approval record on each challan (approved_by, approved_at),
  an Approve button for authorizers only (needs a saved signature), reset of the approval when an Admin edits an
  approved challan, and the print view refusing unapproved challans on the server side as well as the screen.

## Phase 2 started: Yarn Received and Jobs (17 Dec)
- Done: migration 005 (job, job_yarn_line, job_attribute; Job ID blocked from updates by a trigger), `src/job.js`,
  `/api/jobs` routes, `/api/parties/options` (party drop-down for users without Party access), `YarnReceived.jsx`
  (list, add form with yarn lines and Fabric details lists, view with history, Admin edit and delete), PartyPicker.
- Rules in force: rate, transport cost and conveyance are money (dropped when the user cannot see money, also in the
  change history); a failed save uses up no Job ID; delete is soft and the ID is never reused; yarn lines and attribute
  lists are replaced whole on edit and audited.
- Decided 17 Dec: Yarn Received is never printed. M/Dia, F/Dia, F/GSM and Color take one value each; only SL can have several.
  The form fits one screen at 1366x768. UI restyled (dark-navy sidebar, page title in the top bar, × close button on dialogs).
- Next: Phase 3 (challans: Yarn Delivery, Yarn Return, Fabrics Delivery, Fabrics Received, Gate Pass, approvals, Bill).

## Phase 3 part 1: Yarn Delivery and Yarn Return challans (done 17 Dec)
- Migrations 006 (challan, yarn_movement) and 007 (audit actions approve/unapprove). `src/challan.js`, routes
  `/api/yarn-delivery` and `/api/yarn-return` (list, create, view, approve, print, Admin edit/delete), `/api/job-options`.
- One challan counter across all kinds (CN-YYMM###) and a Gate Pass number (GP-YYMM###) taken in the same transaction.
- Stock = received - delivered - returned; asking for more only warns (409 with `over`, repeat with `confirm: true`).
- Every Job on a challan must belong to the challan's party (as in the data model). CHECK THIS with the client: for Yarn
  Delivery to a knitting sub-contractor the receiving party may differ from the Job's owner.
- Approval: authorizer with a saved signature approves; `/print` is refused (409) until then; an Admin edit clears the approval.
- Screen: `ChallanPage.jsx` (list with approval badge, one-screen form with Job picker, view with Approve and Print).
  Printing uses the client's challan + gate pass layout; yarn rows show bags (not rolls).
- Next: Fabrics Delivery and Fabrics Received (rolls, rate, bill type), then Bill.

## Phase 3 part 2: Fabrics Delivery, Fabrics Received, Bills (done 17 Dec)
- Migration 008 (challan bill/receiver columns, fabrics_movement, bill, view bill_total). `src/fabrics.js`, `src/bill.js`,
  routes `/api/fabrics-delivery`, `/api/fabrics-received`, `/api/bills`. Screens `FabricsPage.jsx`, `BillPage.jsx`.
- Rules: bill type Bill / No Bill / Pending per challan. Bill makes a bill (BN-YYMM###, same counter for receivable and
  payable); No Bill zeroes rates and voids the bill (number kept); a type change re-copies rates from the Jobs; a Job with
  no rate cannot be billed. Admin edits of roll/qty recalculate the bill total (computed, never stored). Deleting a
  challan voids its bill. Fabrics Received has no challan number, no approval, no print; a repeated supplier bill number warns.
- Bill list/view needs the Bill module plus money access. Bill print follows the client's bill layout.
- Not done yet: payments, party ledgers, the warning when editing a bill a payment covers, fabrics stock check on delivery
  (needs Production), bill print gating, Stat, Sub-Contract.
- Next: Production (machines, entries, Balance Yarn), then Store, Expense, Salary, reports.

## Production (done 18 Dec)
- Migration 009 (machine, production_entry, balance_yarn). `src/production.js`, routes `/api/machines`, `/api/production`
  (report, entries, create, Admin edit/delete). Screen `Production.jsx`: opens on yesterday, See All, month header cards,
  rows per machine and Job with A/B, total, rate, amount, footer with shift totals and average rate.
- Balance Yarn: the previous entry is the machine's latest earlier one (earlier day, or shift A of the same day when saving B).
  If the Job differs and the machine's prompt is on, the save returns 409 with the old Job's yarn lines; the screen shows the
  pop-up and re-sends with `balance`. Blank rows are skipped; rows are dated the day the yarn was left. Rate is copied from the
  Job; money is hidden from users without money access.
- Admin edit of an entry does not ask for Balance Yarn. Machines are added and switched on or off by the Admin.
- Next: Store (yarn and fabrics stock tables, consumables), Stat, Expense, Salary, Monthly Report.

## Store (done 18 Dec)
- Migration 010 (store_item, store_movement). `src/store.js`; routes `/api/store/yarn`, `/api/store/fabrics`, `/api/store/items`, `/api/store/movements`. Screen `Store.jsx` with tabs Yarn, Fabrics, Items.
- Yarn stock per Job = received - returned - delivered - used in production + Balance Yarn. Fabrics stock per Job = produced + received back - delivered. Both are worked out on request, never typed in.
- Items (consumable, spare, raw): stock = in - out; average cost = money paid in / quantity in; value = stock x average cost; "low" when stock <= reorder level (and level > 0). Taking out more than is in store only warns (409 `over`, retry `confirm`). Users without money access see no cost or value and cannot set a cost. Admin edits or deletes items and movements; an item with movements can only be switched off.
- Not done: the challan over-stock warning for yarn still ignores production use and Balance Yarn (uses received - returned - delivered); no fabrics stock warning on Fabrics Delivery yet.
- Production report now shows Shift A operator/qty and Shift B operator/qty columns; entry form is one compact screen.
- Next: Stat, Sub-Contract, Expense, Salary, Monthly Report, Debit Voucher screen.

## Expense (done 18 Dec)
- Migration 011 (expense_category, cash_entry, debit_balance). `src/expense.js`; routes `/api/expense`, `/api/expense/categories`, `/api/debit-balance`. Screen `Expense.jsx`, tabs Cash book and Debit Balance.
- Cash book: one month at a time; Brought forward worked out from every earlier entry (never typed); running Total cost and Balance; expense rows get an automatic Debit Voucher number (001, 002 ... no monthly restart), printed from the row on the client's voucher layout (Debit Account = category, Received From = "Received by"). Cash received rows have no voucher or category. Admin keeps the category list (empty at first: the Admin must add the ~14 sectors) and is the only one who edits or deletes.
- Debit Balance register: new permission module `debit_balance` (not in the menu; a tab inside Expense). Create tick = add rows and mark them cleared; putting a cleared row back, edit and delete are Admin only. A month's list = rows started on or before that month and not cleared before its end.
- Fixed: Debit Voucher print used an undefined function when it had lines.
- Next: Stat, Sub-Contract, Salary, Monthly Report (needs payments/party ledger), Party payments.

## Salary (done 18 Dec)
- Migration 012 (employee, attendance, holiday, pay_run, pay_adjustment). `src/salary.js`; routes `/api/salary/*`. Screen `Salary.jsx`, tabs Pay run, Attendance, Advance / Fine, Employees, Holidays.
- Rules as agreed: day rate = salary / days in month; absent = days with no attendance, leaving out Fridays and paid holidays; OT days = OT hours / 12 + one day for each Friday or paid holiday worked; OT pay = day rate x OT days x 1.5; net = salary - absent deduction + OT - advances - fines. A pay run copies the salary, so an old month never changes when the salary does.
- Attendance is entered by hand, one month per worker (tick present days, type OT hours). Once a pay run exists for that worker and month attendance is locked; the Admin deletes the unpaid run to change it (its advances and fines are released). "Mark paid" sets received_at; paid runs cannot be removed. Only the Admin edits employees, adds holidays, deletes adjustments.
- Not done: ZKTeco thumb import (thumb_punch table and import), printed pay slip / receipt, a Salary sheet print for the month.
- Next: Stat, Sub-Contract, Party payments/ledger, Monthly Report.

## Stat, payments, Sub-Contract, Monthly Report (done 18 Dec)
- Stat (`src/stat.js`, `Stat.jsx`): yarn received, returns and fabrics deliveries by Job in date order with Total R, Total Delivery, Balance (= Total R - returns so far - Total Delivery); Extra (closing Balance) and Stock (produced + received back - delivered) on a Job's last row. Matches the client's sample (A001: 2,110 in, 2,035 out, balance 75).
- Migration 013 `payment` (direction received/paid; cash/account/cheque/lc; receipt no.). `src/payment.js`: `ledger(side, party)` = opening balance (receivable or payable, only items dated on or after the party's opening date) + active bills (side receivable/payable) - payments, running balance, negative = advance. Routes `/api/ledger/:side[/:partyId]`, `/api/payments` (received needs Bill create + money; paid needs Sub-Contract create + money; Admin edits/deletes), `/api/sub-contract/yarn-report`.
- Screens: Bill page has Bills and Ledger tabs (Record payment received); Sub-Contract has Bill Report (payable ledger, Record payment made) and Yarn Report (Yarn Delivery lines by month). Shared `components/Ledger.jsx`.
- Monthly Report (`src/monthly.js`, `MonthlyReport.jsx`): six parts, prints on one A4 page. Total Due = Previous Due + Delivery Amount - Payment Received; Average Rate = amount / kg; Profit/Loss = Total Delivery - Total Expenditure; Loan From MD Sir = Total Expenditure - Total Collection (assumed meaning). **Previous Account is left out** (meaning unconfirmed; the sample shows 0). Needs Monthly Report view + money ticks.
- Not done: warning when an Admin edits a bill a payment already covers; Fabrics Delivery stock check; yarn challan over-stock warning ignoring production use; Debit Voucher is printed from Expense rows only; thumb-print import; pay slip print; saving the language choice on the user; Bangla word-list check by a Bangla reader; real paper print test.

## Audit against the client's Part 1 / Part 2 documents (19 Dec)
The user asked for every instruction to be followed. Sources: `/mnt/user-data/uploads/attachment.txt` (Part 1) and the Part 2 docx (text copy in the session scratchpad). Changes made:
- Stat now has the client's exact 23 columns (Date, Job Id, Party, CH/NO., BUYER, ORDER/NO, COUNT/BRAND, LOT, F/TYPE, MC/DIA, F/DIA, GSM, SL, Color, BAG/ROLL, Y/RECVD, TOTAL R, RETURN, DELIVERY, Total DELIVERY, BALANCE, Extra, Stock), filters Job ID / Party / Buyer / Order / Program, Print Report and Data Export (CSV).
- Bill page = one data table like the client's sample (SL NO, Date, BILL NO, C. NO, Job, Buyer, Order, F/TYPE, Qty, Rate, Amount, MONEY R. NO, method, Received, Total Received, Balance) with Payment button top right and View / Print / Delete per row. Sub-Contract Bill Report is the same table on the payable side; Sub-Contract Yarn Report is the Yarn Delivery table.
- Fabrics Delivery: Pending rows light red (#FEE2E2, red left border); Buyer / Order / F/T columns on the Fabrics tables and the Bill table; read-only Rate on the Job info for users with money access.
- Production: MC No is typed (a new number creates the machine); search box; Print.
- Store: Fabrics and Yarn are two separate tables on one page, Items below.
- Expense: columns Date, Description, Cost AMOUNT, Total cost AMOUNT, Cash Received, Balance; Cash Received button top-left, Add Expense top-right; month total row; View / Print / Edit / Delete per row.
- Monthly Report: SL numbers, every sector listed (blank when nothing spent).
- A Print button is in the top bar of every page (the sidebar and toolbars are hidden when printing).
- Still open: Previous Account in the Monthly Report (meaning unconfirmed); Print on cash-received rows (no client layout); Salary has no Part 2 spec, built from the scope answers.

## To do next
1. Real company name, address and phone in `PrintSheet`, and the client's slip and bill layouts.
2. Phase 2: Yarn Received with yarn lines and Job creation.

## Local setup after a fresh container
- Start PostgreSQL: `pg_ctlcluster 16 main start`; role `yfms` / password `yfms`, database `yfms`, extension pg_trgm.
- `cd /home/claude/yarn-fabrics && npm install && node src/migrate.js`.
- Container files can be reclaimed after a period of inactivity; if this folder is gone, rebuild from the doc.
