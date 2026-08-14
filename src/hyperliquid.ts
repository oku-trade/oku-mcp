/**
 * Hyperliquid L1 action signing.
 *
 * Hyperliquid does not sign the action payload directly. It derives a "phantom
 * agent" from the action and signs that via EIP-712:
 *
 *   1. msgpack-encode the action object (field order is significant)
 *   2. append the nonce as 8 bytes, big endian
 *   3. append 0x00, or 0x01 followed by the 20-byte vault address
 *   4. if an expiry is set, append 0x00 followed by 8 bytes, big endian
 *   5. keccak256 the result -> connectionId
 *   6. sign { source, connectionId } under the "Exchange" domain on chain 1337
 *
 * The signing chain id is always 1337 regardless of the network being traded
 * on; `source` is what separates mainnet ("a") from testnet ("b").
 *
 * Reference: hyperliquid-dex/hyperliquid-python-sdk, hyperliquid/utils/signing.py
 */

import { encode } from "@msgpack/msgpack";
import { keccak256, hexToBytes, type Hex } from "viem";

export const EXCHANGE_DOMAIN = {
  name: "Exchange",
  version: "1",
  chainId: 1337,
  verifyingContract: "0x0000000000000000000000000000000000000000",
} as const;

export const AGENT_TYPES = {
  Agent: [
    { name: "source", type: "string" },
    { name: "connectionId", type: "bytes32" },
  ],
} as const;

export interface L1SignOptions {
  /** Sub-account or vault to trade on behalf of. */
  vaultAddress?: string;
  /** Optional action expiry, ms since epoch. */
  expiresAfter?: number;
  /** False when trading against Hyperliquid testnet. Defaults to true. */
  isMainnet?: boolean;
}

/**
 * Hash an action into the connectionId that gets signed.
 *
 * `action` must preserve the field order the exchange expects. Parsing the
 * server's action_json with JSON.parse is safe here: JS objects keep string
 * keys in insertion order, and Hyperliquid actions have no numeric keys.
 */
export function actionHash(
  action: unknown,
  nonce: bigint,
  vaultAddress?: string,
  expiresAfter?: number
): Hex {
  const chunks: Uint8Array[] = [encode(action), uint64BigEndian(nonce)];

  if (vaultAddress) {
    chunks.push(Uint8Array.of(0x01), hexToBytes(normalizeAddress(vaultAddress)));
  } else {
    chunks.push(Uint8Array.of(0x00));
  }

  if (expiresAfter !== undefined) {
    chunks.push(Uint8Array.of(0x00), uint64BigEndian(BigInt(expiresAfter)));
  }

  return keccak256(concatBytes(chunks));
}

/**
 * Build the EIP-712 payload for an L1 action. Pass the result straight to
 * viem's signTypedData.
 */
export function buildL1TypedData(action: unknown, nonce: bigint, opts: L1SignOptions = {}) {
  const connectionId = actionHash(action, nonce, opts.vaultAddress, opts.expiresAfter);

  return {
    domain: EXCHANGE_DOMAIN,
    types: AGENT_TYPES,
    primaryType: "Agent" as const,
    message: {
      source: opts.isMainnet === false ? "b" : "a",
      connectionId,
    },
  };
}

function uint64BigEndian(value: bigint): Uint8Array {
  if (value < 0n || value > 0xffffffffffffffffn) {
    throw new Error(`Value out of uint64 range: ${value}`);
  }
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, value, false);
  return bytes;
}

function normalizeAddress(address: string): Hex {
  const hex = address.startsWith("0x") ? address : `0x${address}`;
  if (!/^0x[0-9a-fA-F]{40}$/.test(hex)) {
    throw new Error(`Invalid address: ${address}`);
  }
  return hex as Hex;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
