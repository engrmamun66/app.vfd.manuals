# ABB ACS355: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/ABB/ABB ACS355 User_s Manual 3AUA0000066143 Rev E.pdf`.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/ABB/ABB ACS355 User_s Manual 3AUA0000066143 Rev E.pdf" --brand "ABB" --model "ACS355" --revision "Rev E (2020-11-02)" --title "ACS355 drives User's manual 3AUA0000066143"

npm run import:manual -- "vfd-manuals/ABB/ABB ACS355 User_s Manual 3AUA0000066143 Rev E.pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
