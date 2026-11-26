import { useEffect, useRef, useState } from "react";
import { Bluetooth, BluetoothOff, Check, Keyboard, ScanBarcode, Usb } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * USB and Bluetooth barcode readers for the attendance desk.
 *
 * Nearly every USB gun and Bluetooth ring reader on the market presents itself
 * to the computer as a keyboard: it types the code and presses Enter. That is
 * why the USB side needs no driver, no permission and no pairing screen in the
 * browser — there is one capture box, and the reader's characters land in it.
 *
 * Two rules keep it honest:
 *
 * 1. A browser is not allowed to list the keyboards plugged into a machine, so
 *    the panel cannot say "USB reader found". It says "waiting" until a code
 *    actually arrives at typing speed, and only then says "connected".
 * 2. A reader that types very fast is told apart from a person typing: a
 *    whole code arriving in under a few dozen milliseconds is a machine.
 *
 * Bluetooth comes in two shapes. Most Bluetooth readers pair with Windows, iOS
 * or Android as a keyboard, so they use the capture box above. Readers that
 * instead stream codes over Bluetooth Low Energy are offered through the
 * browser's Bluetooth picker, which needs Chrome or Edge on desktop or Android.
 */

const IDLE_MS = 130;
const MIN_LENGTH = 4;
const MACHINE_MS = 400;

// Bluetooth Low Energy: the serial-over-BLE service most readers use, plus the
// generic fallback of subscribing to whatever notifies.
const NORDIC_SERVICE = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";

type GattCharacteristic = {
  value?: DataView | null;
  properties: { notify: boolean; indicate: boolean };
  startNotifications: () => Promise<GattCharacteristic>;
  addEventListener: (type: "characteristicvaluechanged", listener: () => void) => void;
};
type GattService = { getCharacteristics: () => Promise<GattCharacteristic[]> };
type GattServer = { getPrimaryServices: () => Promise<GattService[]>; disconnect: () => void };
type BluetoothDevice = { name?: string | null; gatt?: { connect: () => Promise<GattServer> } };
type BluetoothApi = { requestDevice: (options: Record<string, unknown>) => Promise<BluetoothDevice> };

function bluetoothApi(): BluetoothApi | undefined {
  if (typeof navigator === "undefined") return undefined;
  return (navigator as Navigator & { bluetooth?: BluetoothApi }).bluetooth;
}

export function HardwareScanner({
  disabled,
  scanning,
  onScan,
  onError,
}: {
  disabled: boolean;
  scanning: boolean;
  onScan: (payload: string) => void;
  onError: (message: string) => void;
}) {
  const [mode, setMode] = useState<"usb" | "bluetooth">("usb");
  const [linked, setLinked] = useState(false);
  const [lastCode, setLastCode] = useState<string | undefined>(undefined);
  const [btState, setBtState] = useState<"idle" | "connecting" | "live">("idle");
  const [ntBusy, setNtBusy] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const firstKeyAt = useRef(0);
  const idleTimer = useRef<number | undefined>(undefined);
  const ble = useRef<{ server: GattServer; buffer: string } | undefined>(undefined);

  // The newest props are read when they are used rather than copied during
  // render, so a reader that keeps typing while the desk is busy is judged by
  // the state it is in now, not the state it was in when the panel opened.
  const latest = useRef({ onScan, onError, scanning, disabled });
  latest.current = { onScan, onError, scanning, disabled };

  /** Hand one code up, once. While a scan is being resolved the next one waits. */
  function deliver(raw: string, machine: boolean) {
    const code = raw.trim();
    if (!code || code.length < MIN_LENGTH) return;
    if (latest.current.disabled || latest.current.scanning) return;
    if (machine) setLinked(true);
    setLastCode(code);
    latest.current.onScan(code);
  }

  /** Empty the capture box and take what it held. */
  function flush(machine: boolean) {
    const input = inputRef.current;
    if (!input) return;
    const value = input.value;
    input.value = "";
    window.clearTimeout(idleTimer.current);
    firstKeyAt.current = 0;
    deliver(value, machine);
  }

  function focusCapture() {
    inputRef.current?.focus();
  }

  /**
   * Switching which kind of reader is attached swaps the capture box, and a box
   * that is not focused cannot catch the reader's keystrokes — so the new one is
   * focused straight away rather than waiting for the usher to click it.
   */
  function selectMode(next: "usb" | "bluetooth") {
    setMode(next);
    window.setTimeout(focusCapture, 0);
  }

  // The reader has nowhere to type unless the box has focus, so it is focused
  // when the panel opens and again after each scan.
  useEffect(() => {
    focusCapture();
  }, []);

  useEffect(() => {
    if (!lastCode) return;
    const id = window.setTimeout(focusCapture, 60);
    return () => window.clearTimeout(id);
  }, [lastCode]);

  /**
   * Most readers finish a code with Enter or Tab, and a few send nothing at all
   * at the end. The idle timer covers the second kind without making a person
   * wait: a finger cannot fill four characters and then stop dead for 130ms
   * mid-code often enough to matter, and a half-typed search is not submitted.
   */
  function handleKey(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      flush(Date.now() - firstKeyAt.current < MACHINE_MS);
      return;
    }
    // Tab is only swallowed when it ends a code the reader was mid-way through,
    // so a person can still leave the box with the keyboard.
    if (event.key === "Tab") {
      if (!firstKeyAt.current) return;
      event.preventDefault();
      flush(true);
      return;
    }
    if (event.key === "Escape") {
      if (inputRef.current) inputRef.current.value = "";
      firstKeyAt.current = 0;
      return;
    }
    if (event.key.length !== 1) return;
    if (!firstKeyAt.current) firstKeyAt.current = Date.now();
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => {
      // Only a code that arrived too fast for fingers is taken here. Text a
      // person typed into this box stays put, so it is never half-swallowed —
      // they press Enter, or clear it themselves. The clock runs from the first
      // keystroke of the whole entry and is not restarted while text remains, so
      // someone who pauses mid-code and then carries on is still read as a person
      // rather than as a reader that suddenly went fast.
      const value = inputRef.current?.value ?? "";
      if (!value) {
        firstKeyAt.current = 0;
        return;
      }
      if (value.length < MIN_LENGTH || Date.now() - firstKeyAt.current >= MACHINE_MS) return;
      flush(true);
    }, IDLE_MS);
  }

  /** Decode what a Bluetooth Low Energy reader streams in as ASCII. */
  function watchCharacteristic(characteristic: GattCharacteristic, stream: { buffer: string }) {
    try {
      void characteristic.startNotifications().catch(() => undefined);
    } catch {
      return;
    }
    characteristic.addEventListener("characteristicvaluechanged", () => {
      const view = characteristic.value;
      if (!view) return;
      const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
      for (const byte of bytes) {
        if (byte === 13 || byte === 10) {
          const code = stream.buffer;
          stream.buffer = "";
          deliver(code, true);
          continue;
        }
        if (byte >= 32 && byte <= 126) stream.buffer += String.fromCharCode(byte);
      }
    });
  }

  async function connectBluetooth() {
    const api = bluetoothApi();
    if (!api) {
      latest.current.onError(
        "This browser cannot connect to a Bluetooth reader directly. Chrome or Edge on a computer or Android phone can. A reader that pairs as a keyboard works now — choose USB / Keyboard above and pair it in Windows or Android settings.",
      );
      return;
    }
    setBtState("connecting");
    setNtBusy(true);
    try {
      // A serial-over-BLE reader answers to its own service. A reader with an
      // unusual service must not be turned away by a filter that knows nothing
      // about it, so the picker is asked again with every nearby device listed.
      // Only a cancelled picker (NotFoundError) ends the attempt.
      const attempts: Record<string, unknown>[] = [
        { filters: [{ services: [NORDIC_SERVICE] }] },
        { acceptAllDevices: true, optionalServices: [NORDIC_SERVICE] },
      ];
      let device: BluetoothDevice | undefined;
      for (const options of attempts) {
        try {
          device = await api.requestDevice(options);
          break;
        } catch (thrown) {
          if (thrown instanceof Error && thrown.name === "NotFoundError") throw thrown;
        }
      }
      if (!device) throw new Error("No connection");
      const server = await device.gatt?.connect();
      if (!server) throw new Error("No connection");
      ble.current = { server, buffer: "" };
      const services = await server.getPrimaryServices();
      for (const service of services) {
        const characteristics = await service.getCharacteristics();
        for (const characteristic of characteristics) {
          if (characteristic.properties.notify || characteristic.properties.indicate) {
            watchCharacteristic(characteristic, ble.current);
          }
        }
      }
      setBtState("live");
      setLinked(true);
    } catch (thrown) {
      const name = thrown instanceof Error ? thrown.name : "";
      setBtState("idle");
      latest.current.onError(
        name === "NotFoundError"
          ? "No Bluetooth reader was chosen, so nothing was connected. The camera below still works."
          : "The Bluetooth reader could not be connected. Pair it as a keyboard in system settings instead — that path always works.",
      );
    } finally {
      setNtBusy(false);
    }
  }

  function disconnectBluetooth() {
    ble.current?.server.disconnect();
    ble.current = undefined;
    setBtState("idle");
  }

  useEffect(() => {
    return () => {
      ble.current?.server.disconnect();
      window.clearTimeout(idleTimer.current);
    };
  }, []);

  const btSupported = bluetoothApi() !== undefined;
  const ready = linked || btState === "live";

  return (
    <div className="overflow-hidden rounded-lg border border-border">
      {/* Which kind of reader is attached. */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-3 py-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => selectMode("usb")}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors duration-150 ${
              mode === "usb"
                ? "bg-background text-foreground ring-1 ring-border"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Usb className="h-3 w-3" /> USB / Keyboard
          </button>
          <button
            type="button"
            onClick={() => selectMode("bluetooth")}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors duration-150 ${
              mode === "bluetooth"
                ? "bg-background text-foreground ring-1 ring-border"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Bluetooth className="h-3 w-3" /> Bluetooth
          </button>
        </div>
        <span className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
          <span
            className={`h-1.5 w-1.5 rounded-full ${ready ? "bg-emerald-500" : "bg-muted-foreground/40"}`}
            aria-hidden
          />
          {ready ? "Reader connected" : "Waiting for a scan"}
        </span>
      </div>
      {mode === "usb" ? (
        <div className="space-y-2 p-3">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 shrink-0 text-muted-foreground" />
            <Input
              ref={inputRef}
              aria-label="Hardware scanner input"
              placeholder="Point the reader at a pass — the code lands here"
              className="h-10 text-sm"
              autoComplete="off"
              autoFocus
              disabled={disabled}
              onKeyDown={handleKey}
              onBlur={(event) => {
                // The box must keep the reader's keystrokes, so it takes focus
                // back — but never out of another field the usher is typing in,
                // and never while the confirmation popup is open.
                if (latest.current.scanning || latest.current.disabled) return;
                const next = event.relatedTarget;
                if (next instanceof HTMLInputElement || next instanceof HTMLTextAreaElement) return;
                window.setTimeout(focusCapture, 80);
              }}
            />
          </div>
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            Works with any USB gun or Bluetooth reader that pairs as a keyboard — nothing to install. Plug it in (or
            pair it once in settings), keep this box focused, and scan. The first code tells the desk the reader is
            live.
          </p>
          {lastCode && (
            <p className="flex items-center gap-1.5 truncate rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] text-emerald-700">
              <Check className="h-3 w-3 shrink-0" /> Last read: {lastCode}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-2 p-3">
          <div className="flex items-center gap-2">
            <ScanBarcode className="h-4 w-4 shrink-0 text-muted-foreground" />
            <Input
              ref={inputRef}
              aria-label="Hardware scanner input"
              placeholder="Or let the reader type the code here"
              className="h-10 text-sm"
              autoComplete="off"
              disabled={disabled}
              onKeyDown={handleKey}
              onBlur={(event) => {
                if (latest.current.scanning || latest.current.disabled) return;
                const next = event.relatedTarget;
                if (next instanceof HTMLInputElement || next instanceof HTMLTextAreaElement) return;
                window.setTimeout(focusCapture, 80);
              }}
            />
          </div>
          {btState === "live" ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-[10px] text-emerald-700">
              <span className="flex items-center gap-1.5">
                <Bluetooth className="h-3 w-3" /> Reader connected — codes arrive on their own.
              </span>
              <Button type="button" size="sm" variant="ghost" className="h-6 text-[10px]" onClick={disconnectBluetooth}>
                Disconnect
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-[11px]"
              disabled={disabled || ntBusy}
              onClick={() => void connectBluetooth()}
            >
              {ntBusy ? (
                "Connecting…"
              ) : (
                <>
                  <Bluetooth className="mr-1 h-3 w-3" /> Connect a Bluetooth reader
                </>
              )}
            </Button>
          )}
          {!btSupported && (
            <p className="flex items-start gap-1.5 text-[10px] leading-relaxed text-muted-foreground">
              <BluetoothOff className="mt-0.5 h-3 w-3 shrink-0" /> Direct Bluetooth is not available in this browser.
              A reader paired as a keyboard still works — use USB / Keyboard above.
            </p>
          )}
          {lastCode && (
            <p className="flex items-center gap-1.5 truncate rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] text-emerald-700">
              <Check className="h-3 w-3 shrink-0" /> Last read: {lastCode}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
