import { fingerprint } from '../engine/probe.mjs'

// Definitions are sanitized with the same rules as inspect before hashing.
export function bindCatalog(protocol,server,entries) {
  const hashes = [...entries].sort(([a],[b])=>a<b?-1:a>b?1:0)
  return {
    protocol,
    identityHash:fingerprint({name:server.name,version:server.version}),
    namesHash:fingerprint(hashes.map(([name])=>name)),
    definitionsHash:fingerprint(hashes)
  }
}

export function mismatch(approved,live) {
  if (approved.protocol!==live.protocol) return 'PROTOCOL_CHANGED'
  if (approved.identityHash!==live.identityHash) return 'SERVER_CHANGED'
  if (approved.namesHash!==live.namesHash) return 'TOOL_SET_CHANGED'
  if (approved.definitionsHash!==live.definitionsHash) return 'TOOL_DEFINITION_CHANGED'
  return null
}
