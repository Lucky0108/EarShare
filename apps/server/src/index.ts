import { loadConfig } from './config'
import { buildApp } from './http/routes'
import { RoomManager } from './rooms/manager'
import { createStorage } from './storage'
import { attachGateway } from './ws/gateway'

const cfg = loadConfig()
const storage = createStorage(cfg)
const manager = new RoomManager(storage)
const app = buildApp(manager, storage, cfg)
attachGateway(app.server, manager)

app.listen({ port: cfg.port, host: '0.0.0.0' }).then(() => {
  console.log(`Musync server listening on :${cfg.port} (storage: ${cfg.storage.kind})`)
})

const shutdown = () => {
  manager.dispose()
  app.close().finally(() => process.exit(0))
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
