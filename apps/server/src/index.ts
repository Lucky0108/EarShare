import { loadConfig } from './config'
import { buildApp } from './http/routes'
import { resolveImports } from './imports/setup'
import { RoomManager } from './rooms/manager'
import { createStorage } from './storage'
import { attachGateway } from './ws/gateway'

const cfg = loadConfig()
const storage = createStorage(cfg)
const manager = new RoomManager(storage)
const imports = await resolveImports(cfg, { manager, storage })
const app = buildApp(manager, storage, cfg, { importsEnabled: !!imports })
attachGateway(app.server, manager, { imports: imports?.service })

app.listen({ port: cfg.port, host: '0.0.0.0' }).then(() => {
  console.log(`EarShare server listening on :${cfg.port} (storage: ${cfg.storage.kind}, link imports: ${imports ? 'on' : 'off'})`)
})

const shutdown = () => {
  manager.dispose()
  app.close().finally(() => process.exit(0))
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
