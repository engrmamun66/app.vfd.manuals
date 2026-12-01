# Veichi AC300: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/Veichi/Veichi AC300 AC300 Manual v1.3.1.pdf`.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/Veichi/Veichi AC300 AC300 Manual v1.3.1.pdf" --brand "Veichi" --model "AC300" --revision "V1.3" --title "AC300 Series Vector Control Inverter Manual"

npm run import:manual -- "vfd-manuals/Veichi/Veichi AC300 AC300 Manual v1.3.1.pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
