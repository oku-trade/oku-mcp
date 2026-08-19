import { spawn } from "node:child_process";
import { privateKeyToAccount } from "viem/accounts";
import { buildL1TypedData, type L1SignOptions } from "./hyperliquid.js";
import type { SignerConfig } from "./config.js";

export interface SignResult {
  signature: string;
  nonce: string;
}

export interface Signer {
  /** Sign an action payload (the action_json string from create_action). */
  sign(actionJson: string, opts?: L1SignOptions): Promise<SignResult>;
  /** The address of the signing key. */
  address: string;
}

/**
 * Create a signer from configuration.
 * Returns undefined if no signer is configured.
 */
export function createSigner(config?: SignerConfig): Signer | undefined {
  if (!config) return undefined;

  switch (config.type) {
    case "private_key":
      return createPrivateKeySigner(config.private_key);
    case "command":
      return createCommandSigner(config.command);
    case "http":
      return createHttpSigner(config.url);
  }
}

function createPrivateKeySigner(key: string): Signer {
  const hexKey = key.startsWith("0x") ? key : `0x${key}`;
  const account = privateKeyToAccount(hexKey as `0x${string}`);

  return {
    address: account.address,
    async sign(actionJson: string, opts: L1SignOptions = {}): Promise<SignResult> {
      const nonce = BigInt(Date.now());
      const typedData = buildL1TypedData(parseAction(actionJson), nonce, opts);
      const signature = await account.signTypedData(typedData);
      return { signature, nonce: nonce.toString() };
    },
  };
}

function createCommandSigner(command: string): Signer {
  return {
    address: "external",
    async sign(actionJson: string, opts: L1SignOptions = {}): Promise<SignResult> {
      const { payload, nonce } = buildExternalPayload(actionJson, opts);
      // The command reads the payload on stdin and prints { signature, nonce }.
      const stdout = await runCommand(command, JSON.stringify(payload));
      const parsed = parseSignerResponse(stdout.trim());
      return { signature: parsed.signature, nonce: parsed.nonce || nonce };
    },
  };
}

function createHttpSigner(url: string): Signer {
  return {
    address: "external",
    async sign(actionJson: string, opts: L1SignOptions = {}): Promise<SignResult> {
      const { payload, nonce } = buildExternalPayload(actionJson, opts);
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        throw new Error(`Signer HTTP endpoint returned ${res.status}: ${await res.text()}`);
      }

      const parsed = (await res.json()) as { signature: string; nonce?: string };
      return { signature: parsed.signature, nonce: parsed.nonce || nonce };
    },
  };
}

/**
 * Payload handed to external signers. It carries the raw action and nonce as
 * before, plus the resolved EIP-712 typed data so a signer does not have to
 * reimplement the phantom agent derivation itself.
 */
function buildExternalPayload(actionJson: string, opts: L1SignOptions) {
  const nonce = BigInt(Date.now());
  const typedData = buildL1TypedData(parseAction(actionJson), nonce, opts);

  return {
    nonce: nonce.toString(),
    payload: {
      action_json: actionJson,
      nonce: nonce.toString(),
      vault_address: opts.vaultAddress,
      typed_data: typedData,
    },
  };
}

/**
 * Run a signer command, write the payload to its stdin, and resolve with its
 * stdout. Kept async so a slow signer (a hardware wallet prompt, say) does not
 * block the server's event loop.
 */
function runCommand(command: string, input: string, timeoutMs = 30000): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, { shell: true });
    let stdout = "";
    let stderr = "";

    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Signer command timed out after ${timeoutMs}ms: ${command}`));
    }, timeoutMs);

    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));

    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve(stdout);
      } else {
        reject(new Error(`Signer command exited with ${code}: ${stderr.trim()}`));
      }
    });

    child.stdin.end(input);
  });
}

function parseAction(actionJson: string): unknown {
  try {
    return JSON.parse(actionJson);
  } catch (err) {
    throw new Error(`create_action returned action_json that is not valid JSON: ${actionJson}`);
  }
}

function parseSignerResponse(raw: string): { signature: string; nonce?: string } {
  let parsed: { signature?: string; nonce?: string };
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Signer returned output that is not valid JSON: ${raw}`);
  }
  if (!parsed.signature) {
    throw new Error(`Signer response is missing a signature: ${raw}`);
  }
  return { signature: parsed.signature, nonce: parsed.nonce };
}
