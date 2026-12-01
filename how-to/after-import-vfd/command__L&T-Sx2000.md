# L&T Sx2000: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/L_T/L_T SX2000 LT-SX2000 Manual (title unconfirmed).pdf`.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/L_T/L_T SX2000 LT-SX2000 Manual (title unconfirmed).pdf" --brand "L&T" --model "Sx2000" --title "Sx2000 AC Drive (0.4kW HD - 30kW ND)"

npm run import:manual -- "vfd-manuals/L_T/L_T SX2000 LT-SX2000 Manual (title unconfirmed).pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
