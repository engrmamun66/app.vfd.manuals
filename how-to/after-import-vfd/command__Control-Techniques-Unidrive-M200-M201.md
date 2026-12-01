# Control Techniques Unidrive M200/M201: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/Control Techniques (Nidec)/Control Techniques (Nidec) Unidrive M200_M201 User Guide.pdf`.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/Control Techniques (Nidec)/Control Techniques (Nidec) Unidrive M200_M201 User Guide.pdf" --brand "Control Techniques" --model "Unidrive M200/M201" --revision "Issue 4 (Part Number 0478-0042-04)" --title "Unidrive M200/201 User Guide"

npm run import:manual -- "vfd-manuals/Control Techniques (Nidec)/Control Techniques (Nidec) Unidrive M200_M201 User Guide.pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
