import { readFileSync, writeFileSync } from 'node:fs'
const file = process.argv[2]
const raw = readFileSync(file, 'utf8')
const crlf = (raw.match(/\r\n/g) || []).length
const totalNl = (raw.match(/\n/g) || []).length
const useCrlf = crlf > totalNl - crlf
let src = raw.replace(/\r\n/g, '\n')
const edits = JSON.parse(readFileSync(process.argv[3], 'utf8'))
for (const [i, e] of edits.entries()) {
  const hits = src.split(e.find).length - 1
  if (hits === 0) { console.error(`EDIT ${i + 1} NOT FOUND:\n---\n${e.find.slice(0, 220)}\n---`); process.exit(1) }
  if (hits !== 1) { console.error(`EDIT ${i + 1} NOT UNIQUE (${hits} matches)`); process.exit(1) }
  const before = src
  src = src.replace(e.find, () => e.replace)
  if (src === before) { console.error(`EDIT ${i + 1} CHANGED NOTHING`); process.exit(1) }
}
writeFileSync(file, useCrlf ? src.replace(/\n/g, '\r\n') : src)
console.log(`applied ${edits.length} edits to ${file} (${useCrlf ? 'CRLF' : 'LF'})`)
