# Fuji Electric FRENIC Multi: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/Fuji/FRENIC-Multi-instruction-manual.pdf`.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/Fuji/FRENIC-Multi-instruction-manual.pdf" --brand "Fuji Electric" --model "FRENIC-Multi" --revision "INR-SI47-1094c-E" --title "Instruction Manual - High Performance Compact Inverter FRENIC-Multi"

npm run import:manual -- "vfd-manuals/Fuji/FRENIC-Multi-instruction-manual.pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
