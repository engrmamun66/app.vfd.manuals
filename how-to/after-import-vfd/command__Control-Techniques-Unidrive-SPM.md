# Control Techniques Unidrive SPM: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/Emerson (Control Techniques)/Emerson (Control Techniques) Unidrive SPM User Guide.pdf`.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/Emerson (Control Techniques)/Emerson (Control Techniques) Unidrive SPM User Guide.pdf" --brand "Control Techniques" --model "Unidrive SPM" --revision "Issue 3 (Part Number 0471-0053-03)" --title "Unidrive SPM User Guide"

npm run import:manual -- "vfd-manuals/Emerson (Control Techniques)/Emerson (Control Techniques) Unidrive SPM User Guide.pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
