# Delta VFD EL: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/Delta/Delta-VFD-EL-Series-Users-Manual.pdf`.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/Delta/Delta-VFD-EL-Series-Users-Manual.pdf" --brand "Delta" --model "VFD-EL" --revision "Revision 2016/03, 6ELE, V1.14" --title "VFD-EL Series User Manual"

npm run import:manual -- "vfd-manuals/Delta/Delta-VFD-EL-Series-Users-Manual.pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
