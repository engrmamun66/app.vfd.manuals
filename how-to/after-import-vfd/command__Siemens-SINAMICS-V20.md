# Siemens SINAMICS V20: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/Sciemence/v20_operating_instructions_complete_en-US_en-US.pdf`.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/Sciemence/v20_operating_instructions_complete_en-US_en-US.pdf" --brand "Siemens" --model "SINAMICS V20" --revision "09/2014, A5E34559884" --title "SINAMICS V20 Inverter Operating Instructions"

npm run import:manual -- "vfd-manuals/Sciemence/v20_operating_instructions_complete_en-US_en-US.pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
