# Hitachi WJ200: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/Hitachi/Hitachi WJ200 Instruction Manual NT325DX.pdf`.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/Hitachi/Hitachi WJ200 Instruction Manual NT325DX.pdf" --brand "Hitachi" --model "WJ200" --revision "NT325DX (February 2018)" --title "WJ200 Series Inverter Instruction Manual"

npm run import:manual -- "vfd-manuals/Hitachi/Hitachi WJ200 Instruction Manual NT325DX.pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
