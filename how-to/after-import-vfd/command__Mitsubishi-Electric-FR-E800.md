# Mitsubishi Electric FR-E800: server commands

Run in the project folder on the server. The PDF must already be at `vfd-manuals/Mitsubishi Electric/Mitsubishi Electric FR-E800 Instruction Manual (Connection) IB(NA)-0600865ENG-C (no full p.pdf`.

```bash
git pull
npm run backup

npm run manual:new -- "vfd-manuals/Mitsubishi Electric/Mitsubishi Electric FR-E800 Instruction Manual (Connection) IB(NA)-0600865ENG-C (no full p.pdf" --brand "Mitsubishi Electric" --model "FR-E800" --revision "Version C (28.10.2020)" --title "FR-E800 Instruction Manual (Connection) (200V / 400V CLASS)"

npm run import:manual -- "vfd-manuals/Mitsubishi Electric/Mitsubishi Electric FR-E800 Instruction Manual (Connection) IB(NA)-0600865ENG-C (no full p.pdf"
npm run approve:all
npm run verify:records -- --apply
npm run topics:pages -- --apply
```

No restart needed. Refresh the page.
