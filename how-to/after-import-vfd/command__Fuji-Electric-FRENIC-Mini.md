# Fuji Electric FRENIC Mini: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/FRENIC/FRENIC-Mini-C2-instruction-manual.pdf`.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/FRENIC/FRENIC-Mini-C2-instruction-manual.pdf" --brand "Fuji Electric" --model "FRENIC-Mini (FRN0001 to 0020C2S-2, FRN0002 to 0011C2S-4, FRN0001 to 0012C2S-7)" --revision "INR-SI47-1729a-E" --title "Instruction Manual - Compact Inverter FRENIC-Mini"

npm run import:manual -- "vfd-manuals/FRENIC/FRENIC-Mini-C2-instruction-manual.pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
