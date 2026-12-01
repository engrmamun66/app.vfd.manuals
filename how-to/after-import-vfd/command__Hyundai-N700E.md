# Hyundai N700E: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/Hyundai/Hyundai N700E N700E Instruction Manual v07.pdf`.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/Hyundai/Hyundai N700E N700E Instruction Manual v07.pdf" --brand "Hyundai" --model "N700E" --revision "v07 (DOC. NO HHIS-WZ-PE-086(07))" --title "N700E Instruction Manual"

npm run import:manual -- "vfd-manuals/Hyundai/Hyundai N700E N700E Instruction Manual v07.pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
