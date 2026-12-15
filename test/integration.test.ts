import test from 'node:test'; import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import { Mode, DiscrepancyType } from '../src/domain/models.ts';
import { ReconciliationService } from '../src/application/reconciliation-service.ts';
import { writeReport } from '../src/infrastructure/excel/report-writer.ts';
import { createHamtarazServer } from '../src/web/server.ts';

let exceljsInstalled = false, mustacheInstalled = false;
try {
  // @ts-ignore -- optional until npm install
  await import('exceljs'); exceljsInstalled = true;
} catch {}
try {
  // @ts-ignore -- optional until npm install
  await import('mustache'); mustacheInstalled = true;
} catch {}

async function workbooks(): Promise<{ bank: Buffer; tbs: Buffer }> {
  // @ts-ignore -- install via npm
  const { default: ExcelJS } = await import('exceljs');
  const bank=new ExcelJS.Workbook();
  const b=bank.addWorksheet('صورتحساب1');
  b.addRow(['تاریخ','مبلغ واریز (ریال)','مبلغ برداشت (ریال)','شماره پیگیری','توضیحات','توضیحات اضافی']);
  b.addRow(['1405/08/05',1000000,'-','BCGA1001','1793050268937915007','0390067023007']);
  b.addRow(['1405/08/05',500,'-','BCGA1002','0390067023007','MC4611797570']);
  const tbs=new ExcelJS.Workbook();
  const t=tbs.addWorksheet('Page 1');
  t.addRow(['کد حساب','نام حساب','تاریخ سند','شماره سند','نوع سند','شرح ردیف سند','بدهکار','بستانکار']);
  t.addRow(['11001-4000087','ملی, بورس - 0118837982001','1405/08/05',2545,'انتقال وجه واسط بانک ملی',
    'انتقال وجه مربوط به علی احمدی به شناسه ملی 0461179757 | شناسه تراکنش: 1793050268937915007',1000000,0]);
  return {bank: Buffer.from(await bank.xlsx.writeBuffer()),tbs: Buffer.from(await tbs.xlsx.writeBuffer())};
}
test('integration: XLSX parse -> normalize -> enhanced matching -> 4-sheet report', {skip: !exceljsInstalled}, async()=>{
 const {bank,tbs}=await workbooks();
 const prepared=await new ReconciliationService().prepare(bank,tbs,Mode.ENHANCED);
 assert.equal(prepared.localRun.result.matchedPairs.length,1);
 const bankOnly=prepared.localRun.result.discrepancies.filter(d=>d.type===DiscrepancyType.BANK_ONLY);
 assert.deepEqual(bankOnly.map(d=>d.transaction.excelRowNumber),[3]);
 assert.equal(prepared.localRun.result.summary.amountDifferenceRials,500n);
 const output=await writeReport(prepared.localRun.result);
 // @ts-ignore -- ExcelJS installed by npm
 const {default: ExcelJS}=await import('exceljs');
 const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(output);
 assert.deepEqual(workbook.worksheets.map((w:{name:string})=>w.name),['Summary','Bank Only','TBS Only','Unresolved']);
});
test('integration: public v1 web upload enforces enhanced, hides API/settings, and downloads XLSX',
 {skip: !exceljsInstalled || !mustacheInstalled}, async()=>{
 const server=createHamtarazServer();
 await new Promise<void>(done=>server.listen(0,done));
 const address=server.address();if(!address || typeof address==='string') throw new Error('No assigned port');
 const origin=`http://127.0.0.1:${address.port}`;
 try {
  const home=await fetch(origin);
  assert.equal(home.status,200);
  const page=await home.text();
  const manifest=JSON.parse(await readFile('package.json','utf8'));
  assert.ok(page.includes(`v${manifest.version}`));
  assert.ok(!page.includes('href="/settings"'));
  assert.ok(!page.includes('name="mode"'));
  const csrf=page.match(/name="csrf" value="([a-f0-9]+)"/)?.[1]; assert.ok(csrf);
  const cookie=home.headers.get('set-cookie')!.split(';')[0]!;
  const {bank,tbs}=await workbooks();
  const form=new FormData();form.set('csrf',csrf);
  form.set('mode','STANDARD'); // attacker tries to select hidden mode
  form.set('bankFile',new Blob([bank],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),'bank.xlsx');
  form.set('tbsFile',new Blob([tbs],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),'tbs.xlsx');
  const upload=await fetch(origin+'/reconcile',{method:'POST',body:form,headers:{cookie},redirect:'manual'});
  assert.equal(upload.status,303);
  const results=await fetch(origin+'/results',{headers:{cookie}});
  const html=await results.text(); assert.ok(html.includes('۵۰۰') || html.includes('500'));
  assert.ok(html.includes('فقط در بانک'));
  assert.ok(html.includes(`v${manifest.version}`));
  assert.ok(html.includes('class="money-value"')); 
  assert.equal((await fetch(origin+'/settings',{headers:{cookie}})).status,404);
  const dl=await fetch(origin+'/results/download',{headers:{cookie}});
  assert.equal(dl.status,200); assert.equal(dl.headers.get('content-type'),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
 } finally {await new Promise<void>((ok,err)=>server.close(e=>e?err(e):ok()));}
});
test('golden: original real Excel files (only if paths provided)',
 {skip:!exceljsInstalled || !process.env.GOLDEN_BANK || !process.env.GOLDEN_TBS},async()=>{
 const prepared=await new ReconciliationService().prepare(await readFile(process.env.GOLDEN_BANK!),
  await readFile(process.env.GOLDEN_TBS!),Mode.ENHANCED);
 const r=prepared.localRun.result;
 assert.equal(r.summary.bankCount,15281);assert.equal(r.summary.tbsCount,15278);
 assert.equal(r.summary.amountDifferenceRials,24199900n);
 assert.deepEqual(r.discrepancies.filter(d=>d.type===DiscrepancyType.BANK_ONLY)
  .map(d=>d.transaction.excelRowNumber).sort((a,b)=>a-b),[5464,10125,10403]);
 assert.equal(r.discrepancies.filter(d=>d.type===DiscrepancyType.TBS_ONLY).length,0);
 assert.equal(r.discrepancies.filter(d=>d.type===DiscrepancyType.UNRESOLVED).length,0);
});


test('integration: local B Lotus font diagnostics match the static font response', async () => {
 const server=createHamtarazServer();
 await new Promise<void>(done=>server.listen(0,done));
 const address=server.address();if(!address || typeof address==='string') throw new Error('No assigned port');
 const origin=`http://127.0.0.1:${address.port}`;
 try {
  const statusResponse=await fetch(origin+'/diagnostics/font');
  assert.equal(statusResponse.status,200);
  const status=await statusResponse.json() as {available:boolean;bytes?:number;validSfntSignature?:boolean;url:string};
  assert.equal(status.url,'/assets/fonts/BLOTUS.TTF');
  const fontResponse=await fetch(origin+'/assets/fonts/BLOTUS.TTF');
  if (status.available) {
   assert.equal(status.validSfntSignature,true);
   assert.equal(fontResponse.status,200);
   assert.equal(fontResponse.headers.get('content-type'),'font/ttf');
   assert.equal(Number(fontResponse.headers.get('content-length')),status.bytes);
  } else {
   assert.equal(fontResponse.status,404);
  }
 } finally {await new Promise<void>((ok,err)=>server.close(e=>e?err(e):ok()));}
});

/** Optional regression for the 1405/09/03 reports supplied after v1.0.1-ts.4. */
test('golden: 3 Azar bank extra O-column values do not abort XLSX parsing',
 {skip:!exceljsInstalled || !process.env.AZAR_BANK || !process.env.AZAR_TBS},async()=>{
  const {parseWorkbookBuffer}=await import('../src/infrastructure/excel/parser.ts');
  const {Source}=await import('../src/domain/models.ts');
  const bank=await parseWorkbookBuffer(await readFile(process.env.AZAR_BANK!),Source.BANK);
  const tbs=await parseWorkbookBuffer(await readFile(process.env.AZAR_TBS!),Source.TBS);
  assert.equal(bank.sheetName,'صورتحساب1');
  assert.ok(bank.rows.length>20000);
  assert.ok(tbs.rows.length>20000);
  assert.equal(bank.ignoredTrailingCellCount,7);
  assert.ok(bank.ignoredTrailingCellAddresses.includes('O12290'));
  assert.ok(bank.depositTotalRials>0n);
  assert.ok(tbs.depositTotalRials>0n);
});

/** The 14 Azar regression exercises the actual ExcelJS -> application pipeline. */
test('golden: 14 Azar ordinary bank receipt resolves the last TBS row',
 {skip:!exceljsInstalled || !process.env.AZAR14_BANK || !process.env.AZAR14_TBS},async()=>{
 const {localRun:{result:r}}=await new ReconciliationService().prepare(
   await readFile(process.env.AZAR14_BANK!),await readFile(process.env.AZAR14_TBS!),Mode.ENHANCED);
 assert.equal(r.summary.bankCount,25809); assert.equal(r.summary.tbsCount,25783);
 assert.equal(r.summary.bankTotalRials,7196973014331n); assert.equal(r.summary.tbsTotalRials,7196319854331n);
 assert.equal(r.summary.amountDifferenceRials,653160000n); assert.equal(r.matchedPairs.length,25783);
 assert.deepEqual(r.matchedPairs.filter(p=>p.evidence==='ORDINARY_BANK_RECEIPT_TRACKING_AND_AMOUNT')
  .map(p=>[p.bank.excelRowNumber,p.tbs.excelRowNumber,p.bank.amountRials]),[[12664,7,20000000000n]]);
 assert.deepEqual(r.discrepancies.filter(d=>d.type===DiscrepancyType.BANK_ONLY)
  .map(d=>d.transaction.excelRowNumber).sort((a,b)=>a-b),
  [26,1174,1362,2039,4857,4858,4859,4902,5052,5219,5220,5545,5546,5841,6132,6790,7001,7248,7249,7250,7763,7764,8096,8097,23891,25360]);
 assert.equal(r.discrepancies.filter(d=>d.type!==DiscrepancyType.BANK_ONLY).length,0);
 assert.equal(r.identityApiCallCount,0);
});

/** Actual XLSX regression for the approved 18 Azar credit review policy. */
test('golden: 18 Azar credit adjustment remains unresolved outside deposit totals',
 {skip:!exceljsInstalled || !process.env.AZAR18_BANK || !process.env.AZAR18_TBS}, async()=>{
 const {localRun:{result:r}}=await new ReconciliationService().prepare(
   await readFile(process.env.AZAR18_BANK!),await readFile(process.env.AZAR18_TBS!),Mode.ENHANCED);
 assert.equal(r.summary.bankCount,17702); assert.equal(r.summary.tbsCount,17702);
 assert.equal(r.summary.bankTotalRials,4551721005930n); assert.equal(r.summary.tbsTotalRials,4551820005930n);
 assert.equal(r.summary.amountDifferenceRials,-99000000n);
 assert.equal(r.status,'NEEDS_REVIEW'); assert.equal(r.matchedPairs.length,17701);
 assert.equal(r.discrepancies.length,3);
 assert.ok(r.discrepancies.every(d=>d.type===DiscrepancyType.UNRESOLVED));
 const adjustments=r.discrepancies.filter(d=>d.reasonCode==='TBS_CREDIT_ROW_REQUIRES_REVIEW');
 assert.equal(adjustments.length,1);
 assert.equal(adjustments[0]!.transaction.excelRowNumber,17709);
 assert.equal(adjustments[0]!.transaction.amountRials,100000000n);
 assert.equal(r.identityApiCallCount,0);
 const output=await writeReport(r);
 // @ts-ignore -- ExcelJS installed by npm
 const {default: ExcelJS}=await import('exceljs');
 const workbook=new ExcelJS.Workbook(); await workbook.xlsx.load(output);
 const rows=workbook.getWorksheet('Unresolved');
 assert.ok(rows, 'Expected Unresolved worksheet to exist');
 assert.equal(rows.rowCount,4);
 const found=Array.from({length:rows.rowCount-1},(_,i)=>rows.getRow(i+2)).find(row=>row.getCell(13).value==='TBS_CREDIT_ROW_REQUIRES_REVIEW');
 assert.ok(found); assert.equal(found.getCell(3).value,'17709'); assert.equal(found.getCell(5).value,'100000000');
});
