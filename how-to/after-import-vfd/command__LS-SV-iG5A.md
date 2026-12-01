# LS SV iG5A: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/LS/LS_SV-IG5A_Series_User_Manual.pdf`.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/LS/LS_SV-IG5A_Series_User_Manual.pdf" --brand "LS" --model "SV-iG5A" --title "LS SV-iG5A Series User Manual"

npm run import:manual -- "vfd-manuals/LS/LS_SV-IG5A_Series_User_Manual.pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
