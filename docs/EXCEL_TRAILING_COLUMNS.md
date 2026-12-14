# Excel unheaded trailing columns (v1.0.1-ts.5)

## Observed source behavior

In the 1405/09/03 Bank Melli XLSX, the recognized header is on worksheet `صورتحساب1`, Excel row 12, in columns A:N. Seven deposit rows contain an additional numeric value in column O, although cell O12 has no header. The first two populated trailing cells are O12289 and O12290. The business fields (dates, deposit, withdrawal, tracking, descriptions) are still present in the expected positions. The previous `UNEXPECTED_COLUMN` guard rejected the entire file at O12289/O12290.

## Parsing policy

1. Match only the required business headers. Reject missing or duplicate required headers.
2. Validate all required monetary fields, including integer precision and invalid amounts. Never silently accept unsafe numeric amounts.
3. Ignore *unnamed trailing cells* beyond the recognized header width because they have no published business meaning; do not attempt to coerce their values to `Number`.
4. Record the count and a sample of cell addresses (never values) in `ParseReport` and a single warning in server logs.
5. Preserve the physical Excel row number for every accepted transaction.

## Tests

- `test/parser.test.ts`: `bank parser ignores and audits populated unheaded trailing columns` reproduces O12289 and O12290, verifies the amount and original row numbers.
- `test/parser.test.ts`: `unheaded trailing cells are ignored, but invalid required deposit cells still fail` proves invalid monetary data is still rejected.
- `test/integration.test.ts`: `golden: 3 Azar bank extra O-column values do not abort XLSX parsing` runs against the two actual files when environment variables `AZAR_BANK` and `AZAR_TBS` are set. Do not commit confidential bank files to the repository.

### PowerShell

```powershell
$env:AZAR_BANK = 'C:\path\to\bank.xlsx'
$env:AZAR_TBS = 'C:\path\to\tbs.xlsx'
npm install
npm test
npm run build
```

For the supplied 3 Azar bank export, expected warning includes `ignoredUnheadedTrailingCells=7` and `sample=O12289,O12290,...`.
