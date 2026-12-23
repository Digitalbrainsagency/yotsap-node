// Compares test/contract.json with the live API description. "--write" updates the file; a path or URL may replace the live one.
import { readFile, writeFile } from 'node:fs/promises'

const args = process.argv.slice(2)
const source = args.find((a) => a !== '--write') ?? 'https://api.yotsap.com/v1/openapi.json?lang=en'
const file = new URL('../test/contract.json', import.meta.url)

const load = async () => {
  if (!source.startsWith('https://')) return JSON.parse(await readFile(source, 'utf8'))
  const response = await fetch(source, { signal: AbortSignal.timeout(20_000) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

const spec = await load()
const operations = {}
const errors = {}
for (const [path, item] of Object.entries(spec.paths)) {
  for (const [method, op] of Object.entries(item)) {
    if (op.tags?.includes('reference')) continue
    const schema = op.requestBody?.content['application/json'].schema
    const query = op.parameters ?? []
    operations[op.operationId] = {
      method: method.toUpperCase(),
      path,
      params: (schema ? Object.keys(schema.properties) : query.map((p) => p.name)).sort(),
      required: (schema ? (schema.required ?? []) : query.filter((p) => p.required).map((p) => p.name)).sort(),
      mimetypes: schema?.properties.mimetype?.enum,
    }
    for (const [status, response] of Object.entries(op.responses)) {
      for (const code of Object.keys(response.content?.['application/json']?.examples ?? {})) errors[code] = Number(status)
    }
  }
}
const contract = `${JSON.stringify({ operations, errors: Object.fromEntries(Object.entries(errors).sort()) }, null, 2)}\n`

if (args.includes('--write')) {
  await writeFile(file, contract)
  console.log('test/contract.json updated')
} else {
  const known = JSON.parse(await readFile(file, 'utf8'))
  const live = JSON.parse(contract)
  const diff = ['operations', 'errors'].flatMap((part) =>
    [...new Set([...Object.keys(known[part]), ...Object.keys(live[part])])]
      .filter((k) => JSON.stringify(known[part][k]) !== JSON.stringify(live[part][k]))
      .map((k) => `${part}.${k}: ${!live[part][k] ? 'missing from the API' : !known[part][k] ? 'missing from the library' : 'different'}`),
  )
  if (diff.length) {
    console.error(`The library does not match the API:\n${diff.join('\n')}`)
    process.exit(1)
  }
  console.log('The library matches the API')
}
