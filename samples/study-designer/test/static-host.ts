import { readFileSync, readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'

// No development server, source tree or catch-all route. Workers inherit the same
// connection policy as the page because their scripts carry the header too.
export async function serveBuild() {
  const dist = new URL('../dist/', import.meta.url)
  const files = new Map<string, { type: string; body: Buffer }>()
  const html = readFileSync(new URL('index.html', dist))
  for (const path of ['/', '/power', '/causal']) files.set(path, { type: 'text/html', body: html })
  for (const name of readdirSync(new URL('assets/', dist))) {
    if (!name.endsWith('.js') && !name.endsWith('.css')) continue
    const type = name.endsWith('.js') ? 'text/javascript' : 'text/css'
    files.set('/assets/' + name, { type, body: readFileSync(new URL('assets/' + name, dist)) })
  }

  const server = createServer((request, response) => {
    const file = files.get(request.url ?? '')
    if (request.method !== 'GET') response.writeHead(405).end()
    else if (!file) response.writeHead(404).end()
    else {
      response.writeHead(200, {
        'Content-Type': file.type + '; charset=utf-8',
        'Content-Security-Policy': "connect-src 'none'; form-action 'none'; worker-src 'self'",
      })
      response.end(file.body)
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('The static server did not start.')
  const baseURL = 'http://127.0.0.1:' + address.port
  const allowed = new Set(Array.from(files.keys(), (path) => baseURL + path))
  return {
    baseURL,
    allowed,
    async close() {
      server.close()
      await once(server, 'close')
    },
  }
}
