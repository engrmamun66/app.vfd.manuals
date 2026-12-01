# Clvdrives 900 series: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/Clvdrives/900 series Inverter User Guide.pdf`.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/Clvdrives/900 series Inverter User Guide.pdf" --brand "Clvdrives" --model "900 series" --revision "V900.23.05.25.E" --title "900 Series AC Drive User Manual"

npm run import:manual -- "vfd-manuals/Clvdrives/900 series Inverter User Guide.pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
