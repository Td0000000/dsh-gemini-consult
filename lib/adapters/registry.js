/**
 * Pluggable browser adapter registry.
 * MVP ships with Ego Browser (`ego`); future adapters (e.g. Chrome/Edge extension bridge)
 * can register into this registry without changing service/queue/UI contracts.
 */

import { EgoBrowserAdapter } from './ego.js'

export class BrowserAdapterRegistry {
  constructor() {
    this.adapters = new Map()
    this.register(new EgoBrowserAdapter())
  }

  register(adapter) {
    this.adapters.set(adapter.id, adapter)
  }

  get(id) {
    return this.adapters.get(id)
  }

  async detectAll() {
    const results = []
    for (const adapter of this.adapters.values()) {
      results.push(await adapter.detect())
    }
    return results
  }
}
