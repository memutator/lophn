import assert from "node:assert/strict";
import { test } from "node:test";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { seededRandom } from "../../base/mod.ts";
import type { Id } from "../base/ids.ts";
import {
  manifestEntries,
  parseCarryPath,
  signManifest,
  verifyManifest,
} from "./carry.ts";
import { generateKeyPair, remoteKeyText } from "./noise.ts";
import { generateSigningKey } from "./roster.ts";
import {
  decryptVaultCarry,
  encryptVaultCarry,
  vaultCarryPath,
} from "./vault-carry.ts";

const MACHINE_A = "mch_01jx00000000000000000000aa" as Id<"mch">;
const MACHINE_B = "mch_01jx00000000000000000000bb" as Id<"mch">;
const DEV_B = "dev_01jx00000000000000000000bb" as Id<"dev">;
const DEV_C = "dev_01jx00000000000000000000cc" as Id<"dev">;
const DEV_PHONE = "dev_01jx00000000000000000000pp" as Id<"dev">;
const AT = "2026-12-03T12:00:00.000Z";

test("vault carry 봉투는 명단의 대상 컴퓨터만 복호화하고 평문 노출·기계 불일치·변조를 거절한다", () => {
  const random = seededRandom(42);
  const hostB = generateKeyPair(random);
  const hostC = generateKeyPair(random);
  const outsider = generateKeyPair(random);
  const phone = generateKeyPair(random);

  const payload = {
    profiles: [
      {
        id: "bpf_01jx0000000000000000000001",
        name: "Work",
        updated_at: AT,
      },
    ],
    logins: [
      {
        id: "lgn_01jx0000000000000000000001",
        origin: "https://internal.example.com",
        username: "alice",
        password: "super-secret-password-value",
        totp: "JBSWY3DPEHPK3PXP",
      },
    ],
    removed: [],
  };

  const envelopeText = encryptVaultCarry({
    machine: MACHINE_A,
    writtenAt: AT,
    payload,
    recipients: [
      { device: DEV_B, key: remoteKeyText(hostB.publicKey) },
      { device: DEV_C, key: remoteKeyText(hostC.publicKey) },
    ],
    random,
  });
  assert.ok(envelopeText !== null);
  assert.equal(envelopeText.includes("super-secret-password-value"), false);
  assert.equal(envelopeText.includes("JBSWY3DPEHPK3PXP"), false);
  assert.equal(envelopeText.includes("internal.example.com"), false);

  assert.deepEqual(
    decryptVaultCarry({
      expectedMachine: MACHINE_A,
      text: envelopeText,
      secretKey: hostB.secretKey,
      device: DEV_B,
    }),
    payload,
  );
  assert.deepEqual(
    decryptVaultCarry({
      expectedMachine: MACHINE_A,
      text: envelopeText,
      secretKey: hostC.secretKey,
      device: DEV_C,
    }),
    payload,
  );

  // 수신자에 없는 외부 key와 폰 key는 복호화할 수 없다.
  assert.equal(
    decryptVaultCarry({
      expectedMachine: MACHINE_A,
      text: envelopeText,
      secretKey: outsider.secretKey,
    }),
    null,
  );
  assert.equal(
    decryptVaultCarry({
      expectedMachine: MACHINE_A,
      text: envelopeText,
      secretKey: phone.secretKey,
      device: DEV_PHONE,
    }),
    null,
  );

  // 다른 기계 폴더로 옮긴 재전송은 AAD·machine 불일치로 거절된다.
  assert.equal(
    decryptVaultCarry({
      expectedMachine: MACHINE_B,
      text: envelopeText,
      secretKey: hostB.secretKey,
      device: DEV_B,
    }),
    null,
  );

  // 암호문이나 wrapped_key가 1글자라도 바뀌면 Poly1305 검증이 거절한다.
  const parsed = JSON.parse(envelopeText) as {
    ciphertext: string;
    recipients: { wrapped_key: string }[];
  };
  const flip = (s: string) => `${s.slice(0, -1)}${s.endsWith("A") ? "B" : "A"}`;
  assert.equal(
    decryptVaultCarry({
      expectedMachine: MACHINE_A,
      text: JSON.stringify({ ...parsed, ciphertext: flip(parsed.ciphertext) }),
      secretKey: hostB.secretKey,
      device: DEV_B,
    }),
    null,
  );
  assert.equal(
    decryptVaultCarry({
      expectedMachine: MACHINE_A,
      text: JSON.stringify({
        ...parsed,
        recipients: parsed.recipients.map((r, i) =>
          i === 0 ? { ...r, wrapped_key: flip(r.wrapped_key) } : r,
        ),
      }),
      secretKey: hostB.secretKey,
      device: DEV_B,
    }),
    null,
  );
});

test("manifest의 vault 선택 칸은 자기 기계의 vault.json만 서명해 싣는다", () => {
  const random = seededRandom(7);
  const signing = generateSigningKey(random);
  const pubText = remoteKeyText(signing.publicKey);
  const pathA = vaultCarryPath(MACHINE_A);
  assert.deepEqual(parseCarryPath(pathA), {
    machine: MACHINE_A,
    coveredBy: null,
  });

  const bytes = new TextEncoder().encode('{"encrypted":true}\n');
  const entry = {
    path: pathA,
    size: bytes.byteLength,
    sha256: bytesToHex(sha256(bytes)),
  };

  const signed = signManifest(
    {
      format: 1,
      machine: MACHINE_A,
      revision: 1,
      written_at: AT,
      files: [],
      vault: [entry],
    },
    signing.secretKey,
  );
  const verified = verifyManifest(signed, (m) =>
    m === MACHINE_A ? pubText : null,
  );
  assert.ok(verified !== null);
  assert.deepEqual(manifestEntries(verified.body), [entry]);

  // vault.json은 일반 files 칸에 넣거나 다른 기계 path를 실을 수 없다.
  assert.throws(() =>
    signManifest(
      {
        format: 1,
        machine: MACHINE_A,
        revision: 2,
        written_at: AT,
        files: [entry],
      },
      signing.secretKey,
    ),
  );
  assert.throws(() =>
    signManifest(
      {
        format: 1,
        machine: MACHINE_A,
        revision: 3,
        written_at: AT,
        files: [],
        vault: [{ ...entry, path: vaultCarryPath(MACHINE_B) }],
      },
      signing.secretKey,
    ),
  );
});
