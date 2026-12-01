# Danfoss VLT Micro Drive FC 51: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/Danfoss/Danfoss VLT Micro Drive FC 51 Programming Guide.pdf`.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/Danfoss/Danfoss VLT Micro Drive FC 51 Programming Guide.pdf" --brand "Danfoss" --model "VLT Micro Drive FC 51" --revision "MG02C702 (12/2014)" --title "VLT Micro Drive FC 51 Programming Guide"

npm run import:manual -- "vfd-manuals/Danfoss/Danfoss VLT Micro Drive FC 51 Programming Guide.pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
