# L&T Sx2000: link common functions (server)

Run in the project folder on the server. The model must already be imported there.

```bash
git pull
npm run backup
npm run -s map:functions -- data/function-maps/l-t-sx2000.json
npm run -s map:functions -- data/function-maps/l-t-sx2000.json --apply
```

No restart needed. Refresh the page.
