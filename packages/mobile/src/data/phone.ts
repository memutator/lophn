// The computer store with the phone's real parts: secure store, the roster file, WebSocket, expo-crypto, and the sample
// computer in dev.
import {
  type Computer,
  type Computers,
  type Connection,
  type CoreCall,
  type CoreReply,
  createComputers,
  createConnection,
  dialWebSocket,
  openFirst,
  ownStatements,
  type RemoteDiagnostics,
  sampleFor,
} from "../../../remote-client/mod.ts";
import { drive } from "../apps/drive/mod.ts";
import { answerRequest, phoneCapabilities } from "../link/answer.ts";
import { noFiles, noScanner } from "../link/capabilities.ts";
import { phonePorts } from "../link/native.ts";
import { join, phoneScreen } from "../pairing/pair.ts";
import {
  deviceKey,
  forgetDeviceKey,
  forgetSigningKey,
  loadComputers,
  loadPhoneName,
  loadRoster,
  random,
  saveComputers,
  savePhoneName,
  saveRoster,
  signingKey,
} from "../pairing/store.ts";
import { type KeyPair, remoteKeyText } from "../remote.ts";
import { type ComputerData, linkOf } from "./link.ts";
import { createSampleComputer } from "./sample.ts";

// Dev only: the emulator reaches the host at 10.0.2.2, not at the LAN address the QR carries. Raced with the QR's addresses.
const DEV_ADDRESS = __DEV__
  ? process.env.EXPO_PUBLIC_LOPHN_EXTRA_ADDRESS
  : undefined;
const withDev = (addresses: string[]) =>
  DEV_ADDRESS ? [...addresses, DEV_ADDRESS] : addresses;
const DIRECT_HEAD_START_MS = 750;

export function createPhoneComputers(diagnostics: RemoteDiagnostics): Computers<ComputerData> {
  let nextLink = 0;
  return createComputers<ComputerData>({
    load: async () => ({
      key: await deviceKey(),
      signingKey: await signingKey(),
      computers: await loadComputers(),
      roster: loadRoster(),
      name: await loadPhoneName(),
    }),
    save: async ({ computers, roster }) => {
      saveRoster(roster);
      await saveComputers(computers);
    },
    saveName: async (name) => {
      await savePhoneName(name);
      return loadPhoneName();
    },
    forgetKey: forgetDeviceKey,
    forgetSigningKey,
    now: Date.now,
    open: (computer, key, { name, signingKey: signing, join: statements, onRevoked, onPeer, onRoster }) => {
      const link = ++nextLink;
      const wait = (ms: number, fn: () => void) => {
        const timer = setTimeout(fn, ms);
        return () => clearTimeout(timer);
      };
      // A backend never asks for the scanner (screen only), so the link has none.
      const ctx = {
        ...phonePorts,
        scanner: noScanner,
        files: noFiles,
        drive: drive.port(computer.key),
      };
      return linkOf(
        createConnection({
          endpoint: { ...computer, addresses: withDev(computer.addresses) },
          key,
          dial: dialWebSocket,
          scheduleRelay: (start) => wait(DIRECT_HEAD_START_MS, start),
          diagnostics: {
            now: () => diagnostics.now(),
            record: (event, fields) => diagnostics.record(event, { ...fields, link }),
          },
          random,
          name,
          capabilities: phoneCapabilities(),
          phone: phoneScreen(),
          ...(signing === undefined ? {} : { signing_key: remoteKeyText(signing.publicKey) }),
          now: Date.now,
          wait,
          onRevoked,
          onPeer,
          join: statements,
          onRoster,
          answer: (frame, isActive) => answerRequest(frame, { ctx, isActive, wait }),
        }),
      );
    },
    // The store saves the invite's own addresses; the dev address is added again at connect time.
    join: (invite, key, name, self, signing) =>
      join(
        { ...invite, reach: { ...invite.reach, addresses: withDev(invite.reach.addresses) } },
        { key, ...(signing === undefined ? {} : { signingKey: signing }), dial: dialWebSocket, name, self },
      ),
    sample: sampleFor(
      { dev: __DEV__, flag: process.env.EXPO_PUBLIC_LOPHN_SAMPLE },
      createSampleComputer,
    ),
  });
}

const unavailable = (message: string): CoreReply => ({
  ok: false,
  error: { code: "unavailable", message },
});

/**
 * Attaches to one computer, joins, makes one call and closes, for what runs without the computer store (a widget refresh
 * while the app is dead). Gives up after `timeoutMs` for the whole of it.
 */
export function callOnce(
  computer: Computer,
  phone: KeyPair,
  call: CoreCall,
  timeoutMs: number,
): Promise<CoreReply> {
  return new Promise((resolve) => {
    let done = false;
    let channel: { close(): void } | undefined;
    const finish = (reply: CoreReply) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      channel?.close();
      resolve(reply);
    };
    const timer = setTimeout(() => finish(unavailable("timed out")), timeoutMs);
    const endpoint = {
      ...computer,
      addresses: [...new Set(withDev(computer.addresses))],
    };
    void Promise.all([loadPhoneName(), signingKey()])
      .then(([name, signing]) =>
        openFirst(endpoint, {
          key: phone,
          dial: dialWebSocket,
          random,
          name,
          capabilities: phoneCapabilities(),
          phone: phoneScreen(),
          signing_key: remoteKeyText(signing.publicKey),
        }),
      )
      .then((opened) => {
        if (!opened || !("channel" in opened)) {
          return finish(unavailable("not connected"));
        }
        const open = opened.channel;
        channel = open;
        if (done) return open.close();
        open.onClose(() => finish(unavailable("connection closed")));
        const sendCall = () => {
          const sent = open.send({
            type: "call",
            id: "once",
            resource: call.resource,
            method: call.method,
            body: call.body,
          });
          if (!sent.ok) finish({ ok: false, error: sent.error });
        };
        open.onFrame((frame) => {
          if (frame.type !== "result") return;
          if (frame.id === "join") {
            if (frame.ok) sendCall();
            else finish({ ok: false, error: frame.error });
          } else if (frame.id === "once") {
            finish(
              frame.ok
                ? { ok: true, value: frame.value }
                : { ok: false, error: frame.error },
            );
          }
        });
        // Every channel opens with `join`, here with what the phone holds about itself.
        open.send({
          type: "join",
          id: "join",
          statements: ownStatements(
            loadRoster().statements,
            remoteKeyText(phone.publicKey),
          ),
        });
      });
  });
}

/**
 * Opens one link to a computer for what runs without the computer store and needs more than one call (a hidden push woke
 * the phone to carry). Resolves with the link once the computer has let the phone in, or null after `timeoutMs`. The caller
 * closes it. The computer's requests (location) are not answered: nobody is in front of the phone.
 */
export async function connectOnce(
  computer: Computer,
  phone: KeyPair,
  timeoutMs: number,
): Promise<Connection | null> {
  const [name, signing] = await Promise.all([loadPhoneName(), signingKey()]);
  const wait = (ms: number, fn: () => void) => {
    const timer = setTimeout(fn, ms);
    return () => clearTimeout(timer);
  };
  const connection = createConnection({
    endpoint: { ...computer, addresses: [...new Set(withDev(computer.addresses))] },
    key: phone,
    dial: dialWebSocket,
    scheduleRelay: (start) => wait(DIRECT_HEAD_START_MS, start),
    random,
    name,
    capabilities: phoneCapabilities(),
    phone: phoneScreen(),
    signing_key: remoteKeyText(signing.publicKey),
    now: Date.now,
    wait,
    // The app finds out on its next start; a background run does not change the saved list.
    onRevoked: () => {},
    join: () => ownStatements(loadRoster().statements, remoteKeyText(phone.publicKey)),
  });
  return new Promise((resolve) => {
    let off = () => {};
    const timer = setTimeout(() => {
      off();
      connection.close();
      resolve(null);
    }, timeoutMs);
    const check = () => {
      if (connection.current().state !== "ready") return;
      clearTimeout(timer);
      off();
      resolve(connection);
    };
    off = connection.subscribe(check);
    check();
  });
}
