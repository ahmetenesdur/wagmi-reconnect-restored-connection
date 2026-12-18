# wagmi: a connection restored from storage survives `disconnect`

Minimal reproduction for `@wagmi/core` 3.6.10.

If the user connects a wallet while `reconnect` is still running and `reconnect` then finds no wallets, the connection restored from storage stays in state alongside the new one. After `disconnect()`, the restored connection becomes current and the config still reports `connected` with the old address. The restored connection's connector has no methods, so a second `disconnect()` throws.

The script simulates user actions with calls to the public API of `@wagmi/core`. It uses a `mock` connector for each wallet and shares in-memory storage across the two page loads. No timers, no network requests, no real wallet.

## What the script does

1. First visit: the user connects wallet A (`connect`).
2. Reload: a new config restores the connection from storage.
3. `reconnect` runs. The React, Vue, and Solid bindings call it on mount by default (`reconnectOnMount`). The `mock` connector returns `false` from `isAuthorized()` by default, so wallet A is skipped. A second connector, wallet B, has not finished loading its provider, so `reconnect` is still pending.
4. The user connects wallet A again (`connect`).
5. Wallet B finishes loading. Its `isAuthorized()` returns `false` as well, so `reconnect` resolves with no connections.
6. The user disconnects (`disconnect`). The call resolves.
7. The script calls `getConnectorClient()`, then calls `disconnect()` a second time. Both throw.

## Run

```sh
npm ci --ignore-scripts && npm start
```

Versions are pinned exactly: `@wagmi/core` 3.6.10 and `viem` 2.58.14. The output below is from Node 24.24.0.

## Output

```text
1. First visit: connect(walletA)
  status       connected
  address      0x00000000000000000000000000000000000000A1
  connections  walletA (live) <- current

2. Reload
  status       disconnected
  address      undefined
  connections  walletA (restored from storage, no methods) <- current

3. reconnect() is waiting for walletB
  status       reconnecting
  address      0x00000000000000000000000000000000000000A1
  connections  walletA (restored from storage, no methods) <- current

4. connect(walletA) while reconnect() is pending
  status       connected
  address      0x00000000000000000000000000000000000000A1
  connections  walletA (restored from storage, no methods), walletA (live) <- current

5. reconnect() resolved with 0 connections
  status       connected
  address      0x00000000000000000000000000000000000000A1
  connections  walletA (restored from storage, no methods), walletA (live) <- current

6. disconnect()
  status       connected
  address      0x00000000000000000000000000000000000000A1
  connections  walletA (restored from storage, no methods) <- current

7. After that
  getConnectorClient() threw TypeError: connection.connector.getChainId is not a function
  disconnect() threw TypeError: connector.disconnect is not a function
```

## Expected

| Step | Actual | Expected |
| --- | --- | --- |
| 5 | The restored connection is still listed next to the live one. | Only the live connection is left once `reconnect` has finished. |
| 6 | `status` is `connected`, the address is still reported, and the restored connection is current. | `status` is `disconnected`, no address, no connections. |
| 7 | Both calls throw a `TypeError`. | `getConnectorClient()` rejects with `ConnectorNotConnectedError`, and `disconnect()` resolves. |

Steps 1 to 4 are as expected. Without step 4, `reconnect` removes the restored connection at step 5.

## Separate browser trial

In a controlled trial with a real wallet on a local test page in Chrome, steps 1 to 7 produced the same final result as the script. This was not an application report. The trial used the Zerion extension as wallet A through wagmi's `injected` connector. A `mock` connector gated by a button on the page stood in for wallet B. Before the reload, the browser navigated from the test page to a page without wagmi. The site was removed in Zerion while that page was open. Neither page is included here.
