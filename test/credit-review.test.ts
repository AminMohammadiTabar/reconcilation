import test from 'node:test';
import assert from 'node:assert/strict';
import { Source, Mode, DiscrepancyType, Status } from '../src/domain/models.ts';
import { parseWorkbook, ExcelParseError } from '../src/infrastructure/excel/parser.ts';
import { ReconciliationService } from '../src/application/reconciliation-service.ts';
import { normalize, normalizeAll } from '../src/normalization/normalizer.ts';
import { tx } from './helpers.ts';

function workbook(rows: Array<Array<unknown>>) {
  return { worksheets: [{ name: 'Page 1', rowCount: rows.length, getRow(index: number) {
    const values = rows[index - 1] ?? [];
    return { cellCount: values.length, getCell(i: number) { return { value: values[i - 1] ?? null }; } };
  } }] };
}
const headers = ['کد حساب', '', 'نام حساب', 'شماره سند', 'تاریخ سند', 'نوع سند', 'شرح ردیف سند', 'بدهکار', 'بستانکار', 'مانده بدهکار', 'مانده بستانکار', 'مانده', 'کد مرکز هزینه', 'عنوان مرکز هزینه', '', 'پیوست'];
const adjustment = ['11001-4000087', '', 'ملی, بورس - 0110000000001', 5760, '1405/09/18', 'اصلاح پرداخت',
  'اصلاح: پرداخت وجه طی مفید کارت به شماره 1111111111111111111 بانک ملی تاریخ : 1405/09/16 @@ واریز کارتی از طریق: سایر | شناسه مرجع: bcg10001 | شناسه پیگیری: 2222222222222222222 | زمان: 1405/09/16 17:03:44 | واریز از کارت: 0 | شماره ترمینال: 0',
  0, 100000000, 4551720005930, 0, -4551720005930, '', '', '', 'ندارد'];

test('TBS 18 Azar: payment-adjustment credit row is preserved as review-only, not a deposit', () => {
  const debit = ['11001-4000087', '', 'ملی, بورس - 0110000000001', 5739, '1405/09/18', 'واریز وجه از مفید کارت ملی',
    'دریافت طی مفید کارت به شماره 3333333333333333333 واریز کننده : کاربر نمونه @@ واریز حسابی از طریق: | مبلغ تراکنش: 3960000',
    3960000, 0, 3960000, 0, -3960000, '', '', '', 'ندارد'];
  const withdrawal1 = ['11001-4000087', '', 'ملی, بورس - 0110000000001', 5789, '1405/09/18', 'انتقال وجه بین بانکی', 'برداشت از 0110000000001', 0, 100000000, 4551620005930, 0, -4551620005930, '', '', '', 'ندارد'];
  const withdrawal2 = ['11001-4000087', '', 'ملی, بورس - 0110000000001', 5789, '1405/09/18', 'انتقال وجه بین بانکی', 'برداشت از 0110000000001', 0, 5200000000000, 0, 648379994070, 648379994070, '', '', '', 'ندارد'];
  const parsed = parseWorkbook(workbook([[], [], [], [], [], headers, debit, ...Array(17701).fill([]), adjustment, withdrawal1, withdrawal2]), Source.TBS);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0]?.excelRowNumber, 7);
  assert.equal(parsed.depositTotalRials, 3960000n);
  assert.equal(parsed.reviewRows.length, 1);
  assert.equal(parsed.reviewRows[0]?.row.excelRowNumber, 17709);
  assert.equal(parsed.reviewRows[0]?.amountRials, 100000000n);
  assert.equal(parsed.reviewRows[0]?.reasonCode, 'TBS_CREDIT_ROW_REQUIRES_REVIEW');
  assert.equal(parsed.excludedCounts.TBS_ACCOUNT_WITHDRAWAL, 2);
});

test('other, unrecognized credit-only TBS rows remain validation errors', () => {
  const unrelated = [...adjustment];
  unrelated[5] = 'سند ناشناخته';
  assert.throws(() => parseWorkbook(workbook([headers, unrelated]), Source.TBS),
    (error: unknown) => error instanceof ExcelParseError && error.code === 'INVALID_TBS_ROW');
});

test('review-only TBS credit rows appear as UNRESOLVED without changing aggregate counts or totals', async () => {
  const bank = tx(Source.BANK, 12, 500000n, { nationalId: '0012345678' });
  const bankExtra = tx(Source.BANK, 13, 1000000n);
  const tbs = tx(Source.TBS, 9, 500000n, { depositorName: 'علی احمدی' });
  const review = tx(Source.TBS, 17709, 100000000n, { trackingNumber: '2222222222222222222', rawColumns: {
    'تاریخ سند': '1405/09/18', 'نوع سند': 'اصلاح پرداخت', 'شرح ردیف سند': 'اصلاح: پرداخت وجه طی مفید کارت به شماره 1111111111111111111', 'بدهکار': '0', 'بستانکار': '100000000'
  } });
  const discrepancy = { type: DiscrepancyType.UNRESOLVED, transaction: review,
    reasonCode: 'TBS_CREDIT_ROW_REQUIRES_REVIEW', explanation: 'Manual review required' } as const;
  const service = new ReconciliationService();
  const prepared = await service.prepareTransactions([bank, bankExtra], [tbs], Mode.ENHANCED, 'bank.xlsx', 'tbs.xlsx', {}, {}, [discrepancy]);
  const result = prepared.localRun.result;
  assert.equal(result.status, Status.REVIEW);
  assert.equal(result.summary.bankCount, 2);
  assert.equal(result.summary.tbsCount, 1);
  assert.equal(result.summary.tbsTotalRials, 500000n);
  assert.equal(result.discrepancies.filter(d => d.reasonCode === 'TBS_CREDIT_ROW_REQUIRES_REVIEW').length, 1);
  assert.equal(prepared.lookupCount, 1);
  let calls = 0;
  const after = await service.finishWithIdentity(prepared, { findLastName: async () => { calls++; return 'احمدی'; } });
  assert.equal(calls, 1); // the review-only credit row is not used as an identity candidate
  assert.equal(after.result.discrepancies.filter(d => d.reasonCode === 'TBS_CREDIT_ROW_REQUIRES_REVIEW').length, 1);
  assert.equal(after.result.status, Status.REVIEW);
});

// Exercise the real normalization boundary: Array.map must not pass its index
// as the optional review amount override. The deposit values must stay bigint.
test('normalization preserves actual debit amounts and review credit separately', () => {
  const deposit = [...adjustment];
  deposit[5] = 'دریافت'; deposit[6] = 'دریافت نمونه';
  deposit[7] = 123456; deposit[8] = 0;
  const parsed = parseWorkbook(workbook([headers, deposit, deposit, adjustment]), Source.TBS);
  const normalized = normalizeAll(parsed.rows);
  assert.deepEqual(normalized.map(t => t.amountRials), [123456n, 123456n]);
  const review = parsed.reviewRows[0]!;
  assert.equal(normalize(review.row, review.amountRials).amountRials, 100000000n);
});

test('aggregate balance with a pending credit adjustment is NEEDS_REVIEW, not final balance', async () => {
  const review = { type: DiscrepancyType.UNRESOLVED, transaction: tx(Source.TBS, 17709, 100000000n),
    reasonCode: 'TBS_CREDIT_ROW_REQUIRES_REVIEW', explanation: 'Manual review' } as const;
  const prepared = await new ReconciliationService().prepareTransactions(
    [tx(Source.BANK, 2, 500n)], [tx(Source.TBS, 2, 500n)], Mode.ENHANCED, 'bank.xlsx', 'tbs.xlsx', {}, {}, [review]);
  assert.equal(prepared.localRun.result.summary.balanced, true);
  assert.equal(prepared.localRun.result.status, Status.REVIEW);
  assert.deepEqual(prepared.localRun.result.discrepancies, [review]);
  assert.equal(prepared.lookupCount, 0);
});
