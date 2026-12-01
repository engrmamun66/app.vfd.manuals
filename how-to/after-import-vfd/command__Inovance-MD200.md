# Inovance MD200: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/Inovance/Inovance MD200 User Guide EN C02 19012113.pdf`.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/Inovance/Inovance MD200 User Guide EN C02 19012113.pdf" --brand "Inovance" --model "MD200" --revision "C02 (January 2023)" --title "MD200 User Guide"

npm run import:manual -- "vfd-manuals/Inovance/Inovance MD200 User Guide EN C02 19012113.pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
