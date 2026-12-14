import test from 'node:test';
import assert from 'node:assert/strict';
import { Mode, Source, Type } from '../src/domain/models.ts';
import { normalize } from '../src/normalization/normalizer.ts';
import { ReconciliationEngine } from '../src/domain/engine.ts';
import { MatchingSession } from '../src/domain/matching-session.ts';
import { tx } from './helpers.ts';
import type { Transaction, ReconciliationMode } from '../src/domain/models.ts';

// Synthetic identifiers, based on the format (not personal data) of the 14 Azar case.
const rule = 'ORDINARY_BANK_RECEIPT_TRACKING_AND_AMOUNT';
const amount = 20_000_000_000n;
const receipt = 'دریافت طی فیش عادی بانکی به شماره bcga1234 شعبه : مرکزی واریز کننده : نمونه بابت جت کارت ملی - شناسه ملی - 0012345678';
function bank(overrides: Partial<Transaction> = {}): Transaction {
  return { ...normalize({source:Source.BANK, sheetName:'Bank',excelRowNumber:12664,
    columns:{'تاریخ':'1405/09/14','مبلغ واریز (ریال)':String(amount),'شماره پیگیری':'BCGA1234',
      'توضیحات':'0390000000001','توضیحات اضافی':'MC12345678'}}), ...overrides };
}
function tbs(narration=receipt, doc='دریافت', overrides: Partial<Transaction> = {}): Transaction {
  return { ...normalize({source:Source.TBS,sheetName:'Page 1',excelRowNumber:7,
    columns:{'تاریخ سند':'1405/09/14','نوع سند':doc,'شرح ردیف سند':narration,'بدهکار':String(amount)}}), ...overrides };
}
const extra = tx(Source.BANK, 26, 500n);
async function reconcile(b:Transaction[],t:Transaction[],mode:ReconciliationMode=Mode.ENHANCED) {
  return new ReconciliationEngine().reconcile([...b,extra],t,mode);
}
test('ordinary receipt extracts tracking and national ID without confusing them with Mofid ID',()=>{
  const t=tbs(); assert.equal(t.trackingNumber,'BCGA1234'); assert.equal(t.nationalId,'0012345678');
  assert.equal(bank().nationalId,t.nationalId);assert.equal(t.mofidTransactionId,null);assert.equal(t.referenceId,null);
});
test('ordinary receipt supports Persian digits, colon and whitespace',()=>{
  const t=tbs('دریافت طی فیش عادی بانکی به شماره : bcga۱۲۳۴  شعبه : مرکزی | شناسه ملی: ۱۲۳۴۵۶۷۸');
  assert.equal(t.trackingNumber,'BCGA1234');assert.equal(t.nationalId,'0012345678');
});
test('ordinary receipt matches before net-delta limit and leaves the real bank-only row',async()=>{
  const r=await reconcile([bank()],[tbs()]);assert.equal(r.summary.amountDifferenceRials,500n);
  assert.equal(r.matchedPairs.length,1);assert.equal(r.matchedPairs[0].evidence,rule);
  assert.deepEqual(r.discrepancies.map(d=>[d.type,d.transaction.excelRowNumber]),[['BANK_ONLY',26]]);
  assert.equal(r.identityApiCallCount,0);
});
test('ordinary receipt remains enhanced-only; aggregate shortcut stays unchanged',async()=>{
  const standard=await reconcile([bank()],[tbs()],Mode.STANDARD);assert.equal(standard.matchedPairs.length,0);
  const balanced=await new ReconciliationEngine().reconcile([bank()],[tbs()],Mode.ENHANCED);
  assert.equal(balanced.status,'RECONCILED_BY_AGGREGATES');assert.equal(balanced.matchedPairs.length,0);
});
for(const [name,b,t] of [
  ['amount differs',bank(),tbs(receipt,'دریافت',{amountRials:amount-1n})],
  ['date differs',bank(),tbs(receipt,'دریافت',{date:'2026-12-07'})],
  ['national ID differs',bank(),tbs(receipt.replace('0012345678','0012345679'))],
  ['missing national ID',bank(),tbs(receipt.replace(' - شناسه ملی - 0012345678',''))],
  ['wrong document type',bank(),tbs(receipt,'سایر')],
  ['wrong tracking',bank(),tbs(receipt.replace('bcga1234','bcga1235'))],
  ['partial tracking token',bank(),tbs(receipt.replace('bcga1234','bcga12345'))],
  ['conflicting ID labels',bank(),tbs(receipt+' | شناسه ملی - 0012345679')],
  ['conflicting tracking labels',bank(),tbs(receipt+' | شناسه پیگیری: BCGA5678')],
  ['reversal',bank({type:Type.REVERSAL}),tbs()],
] as [string,Transaction,Transaction][]) {
  test(`ordinary receipt rejects ${name}`,async()=>{
    const r=await reconcile([b],[t]);assert.equal(r.matchedPairs.length,0);assert.ok(r.discrepancies.every(d=>d.type==='UNRESOLVED'));
  });
}
test('ordinary receipt rejects a duplicate bank tracking/date even with different amount or ID',async()=>{
  const r=await reconcile([bank(),bank({excelRowNumber:999,amountRials:1n,nationalId:'0012345679'})],[tbs()]);
  assert.equal(r.matchedPairs.length,0);assert.equal(r.discrepancies.filter(d=>d.reasonCode==='AMBIGUOUS_DUPLICATE_GROUP').length,3);
});
test('ordinary receipt rejects duplicate TBS receipt even with missing ID',async()=>{
  const r=await reconcile([bank()],[tbs(),tbs(receipt.replace(' - شناسه ملی - 0012345678',''),'دریافت',{excelRowNumber:8})]);
  assert.equal(r.matchedPairs.length,0);assert.equal(r.discrepancies.filter(d=>d.reasonCode==='AMBIGUOUS_DUPLICATE_GROUP').length,3);
});
test('ordinary receipt never consumes a row already matched by another rule',()=>{
  const b=bank(),t=tbs(),duplicate=tbs(receipt,'دریافت',{excelRowNumber:8});
  const session=new MatchingSession([b],[t,duplicate]);
  session.matchByKey('EARLIER',()=>true,x=>x.excelRowNumber===7,()=> 'key',()=> 'key');
  session.matchUniqueByKey(rule,x=>x.trackingNumber,x=>x.trackingNumber,()=>true);
  assert.equal(session.matchedPairs.length,1); assert.equal(session.matchedPairs[0].evidence,'EARLIER');
});
