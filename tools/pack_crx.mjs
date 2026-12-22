import crypto from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CRX_MAGIC = Buffer.from("Cr24", "ascii");
const CRX_VERSION = 3;
const CRX_SIGNED_DATA_PREFIX = Buffer.from("CRX3 SignedData\0", "ascii");
const DEFAULT_KEY_PATH = resolve(process.cwd(), "extension/keys/bcsapp.pem");

function encodeVarint(value) {
  const bytes = [];
  let v = value >>> 0;
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.push(v);
  return Buffer.from(bytes);
}

function readVarint(buf, offset) {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (pos < buf.length) {
    const byte = buf[pos++];
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { value: result >>> 0, nextOffset: pos };
    }
    shift += 7;
    if (shift > 35) throw new Error("Varint overflow in CRX header");
  }
  throw new Error("Truncated varint in CRX header");
}

function pbFieldBytes(fieldNumber, payload) {
  const tag = (fieldNumber << 3) | 2;
  return Buffer.concat([encodeVarint(tag), encodeVarint(payload.length), payload]);
}

function parsePbFields(buf) {
  const fields = [];
  let offset = 0;
  while (offset < buf.length) {
    const { value: tag, nextOffset: afterTag } = readVarint(buf, offset);
    const fieldNumber = tag >>> 3;
    const wireType = tag & 0x07;
    if (wireType !== 2) {
      throw new Error(`Unsupported protobuf wire type ${wireType} for field ${fieldNumber}`);
    }
    const { value: len, nextOffset: afterLen } = readVarint(buf, afterTag);
    const end = afterLen + len;
    if (end > buf.length) {
      throw new Error(`Truncated protobuf field ${fieldNumber}`);
    }
    fields.push({ fieldNumber, value: buf.subarray(afterLen, end) });
    offset = end;
  }
  return fields;
}

/** Convert 16-byte CRX ID into 32-char Chrome Extension ID (a..p). */
export function crxIdToExtensionId(crxIdBuf) {
  const alphabet = "abcdefghijklmnop";
  let out = "";
  for (const byte of crxIdBuf) {
    out += alphabet[(byte >>> 4) & 0x0f];
    out += alphabet[byte & 0x0f];
  }
  return out;
}

/** Normalize PEM strings stored in env vars (including literal `\n` escapes). */
function normalizePem(raw) {
  return raw.includes("\\n") ? raw.replace(/\\n/g, "\n") : raw;
}

export function loadOrCreatePrivateKey({ keyPath = DEFAULT_KEY_PATH, envKey = process.env.CRX_PRIVATE_KEY } = {}) {
  const trimmedEnv = envKey?.trim();
  if (trimmedEnv) {
    return {
      privateKey: crypto.createPrivateKey(normalizePem(trimmedEnv)),
      source: "env:CRX_PRIVATE_KEY",
      ephemeral: false,
      savedPath: null,
    };
  }

  if (keyPath && existsSync(keyPath)) {
    return {
      privateKey: crypto.createPrivateKey(readFileSync(keyPath, "utf-8")),
      source: `file:${keyPath}`,
      ephemeral: false,
      savedPath: keyPath,
    };
  }

  const { privateKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const keyObj = crypto.createPrivateKey(privateKey);

  // Persist generated key locally (never in CI) so local rebuilds keep a stable Extension ID.
  if (!process.env.CI && keyPath) {
    mkdirSync(dirname(keyPath), { recursive: true });
    writeFileSync(keyPath, privateKey, { mode: 0o600 });
    return {
      privateKey: keyObj,
      source: `generated:${keyPath}`,
      ephemeral: false,
      savedPath: keyPath,
    };
  }

  return {
    privateKey: keyObj,
    source: "ephemeral",
    ephemeral: true,
    savedPath: null,
  };
}

export function buildCrx3Buffer(zipBytes, privateKey) {
  const publicKey = crypto.createPublicKey(privateKey);
  const spkiDer = publicKey.export({ type: "spki", format: "der" });
  const crxIdBuf = crypto.createHash("sha256").update(spkiDer).digest().subarray(0, 16);
  const signedHeaderData = pbFieldBytes(1, crxIdBuf);

  const lenLe = Buffer.alloc(4);
  lenLe.writeUInt32LE(signedHeaderData.length, 0);
  const signature = crypto.sign(
    "sha256",
    Buffer.concat([CRX_SIGNED_DATA_PREFIX, lenLe, signedHeaderData, zipBytes]),
    privateKey,
  );

  const asymmetricKeyProof = Buffer.concat([
    pbFieldBytes(1, spkiDer),
    pbFieldBytes(2, signature),
  ]);
  const crxHeader = Buffer.concat([
    pbFieldBytes(2, asymmetricKeyProof),
    pbFieldBytes(10000, signedHeaderData),
  ]);

  const prefix = Buffer.alloc(12);
  CRX_MAGIC.copy(prefix, 0);
  prefix.writeUInt32LE(CRX_VERSION, 4);
  prefix.writeUInt32LE(crxHeader.length, 8);

  return {
    crxBuffer: Buffer.concat([prefix, crxHeader, zipBytes]),
    extensionId: crxIdToExtensionId(crxIdBuf),
    crxId: crxIdBuf.toString("hex"),
  };
}

export function packCrx3({
  zipPath,
  crxPath,
  keyPath = DEFAULT_KEY_PATH,
  envKey = process.env.CRX_PRIVATE_KEY,
}) {
  const zipBytes = readFileSync(zipPath);
  const keyInfo = loadOrCreatePrivateKey({ keyPath, envKey });
  const { crxBuffer, extensionId, crxId } = buildCrx3Buffer(zipBytes, keyInfo.privateKey);
  writeFileSync(crxPath, crxBuffer);
  return {
    crxPath,
    sizeBytes: crxBuffer.length,
    extensionId,
    crxId,
    keySource: keyInfo.source,
    ephemeral: keyInfo.ephemeral,
    savedKeyPath: keyInfo.savedPath,
  };
}

export function verifyCrx3(crxPathOrBuffer) {
  const buf = Buffer.isBuffer(crxPathOrBuffer)
    ? crxPathOrBuffer
    : readFileSync(crxPathOrBuffer);

  if (buf.length < 12) return { valid: false, reason: "CRX too short" };
  if (!buf.subarray(0, 4).equals(CRX_MAGIC)) {
    return { valid: false, reason: "Invalid CRX magic" };
  }
  const version = buf.readUInt32LE(4);
  if (version !== CRX_VERSION) {
    return { valid: false, reason: `Expected CRX version 3, got ${version}` };
  }
  const headerLen = buf.readUInt32LE(8);
  const zipOffset = 12 + headerLen;
  if (zipOffset > buf.length) {
    return { valid: false, reason: "Truncated CRX header" };
  }

  const headerBuf = buf.subarray(12, zipOffset);
  const zipBytes = buf.subarray(zipOffset);
  const headerFields = parsePbFields(headerBuf);

  const signedHeaderField = headerFields.find((f) => f.fieldNumber === 10000);
  if (!signedHeaderField) {
    return { valid: false, reason: "Missing signed_header_data (field 10000)" };
  }
  const signedHeaderData = signedHeaderField.value;
  const signedFields = parsePbFields(signedHeaderData);
  const crxIdField = signedFields.find((f) => f.fieldNumber === 1);
  if (!crxIdField || crxIdField.value.length !== 16) {
    return { valid: false, reason: "Invalid crx_id in signed_header_data" };
  }
  const crxIdBuf = crxIdField.value;

  const lenLe = Buffer.alloc(4);
  lenLe.writeUInt32LE(signedHeaderData.length, 0);
  const verifyPayload = Buffer.concat([
    CRX_SIGNED_DATA_PREFIX,
    lenLe,
    signedHeaderData,
    zipBytes,
  ]);

  const rsaProofs = headerFields.filter((f) => f.fieldNumber === 2);
  let verified = false;
  for (const proof of rsaProofs) {
    const proofFields = parsePbFields(proof.value);
    const pubDer = proofFields.find((f) => f.fieldNumber === 1)?.value;
    const sig = proofFields.find((f) => f.fieldNumber === 2)?.value;
    if (!pubDer || !sig) continue;
    const expectedCrxId = crypto.createHash("sha256").update(pubDer).digest().subarray(0, 16);
    if (!expectedCrxId.equals(crxIdBuf)) continue;
    const pubKey = crypto.createPublicKey({ key: pubDer, format: "der", type: "spki" });
    if (crypto.verify("sha256", verifyPayload, pubKey, sig)) {
      verified = true;
      break;
    }
  }

  if (!verified) {
    return { valid: false, reason: "RSA-SHA256 signature verification failed" };
  }

  return {
    valid: true,
    version,
    headerLen,
    zipBytes,
    extensionId: crxIdToExtensionId(crxIdBuf),
    crxId: crxIdBuf.toString("hex"),
  };
}

// Allow standalone CLI execution: node tools/pack_crx.mjs --zip in.zip --out out.crx [--key key.pem]
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const getFlag = (name) => {
    const idx = args.indexOf(name);
    return idx >= 0 ? args[idx + 1] : undefined;
  };
  const zipPath = resolve(getFlag("--zip") ?? "BCSapp-chrome-ext.zip");
  const crxPath = resolve(getFlag("--out") ?? "BCSapp-chrome-ext.crx");
  const keyPath = getFlag("--key") ? resolve(getFlag("--key")) : DEFAULT_KEY_PATH;

  const result = packCrx3({ zipPath, crxPath, keyPath });
  const check = verifyCrx3(crxPath);
  if (!check.valid) {
    throw new Error(`CRX3 verification failed: ${check.reason}`);
  }
  console.log(JSON.stringify({ ...result, verified: true }, null, 2));
}
