# Mitsubishi Electric FR-E800: remove the imported manual (server)

Removes the model "FR-E800" with its manual (Connection manual, 140 pages, 317 knowledge items). Run in the project folder on the server.
Run the dry run first. If it says users have bookmarks or annotations on this manual, nothing is removed: decide first.

```bash
git pull
npm run backup
npm run -s manual:remove -- --model "FR-E800" --brand "Mitsubishi Electric"
npm run -s manual:remove -- --model "FR-E800" --brand "Mitsubishi Electric" --apply
```

No restart needed. Refresh the page. The PDF files in vfd-manuals/ stay. Import the new manual afterwards with the normal import command file.
