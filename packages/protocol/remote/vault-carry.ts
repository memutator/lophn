// browser profile·저장 login을 오프라인 custodian(Hub, 폰 carry, 공유 폴더) 너머로 옮기는 종단간 암호화 봉투.
// 명단의 신뢰된 컴퓨터 X25519 공개 key마다 대칭 key를 따로 감싸므로 공유 폴더·폰·외부 저장소는 평문을 풀지 못한다.
// 폰과 공유하는 remote 계층이라 Node 내장 module과 Buffer를 쓰지 않는다.
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { z } from "zod";
import { canonicalize, type RandomSource } from "../../base/mod.ts";
import { type Id, idSchema } from "../base/ids.ts";
import { atSchema } from "../base/values.ts";
import {
  isMachineDirName,
  MACHINES_DIR,
  machineDir,
} from "../folder/layout.ts";
import { generateKeyPair, remoteKeyBytes, remoteKeyText } from "./noise.ts";

export const VAULT_CARRY_MAX_BYTES = 4 * 1024 * 1024;

const KEY_BYTES = 32;
const XCHACHA_NONCE_BYTES = 24;
const WRAP_TAG_BYTES = 16;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const KEY_TEXT = /^[A-Za-z0-9_-]{43}$/;
const NONCE_TEXT = /^[A-Za-z0-9_-]{32}$/;

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export const vaultCarryPath = (machine: Id<"mch">) =>
  `${machineDir(machine)}/vault.json`;

/** `machines/<mch>/vault.json`이면 그 기계. */
export function vaultCarryPathMachine(path: string): Id<"mch"> | null {
  const parts = path.split("/");
  return parts.length === 3 &&
    parts[0] === MACHINES_DIR &&
    isMachineDirName(parts[1]!) &&
    parts[2] === "vault.json"
    ? parts[1]
    : null;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function base64UrlToBytes(text: string): Uint8Array | null {
  if (text.length === 0 || !BASE64URL.test(text) || text.length % 4 === 1) {
    return null;
  }
  try {
    const padded =
      text.replaceAll("-", "+").replaceAll("_", "/") +
      "=".repeat((4 - (text.length % 4)) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

export const vaultCarryRecipientSchema = z.strictObject({
  device: idSchema("dev"),
  key: z.string().regex(KEY_TEXT),
  nonce: z.string().regex(NONCE_TEXT),
  wrapped_key: z.string().min(1).max(128).regex(BASE64URL),
});
export type VaultCarryRecipient = z.infer<typeof vaultCarryRecipientSchema>;

export const vaultCarryEnvelopeSchema = z.strictObject({
  format: z.literal(1),
  machine: idSchema("mch"),
  written_at: atSchema,
  ephemeral_key: z.string().regex(KEY_TEXT),
  nonce: z.string().regex(NONCE_TEXT),
  ciphertext: z.string().min(1).regex(BASE64URL),
  recipients: z.array(vaultCarryRecipientSchema).min(1).max(128),
});
export type VaultCarryEnvelope = z.infer<typeof vaultCarryEnvelopeSchema>;

export interface VaultCarryRecipientInput {
  readonly device: Id<"dev">;
  readonly key: string;
}

const payloadAad = (machine: string) =>
  encoder.encode(`lophn-vault-carry/1:${machine}`);

const wrapInfo = (machine: string, device: string, key: string) =>
  encoder.encode(`lophn-vault-wrap/1:${machine}:${device}:${key}`);

const wrapAad = (machine: string, device: string, key: string) =>
  encoder.encode(`lophn-vault-key/1:${machine}:${device}:${key}`);

function isAllZero(bytes: Uint8Array): boolean {
  let acc = 0;
  for (const byte of bytes) acc |= byte;
  return acc === 0;
}

/**
 * 받는 컴퓨터 공개 key 목록으로 `payload`를 암호화한 JSON 문자열을 만든다.
 * 유효한 수신 컴퓨터가 하나도 없으면 `null`을 돌려 평문이나 풀 수 없는 파일을 남기지 않는다.
 */
export function encryptVaultCarry(input: {
  machine: Id<"mch">;
  writtenAt: string;
  payload: unknown;
  recipients: readonly VaultCarryRecipientInput[];
  random: RandomSource;
}): string | null {
  const seen = new Set<string>();
  const targets: { device: Id<"dev">; key: string; pub: Uint8Array }[] = [];
  for (const item of input.recipients) {
    if (seen.has(item.device)) continue;
    const pub = remoteKeyBytes(item.key);
    if (pub === undefined) continue;
    seen.add(item.device);
    targets.push({ device: item.device, key: item.key, pub });
  }
  if (targets.length === 0) return null;

  const cek = new Uint8Array(KEY_BYTES);
  input.random.fill(cek);
  const ephemeral = generateKeyPair(input.random);
  const payloadNonce = new Uint8Array(XCHACHA_NONCE_BYTES);
  input.random.fill(payloadNonce);

  try {
    const plaintext = encoder.encode(canonicalize(input.payload));
    const ciphertext = xchacha20poly1305(
      cek,
      payloadNonce,
      payloadAad(input.machine),
    ).encrypt(plaintext);

    const recipients: VaultCarryRecipient[] = [];
    for (const target of targets) {
      let shared: Uint8Array;
      try {
        shared = x25519.getSharedSecret(ephemeral.secretKey, target.pub);
      } catch {
        continue;
      }
      if (isAllZero(shared)) {
        shared.fill(0);
        continue;
      }
      const wrapKey = hkdf(
        sha256,
        shared,
        ephemeral.publicKey,
        wrapInfo(input.machine, target.device, target.key),
        KEY_BYTES,
      );
      shared.fill(0);
      const wrapNonce = new Uint8Array(XCHACHA_NONCE_BYTES);
      input.random.fill(wrapNonce);
      const wrapped = xchacha20poly1305(
        wrapKey,
        wrapNonce,
        wrapAad(input.machine, target.device, target.key),
      ).encrypt(cek);
      wrapKey.fill(0);
      recipients.push({
        device: target.device,
        key: target.key,
        nonce: bytesToBase64Url(wrapNonce),
        wrapped_key: bytesToBase64Url(wrapped),
      });
    }
    if (recipients.length === 0) return null;

    const envelope = vaultCarryEnvelopeSchema.parse({
      format: 1,
      machine: input.machine,
      written_at: input.writtenAt,
      ephemeral_key: remoteKeyText(ephemeral.publicKey),
      nonce: bytesToBase64Url(payloadNonce),
      ciphertext: bytesToBase64Url(ciphertext),
      recipients,
    });
    const text = `${JSON.stringify(envelope)}\n`;
    return encoder.encode(text).byteLength <= VAULT_CARRY_MAX_BYTES
      ? text
      : null;
  } finally {
    cek.fill(0);
    ephemeral.secretKey.fill(0);
  }
}

/**
 * 봉투를 검증하고 이 컴퓨터의 X25519 비밀 key로 복호화한다.
 * 기계 ID 불일치, 수신자 목록 부재(폰·제거된 기기 포함), 변조된 암호문은 모두 `null`이다.
 */
export function decryptVaultCarry(input: {
  expectedMachine: Id<"mch">;
  text: string;
  secretKey: Uint8Array;
  device?: Id<"dev">;
}): unknown | null {
  if (
    input.secretKey.byteLength !== KEY_BYTES ||
    encoder.encode(input.text).byteLength > VAULT_CARRY_MAX_BYTES
  ) {
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(input.text);
  } catch {
    return null;
  }
  const parsed = vaultCarryEnvelopeSchema.safeParse(raw);
  if (!parsed.success) return null;
  const envelope = parsed.data;
  if (envelope.machine !== input.expectedMachine) return null;

  let myKey: string;
  try {
    myKey = remoteKeyText(x25519.getPublicKey(input.secretKey));
  } catch {
    return null;
  }
  const recipient = envelope.recipients.find(
    (each) =>
      each.key === myKey &&
      (input.device === undefined || each.device === input.device),
  );
  if (recipient === undefined) return null;

  const ephemeralPub = remoteKeyBytes(envelope.ephemeral_key);
  const wrapNonce = base64UrlToBytes(recipient.nonce);
  const wrappedKey = base64UrlToBytes(recipient.wrapped_key);
  const payloadNonce = base64UrlToBytes(envelope.nonce);
  const ciphertext = base64UrlToBytes(envelope.ciphertext);
  if (
    ephemeralPub === undefined ||
    wrapNonce === null ||
    wrapNonce.byteLength !== XCHACHA_NONCE_BYTES ||
    wrappedKey === null ||
    wrappedKey.byteLength !== KEY_BYTES + WRAP_TAG_BYTES ||
    payloadNonce === null ||
    payloadNonce.byteLength !== XCHACHA_NONCE_BYTES ||
    ciphertext === null
  ) {
    return null;
  }

  let shared: Uint8Array | null = null;
  let wrapKey: Uint8Array | null = null;
  let cek: Uint8Array | null = null;
  try {
    shared = x25519.getSharedSecret(input.secretKey, ephemeralPub);
    if (isAllZero(shared)) return null;
    wrapKey = hkdf(
      sha256,
      shared,
      ephemeralPub,
      wrapInfo(envelope.machine, recipient.device, recipient.key),
      KEY_BYTES,
    );
    cek = xchacha20poly1305(
      wrapKey,
      wrapNonce,
      wrapAad(envelope.machine, recipient.device, recipient.key),
    ).decrypt(wrappedKey);
    if (cek.byteLength !== KEY_BYTES) return null;

    const plaintext = xchacha20poly1305(
      cek,
      payloadNonce,
      payloadAad(envelope.machine),
    ).decrypt(ciphertext);
    return JSON.parse(decoder.decode(plaintext));
  } catch {
    return null;
  } finally {
    shared?.fill(0);
    wrapKey?.fill(0);
    cek?.fill(0);
  }
}
