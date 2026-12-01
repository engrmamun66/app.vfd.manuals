# Vacon (Danfoss) Vacon 100 INDUSTRIAL: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/Vacon (Danfoss)/Vacon (Danfoss) Vacon 100 INDUSTRIAL Application Guide AB275637269262en-000801.pdf`.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/Vacon (Danfoss)/Vacon (Danfoss) Vacon 100 INDUSTRIAL Application Guide AB275637269262en-000801.pdf" --brand "Vacon (Danfoss)" --model "Vacon 100 INDUSTRIAL" --revision "DPD00927K (FW0072V033)" --title "VACON 100 INDUSTRIAL Application Guide"

npm run import:manual -- "vfd-manuals/Vacon (Danfoss)/Vacon (Danfoss) Vacon 100 INDUSTRIAL Application Guide AB275637269262en-000801.pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
