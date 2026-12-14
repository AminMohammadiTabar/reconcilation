# v1.0.1-ts.7 — TBS credit adjustment manual review

## Approved business decision
A TBS row with debit zero, positive credit, document type `اصلاح پرداخت` and narration beginning `اصلاح: پرداخت وجه طی مفید کارت` is review-only. It is not a deposit, withdrawal exclusion, or negative adjustment. Preserve its physical row, amount, and reason `TBS_CREDIT_ROW_REQUIRES_REVIEW` in the Unresolved result. Never offer it to deterministic matching or identity lookup. A pending review row forces overall status NEEDS_REVIEW even if eligible deposit totals and counts balance. Other unrecognized credit rows still fail validation. Existing withdrawal/opening/summary exclusions remain unchanged.

## Validation performed
- Node 22.16.0: 73 tests discovered, 67 passed, 0 failed, 6 skipped (optional dependency or Golden file prerequisites).
- TypeScript 5.8.3 strict typecheck and emit completed using locally available Node type definitions (v24.0.4); the browser asset build completed. The project's declared Node 22 type dependency has not been installed in this environment.
- New isolated tests: pattern classification, rejection of unknown credits, preservation through optional identity phase, exact deposit normalization, and balanced deposits with a pending adjustment. The normalizer now uses an explicit map callback to prevent the array index being supplied as its optional amount override.
- The real 18 Azar workbook cells were extracted from XLSX XML and passed through the TypeScript parser, normalizer and matching/application logic using an in-memory workbook adapter, not ExcelJS. No input files or extracted customer data are distributed.

## Actual 18 Azar regression result (XML adapter)
| Metric | Value |
|---|---:|
| Eligible bank deposits | 17702 |
| Eligible TBS debit rows | 17702 |
| Bank deposit total (IRR) | 4551721005930 |
| TBS deposit total (IRR) | 4551820005930 |
| Bank minus TBS (IRR) | -99000000 |
| Matched pairs | 17701 |
| Bank only | 0 |
| TBS only | 0 |
| Unresolved | 3 |
| Review-only TBS adjustment | Page 1, row 17709, credit 100000000 IRR |
| Identity calls | 0 |
| Status | NEEDS_REVIEW |

The other two unresolved rows are ordinary eligible deposits (one from each source). The approved credit review is not deducted from the TBS total. The 100000000 IRR credit must not be added to the deposit discrepancy sum.

## End-to-end verification still required
The actual ExcelJS/Mustache pipeline and Excel report export have not been independently executed here because npm dependencies are unavailable. After npm install, run the full suite with the original files:

```powershell
$env:AZAR18_BANK="C:\Reports\خروجی بانک 18 آذر.xlsx"
$env:AZAR18_TBS="C:\Reports\خروجی  تی بی اس 18 آذر.xlsx"
npm run typecheck
npm test
npm run build
npm run start:build
```

The optional 18 Azar Golden test verifies the full XLSX application pipeline and the exported Unresolved sheet. Check the UI warning, reason, and original Excel row after upload.
