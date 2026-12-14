# Verification — Hamtaraz 1.0.1-ts.6

## Implemented
- New Enhanced deterministic rule, with matching by normalized tracking and date, equal exact amount and equal non-null 10-digit national ID. No arbitrary duplicate pairing. Scope is explicitly labeled ordinary bank receipts, not all `دریافت` documents.
- Existing Standard mode, aggregate shortcut, public Enhanced-only policy, and Excel parser unchanged. No external identity calls.
- Live version from package.json in both public templates, wrapping for financial values and print layout.

## Executed
- Node 22.16.0: `npm test` 67 tests, 62 passed, 0 failed, 5 skipped. 17 new independent receipt tests.
- TypeScript 5.8.3 strict `npm run typecheck` and `npm run build`: passed using installed global TypeScript and locally available Node type declarations.
- Browser layout check: Chromium, financial-card markup + actual CSS; no horizontal overflow of monetary values at 1440, 1100, 1024, 768, 390 and 320 px; print-media layout at 794 px also passed. This was a component-level check, not a live Mustache/HTTP rendering or a Firefox test.
- npm offline installation failed because dependencies were not cached; network install attempt timed out. ExcelJS and Mustache dependent tests are not claimed to pass. Five skipped tests include the three optional Golden XLSX cases.

## Real workbook regression
Original OOXML worksheet cells and shared strings were extracted locally into temporary JSON (not distributed) and fed through the actual `parseWorkbook` adapter, `normalizeAll`, and `ReconciliationEngine` with Enhanced mode. This tests the reconciliation pipeline starting at the workbook adapter, not ExcelJS ZIP loading itself.

| Dataset | Bank | TBS | Matched | Bank-only | TBS-only | Unresolved | Delta (IRR) |
|---|---:|---:|---:|---:|---:|---:|---:|
| 5 Aban | 15281 | 15278 | 15278 | 3 | 0 | 0 | 24199900 |
| 3 Azar | 24367 | 24361 | 24361 | 6 | 0 | 0 | 270020000 |
| 14 Azar | 25809 | 25783 | 25783 | 26 | 0 | 0 | 653160000 |

14 Azar: bank total 7196973014331; TBS total 7196319854331. The new rule matches bank row 12664 to TBS row 7, amount 20000000000 IRR. Remaining physical bank rows: 26, 1174, 1362, 2039, 4857, 4858, 4859, 4902, 5052, 5219, 5220, 5545, 5546, 5841, 6132, 6790, 7001, 7248, 7249, 7250, 7763, 7764, 8096, 8097, 23891, 25360. Zero identity calls on all three cases.

The optional 14 Azar Golden XLSX test in `test/integration.test.ts` asserts the exact counts, totals, matched receipt pair and bank row numbers. Set AZAR14_BANK and AZAR14_TBS to local paths after installing dependencies. No private input files, national IDs, customer names or raw cell dumps are included in the package.
