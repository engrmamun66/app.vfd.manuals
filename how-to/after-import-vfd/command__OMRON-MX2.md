# OMRON MX2: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/OMRON/OMRON i570_mx2_users_manual_en.pdf`.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/OMRON/OMRON i570_mx2_users_manual_en.pdf" --brand "OMRON" --model "MX2 (3G3MX2)" --revision "Cat. No. I570-E2-02F" --title "MX2 Born to drive machines Model: 3G3MX2 USER'S MANUAL"

npm run import:manual -- "vfd-manuals/OMRON/OMRON i570_mx2_users_manual_en.pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
