# Test report — v1.0.1-ts.5

## Scope

The issue was reproduced with the **3 Azar Bank Melli** workbook: worksheet `صورتحساب1`, header row 12 (A:N), while seven physical data rows have an extra unheaded column O. The exact populated addresses are:

`O12289`, `O12290`, `O14480`, `O14979`, `O22579`, `O23515`, `O24084`.

The former `UNEXPECTED_COLUMN` exception incorrectly rejected the entire report. The patch ignores non-business trailing cells and records only their coordinates; mandatory fields, dates, amounts and numeric precision validation remain unchanged.

## Execution evidence

- `npm test` using Node 22: **45 passed, 0 failed, 4 skipped**. The skipped tests require npm dependencies and/or golden file paths.
- The two newly added parser regressions passed, including preservation of Excel row numbers and `157000000` total for synthetic rows O12289/O12290.
- Actual workbook content was read from OOXML (ZIP/XML) using the standard library, converted into an in-memory worksheet adapter and processed with the *real TypeScript `parseWorkbook`, `normalizeAll`, and `ReconciliationEngine`* methods, without installing ExcelJS.
  - Bank: 24,367 accepted; two bank withdrawals excluded; 8,358,532,630,831 rials; seven unheaded trailing cells audited.
  - TBS: 24,361 accepted; four exclusions (one opening balance, two account withdrawals, one total); 8,358,262,610,831 rials.
  - Enhanced matching: 24,361 matched pairs; 6 BANK_ONLY; 0 TBS_ONLY; 0 UNRESOLVED; 270,020,000 rials net difference.
- `npm install` in this environment timed out. As a result, direct ExcelJS `.xlsx` loading, `npm run build` and full HTTP integration were **not verified** here. The optional XLSX regression test for these real files is available by setting `AZAR_BANK` and `AZAR_TBS`.

## Windows verification

```powershell
npm install
npm run build
npm test
$env:AZAR_BANK = 'C:\\Reports\\bank.xlsx'
$env:AZAR_TBS = 'C:\\Reports\\tbs.xlsx'
npm test
npm run start:build
```

Only the env-var golden test expects this exact bank data structure; it does not assert discrepancy row identity beyond the unaffected full Core test.
