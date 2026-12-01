# Inovance MD520: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/Inovance/Inovance MD520 Function Guide EN A00 19011717.pdf`.

This is a large manual (1690 pages, 4549 parameters): the import takes about 4 minutes and `approve:all` about 1 minute.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/Inovance/Inovance MD520 Function Guide EN A00 19011717.pdf" --brand "Inovance" --model "MD520" --revision "A00" --title "MD520 Function Guide"

npm run import:manual -- "vfd-manuals/Inovance/Inovance MD520 Function Guide EN A00 19011717.pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
