# Hyundai N700E: link common functions (server)

Run in the project folder on the server. The model must already be imported there.

```bash
git pull
npm run backup
npm run -s map:functions -- data/function-maps/hyundai-n700e.json
npm run -s map:functions -- data/function-maps/hyundai-n700e.json --apply
```

No restart needed. Refresh the page.
