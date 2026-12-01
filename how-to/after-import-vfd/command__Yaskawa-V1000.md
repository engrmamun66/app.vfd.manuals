# Yaskawa V1000: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/Yaskawa/Yaskawa-V1000-CIMR-VC-Guide -- heavy.pdf`.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/Yaskawa/Yaskawa-V1000-CIMR-VC-Guide -- heavy.pdf" --brand "Yaskawa" --model "V1000" --revision "SIEP C710606 18C" --title "YASKAWA AC Drive - V1000 Technical Manual"

npm run import:manual -- "vfd-manuals/Yaskawa/Yaskawa-V1000-CIMR-VC-Guide -- heavy.pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
