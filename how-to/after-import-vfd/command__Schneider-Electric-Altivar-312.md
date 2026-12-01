# Schneider Electric Altivar 312: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/Altivar/VFD_ATV312_programming_manual.pdf`.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/Altivar/VFD_ATV312_programming_manual.pdf" --brand "Schneider Electric" --model "Altivar 312" --revision "BBV46385 06/2010" --title "Altivar 312 Variable speed drives for asynchronous motors Programming manual"

npm run import:manual -- "vfd-manuals/Altivar/VFD_ATV312_programming_manual.pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
