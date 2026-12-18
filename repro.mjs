// The user connects a wallet while `reconnect` is running. `reconnect` then
// returns no connections, but the connection restored from storage stays in
// state. After the user disconnects, the restored connection becomes current.
// The config still reports `'connected'`, but the connector has no methods.
//
// The script simulates user actions with calls to the public API of
// `@wagmi/core` and uses a `mock` connector for each wallet. No timers,
// no network requests, no real wallet.

import {
  connect,
  createConfig,
  createConnector,
  createStorage,
  disconnect,
  getConnection,
  getConnectorClient,
  mock,
  reconnect,
} from '@wagmi/core'
import { http } from 'viem'
import { mainnet } from 'viem/chains'

const address = '0x00000000000000000000000000000000000000a1'

/** `mock` with its own `id`. If supplied, `load()` must resolve before `getProvider()` continues. */
function wallet(id, load) {
  return createConnector((config) => {
    const connector = mock({ accounts: [address] })(config)
    return {
      ...connector,
      id,
      name: id,
      async getProvider(parameters) {
        await load?.()
        return connector.getProvider(parameters)
      },
    }
  })
}

function deferred() {
  let resolve
  const promise = new Promise((done) => {
    resolve = done
  })
  return { promise, resolve }
}

/** Resolves once the config has restored the state persisted by the previous page load. */
function restored(config) {
  return new Promise((resolve) => {
    const unsubscribe = config.subscribe(
      (state) => state.current,
      () => {
        unsubscribe()
        resolve()
      },
    )
  })
}

function show(step, config) {
  const { connections, current, status } = config.state
  const list = [...connections.values()].map(({ connector }) => {
    const kind = connector.disconnect ? 'live' : 'restored from storage, no methods'
    return `${connector.id} (${kind})${connector.uid === current ? ' <- current' : ''}`
  })
  console.log(`\n${step}`)
  console.log(`  status       ${status}`)
  console.log(`  address      ${getConnection(config).address}`)
  console.log(`  connections  ${list.join(', ') || 'none'}`)
}

async function attempt(call, run) {
  const outcome = await run().then(
    () => 'resolved',
    (error) => `threw ${error.name}: ${error.message}`,
  )
  console.log(`  ${call} ${outcome}`)
}

// Both page loads use the same storage.
const items = new Map()
const parameters = {
  chains: [mainnet],
  multiInjectedProviderDiscovery: false,
  storage: createStorage({
    storage: {
      getItem: (key) => items.get(key),
      removeItem: (key) => void items.delete(key),
      setItem: (key, value) => void items.set(key, value),
    },
  }),
  transports: { [mainnet.id]: http() },
}

// 1. First visit. The user connects wallet A.
const firstVisit = createConfig({ ...parameters, connectors: [wallet('walletA')] })
await connect(firstVisit, { connector: firstVisit.connectors[0] })
show('1. First visit: connect(walletA)', firstVisit)

// 2. Reload. The new config restores the connection from storage. Wallet B is
//    a second connector whose provider is slow to load.
const startedLoading = deferred()
const finishedLoading = deferred()
const config = createConfig({
  ...parameters,
  connectors: [
    wallet('walletA'),
    wallet('walletB', () => {
      startedLoading.resolve()
      return finishedLoading.promise
    }),
  ],
})
await restored(config)
show('2. Reload', config)

// 3. `reconnect` runs. The React, Vue, and Solid bindings call it on mount by
//    default (`reconnectOnMount`). The `mock` connector returns `false` from
//    `isAuthorized()` by default, so wallet A is skipped. Wallet B is still
//    loading.
const reconnecting = reconnect(config)
await startedLoading.promise
show('3. reconnect() is waiting for walletB', config)

// 4. Meanwhile the user connects wallet A again.
await connect(config, { connector: config.connectors[0] })
show('4. connect(walletA) while reconnect() is pending', config)

// 5. Wallet B finishes loading. Its `isAuthorized()` returns `false` as well,
//    so `reconnect` resolves with no connections.
finishedLoading.resolve()
const reconnected = await reconnecting
show(`5. reconnect() resolved with ${reconnected.length} connections`, config)

// 6. The user disconnects.
await disconnect(config)
show('6. disconnect()', config)

// 7. The config still reports the address, and the connection cannot be used
//    or removed by these calls.
console.log('\n7. After that')
await attempt('getConnectorClient()', () => getConnectorClient(config))
await attempt('disconnect()', () => disconnect(config))
