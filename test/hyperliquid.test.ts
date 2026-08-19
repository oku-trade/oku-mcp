import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { privateKeyToAccount } from "viem/accounts";
import { actionHash, buildL1TypedData } from "../src/hyperliquid.js";

/**
 * Golden vectors generated with the official hyperliquid-python-sdk:
 *
 *   from eth_account import Account
 *   from hyperliquid.utils.signing import action_hash, sign_l1_action
 *   wallet = Account.from_key(TEST_KEY)
 *   action_hash(action, vault, nonce, expires)
 *   sign_l1_action(wallet, action, vault, nonce, expires, is_mainnet)
 *
 * If these ever stop matching, our phantom agent derivation has drifted from
 * what the exchange expects and every signed action will be rejected.
 */
const TEST_KEY = "0x1111111111111111111111111111111111111111111111111111111111111111";

const VECTORS = [
  {
    name: "limit order gtc",
    action: {"type":"order","orders":[{"a":0,"b":true,"p":"29792","s":"0.0147","r":false,"t":{"limit":{"tif":"Gtc"}}}],"grouping":"na"},
    nonce: 1749000000000n,
    vaultAddress: undefined,
    expiresAfter: undefined,
    isMainnet: true,
    hash: "0x02bdabd18dcb1654b29682169e245438045590e36891c3fda9358f8bf591b26f",
    signature: "0xe3e7ad3591cad71072b568e3ba2ee484af58363a86c737ce6367642e15ea2a8a3407a00898781354ea3e209351f73e26fdcd97c285febc35f1030da68750d98e1b",
  },
  {
    name: "market order ioc testnet",
    action: {"type":"order","orders":[{"a":5,"b":false,"p":"0","s":"1.5","r":true,"t":{"limit":{"tif":"Ioc"}}}],"grouping":"na"},
    nonce: 1749000000123n,
    vaultAddress: undefined,
    expiresAfter: undefined,
    isMainnet: false,
    hash: "0xad17da898ea597ac4b157aeed3302b2bec2c83a2eb2e9f51d475ea3a9263ced5",
    signature: "0x68c7cd369f74eb6468aa3983ed94585ee2cdd1827059d23c432557aa73391dc526b80d3e6d3918eab258372074d04a5d91c26e8149bfd7277a0dcf7cb9b6baea1c",
  },
  {
    name: "trigger order with cloid",
    action: {"type":"order","orders":[{"a":1,"b":true,"p":"2000","s":"0.5","r":false,"t":{"trigger":{"isMarket":true,"triggerPx":"1950","tpsl":"sl"}},"c":"0x00000000000000000000000000000001"}],"grouping":"normalTpsl"},
    nonce: 1749000001000n,
    vaultAddress: undefined,
    expiresAfter: undefined,
    isMainnet: true,
    hash: "0x7e6e976babea13252301bc943e2eee8ffdd7f0f3a718c55a2e0cea33b7e52de4",
    signature: "0xf96bedc0850c148289c965b53d722097b6a4874a071e618577c98be6a479387c6075c227d6adf5caeeb359d012f1a28ef26bd7503f973554dc496a413f1e2e271b",
  },
  {
    name: "batch order with vault",
    action: {"type":"order","orders":[{"a":0,"b":true,"p":"100","s":"1","r":false,"t":{"limit":{"tif":"Alo"}}},{"a":0,"b":true,"p":"99","s":"2","r":false,"t":{"limit":{"tif":"Alo"}}}],"grouping":"na"},
    nonce: 1749000002000n,
    vaultAddress: "0x1234567890abcdef1234567890abcdef12345678",
    expiresAfter: undefined,
    isMainnet: true,
    hash: "0xe674c38a82a9170d2593cc85183fce68e70a9acdc06e8f7c47f3476f70921f10",
    signature: "0x8868885e86da04e1cb9685ebce7d185a98356209d69f7f1b2c4e9b06dec3adc36bed72b43b0dc6a3c291966674bd191b56d911eeb0a8ffabb3d76391fdc3fdc41c",
  },
  {
    name: "cancel",
    action: {"type":"cancel","cancels":[{"a":0,"o":123456789},{"a":3,"o":987654321}]},
    nonce: 1749000003000n,
    vaultAddress: undefined,
    expiresAfter: undefined,
    isMainnet: true,
    hash: "0xd61479bf48f65240588053bbc1a1661d9c340ab45a47194204c3cbf9e51e7d19",
    signature: "0xac08e637753b94ca2b2d252819ff08f4cfb37ebe6e2e26bc0d2890649b930cf370308703b33a7ca2c057be11beea1b799b899116a8f29303fe766323a72cf3b21c",
  },
  {
    name: "update leverage",
    action: {"type":"updateLeverage","asset":1,"isCross":true,"leverage":10},
    nonce: 1749000004000n,
    vaultAddress: undefined,
    expiresAfter: undefined,
    isMainnet: true,
    hash: "0x1aa72562759f90b6a9d7364ee473a6b591e3b23fbb9b2c39f8a1fc7bec4e651a",
    signature: "0x2a489fd78eb4111d073e1fda524c49bf9cadf81f7b551360c8235e06006aee4b3524202fe1360c239d501433f5976b6a3f7fb7f920ee3b7aae826096ec4a4fac1b",
  },
  {
    name: "update isolated margin negative",
    action: {"type":"updateIsolatedMargin","asset":2,"isBuy":true,"ntli":-5000000},
    nonce: 1749000005000n,
    vaultAddress: undefined,
    expiresAfter: undefined,
    isMainnet: true,
    hash: "0x59f719efa96589262926723e1082e456cbea7b353033fbbceb99d3582ccc072f",
    signature: "0x62b09dc768b7f2daa345418416471ffe0842ff4c824b8fafeb8f398fc8933d6f0c6f7e0ca1792af639826eac2148dc62ee8d49dcc2e8d884b85151c15dc05f0f1c",
  },
  {
    name: "twap",
    action: {"type":"twapOrder","twap":{"a":0,"b":true,"s":"10","r":false,"m":30,"t":false}},
    nonce: 1749000006000n,
    vaultAddress: undefined,
    expiresAfter: undefined,
    isMainnet: true,
    hash: "0x22b839aec13594f70ffc7bc5aa93d66b28b9f2a59a548d89029f742355c447fd",
    signature: "0x293597bef42691b901ef2e34135878f6110cc68dc063b6b5f060a2f3331786125f9026e4e099e3af0f96319d3a2475a993db4277acf39d8499fa2696c0055fdc1c",
  },
  {
    name: "order with expiry",
    action: {"type":"order","orders":[{"a":0,"b":true,"p":"50000","s":"0.01","r":false,"t":{"limit":{"tif":"Gtc"}}}],"grouping":"na"},
    nonce: 1749000007000n,
    vaultAddress: undefined,
    expiresAfter: 1749000060000,
    isMainnet: true,
    hash: "0x076b1dfa4ad6f3c2374aa28aad2e4ae7147a5f3c0001429f30b3459ec02b88a0",
    signature: "0x8018fd3f9d99dd3a1a8d4af4d4bc16d8c8a87c25f6ca2fb8e6619a522a6fc8a80f5bb21a08cfe07516aa97a538daa6506c8383a67f89f70d923e359affd244201b",
  },
  {
    name: "vault and expiry together",
    action: {"type":"cancel","cancels":[{"a":7,"o":42}]},
    nonce: 1749000008000n,
    vaultAddress: "0xabcdefabcdefabcdefabcdefabcdefabcdefabcd",
    expiresAfter: 1749000090000,
    isMainnet: false,
    hash: "0x30200179373a9410eb2cb112f4abe83fa344ce47efcd742155da80884d40d195",
    signature: "0x4c477854d7f5edc8454934481a4d94e5ebba1443e6decfbcbddff0aa49be5dbb2bfd06a12c73599f839d3533eb8693332062b8edffdbf3cf63df2c4855a8d0b71b",
  },
  {
    name: "float and unicode edge",
    action: {"type":"noop","ratio":0.5,"big":4294967296,"label":"türkçe ✓","empty":{},"list":[]},
    nonce: 1749000009000n,
    vaultAddress: undefined,
    expiresAfter: undefined,
    isMainnet: true,
    hash: "0xcab8c5e787e42545f2591ce860fadd452bf5cdd354264da901cca8cd2f39eef3",
    signature: "0xa359bbff972d81b9f590a976605a4dbea745786f47ee1120f7ce39d796dcd3c85a0225676710bd27de007ec6349b5066504a0168449e38ce48ec6f961c5e3cea1c",
  },
] as const;

describe("hyperliquid L1 action signing", () => {
  const account = privateKeyToAccount(TEST_KEY);

  it("derives the test account the vectors were generated with", () => {
    assert.equal(account.address, "0x19E7E376E7C213B7E7e7e46cc70A5dD086DAff2A");
  });

  for (const v of VECTORS) {
    it(`matches the reference hash for: ${v.name}`, () => {
      const hash = actionHash(v.action, v.nonce, v.vaultAddress, v.expiresAfter);
      assert.equal(hash, v.hash);
    });

    it(`matches the reference signature for: ${v.name}`, async () => {
      const typedData = buildL1TypedData(v.action, v.nonce, {
        vaultAddress: v.vaultAddress,
        expiresAfter: v.expiresAfter,
        isMainnet: v.isMainnet,
      });
      const signature = await account.signTypedData(typedData);
      assert.equal(signature.toLowerCase(), v.signature.toLowerCase());
    });
  }

  it("uses source b for testnet and a for mainnet", () => {
    const action = { type: "noop" };
    assert.equal(buildL1TypedData(action, 1n, { isMainnet: true }).message.source, "a");
    assert.equal(buildL1TypedData(action, 1n, { isMainnet: false }).message.source, "b");
    assert.equal(buildL1TypedData(action, 1n).message.source, "a");
  });

  it("signs over the fixed exchange domain regardless of network", () => {
    const domain = buildL1TypedData({ type: "noop" }, 1n, { isMainnet: false }).domain;
    assert.equal(domain.chainId, 1337);
    assert.equal(domain.name, "Exchange");
    assert.equal(domain.verifyingContract, "0x0000000000000000000000000000000000000000");
  });

  it("changes the hash when the nonce changes", () => {
    const action = { type: "cancel", cancels: [{ a: 0, o: 1 }] };
    assert.notEqual(actionHash(action, 1n), actionHash(action, 2n));
  });

  it("rejects a nonce outside uint64", () => {
    assert.throws(() => actionHash({ type: "noop" }, -1n), /uint64/);
  });

  it("rejects a malformed vault address", () => {
    assert.throws(() => actionHash({ type: "noop" }, 1n, "0xnope"), /Invalid address/);
  });
});
