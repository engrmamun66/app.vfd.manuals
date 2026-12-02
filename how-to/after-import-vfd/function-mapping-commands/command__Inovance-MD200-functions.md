# Inovance MD200: link common functions (server)

Run in the project folder on the server. The model must already be imported there.

```bash
git pull
npm run backup
npm run -s map:functions -- data/function-maps/inovance-md200.json
npm run -s map:functions -- data/function-maps/inovance-md200.json --apply
```

No restart needed. Refresh the page.
