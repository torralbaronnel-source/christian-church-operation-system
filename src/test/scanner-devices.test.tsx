import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HardwareScanner } from "@/features/events/HardwareScanner";

/**
 * The attendance desk takes codes from three kinds of reader, and none of them
 * is easy to check by hand: a USB gun types faster than a person, a reader may
 * send no ending key at all, and Bluetooth needs a device that is not in the
 * room. These tests drive each behaviour the way the reader would.
 */

const bluetoothDescriptor = Object.getOwnPropertyDescriptor(navigator, "bluetooth");
const navigatorRecord = navigator as Navigator & { bluetooth?: unknown };

function setup(props: Partial<Parameters<typeof HardwareScanner>[0]> = {}) {
  const onScan = vi.fn();
  const onError = vi.fn();
  render(
    <HardwareScanner disabled={false} scanning={false} onScan={onScan} onError={onError} {...props} />,
  );
  return { onScan, onError, input: screen.getByLabelText("Hardware scanner input") as HTMLInputElement };
}

/** A whole code arriving in one burst, the way a keyboard-wedge gun sends it. */
function typeCode(input: HTMLInputElement, code: string) {
  fireEvent.change(input, { target: { value: code } });
  fireEvent.keyDown(input, { key: code.slice(-1) });
}

function bluetoothDevice(name = "COSS Reader") {
  const listeners: Array<() => void> = [];
  const characteristic = {
    value: null as DataView | null,
    properties: { notify: true, indicate: false },
    startNotifications: vi.fn(async () => characteristic),
    addEventListener: (_type: string, listener: () => void) => listeners.push(listener),
  };
  const server = {
    disconnect: vi.fn(),
    getPrimaryServices: vi.fn(async () => [{ getCharacteristics: vi.fn(async () => [characteristic]) }]),
  };
  return { device: { name, gatt: { connect: vi.fn(async () => server) } }, listeners, characteristic };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  if (bluetoothDescriptor) Object.defineProperty(navigator, "bluetooth", bluetoothDescriptor);
  else delete navigatorRecord.bluetooth;
});

describe("USB and keyboard-wedge readers", () => {
  it("takes a code the reader ends with Enter", () => {
    const { onScan, input } = setup();

    typeCode(input, "COSS-2026-00035");
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onScan).toHaveBeenCalledWith("COSS-2026-00035");
    expect(input.value).toBe("");
  });

  it("takes a code from a reader that sends no ending key at all", () => {
    const { onScan, input } = setup();

    typeCode(input, "COSS-2026-00035");
    act(() => {
      vi.advanceTimersByTime(200);
    });

    expect(onScan).toHaveBeenCalledWith("COSS-2026-00035");
  });

  it("leaves text a person typed alone when they pause mid-code", () => {
    const { onScan, input } = setup();

    // A person types one character at a time, far slower than a reader fills the
    // box, so the idle timer must not grab what they are still writing.
    for (const char of "COSS-20") {
      fireEvent.change(input, { target: { value: `${input.value}${char}` } });
      fireEvent.keyDown(input, { key: char });
      act(() => {
        vi.advanceTimersByTime(200);
      });
    }

    expect(onScan).not.toHaveBeenCalled();
    expect(input.value).toBe("COSS-20");

    // Enter is how a person says they are done.
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onScan).toHaveBeenCalledWith("COSS-20");
  });

  it("ignores a stray keystroke shorter than a real code", () => {
    const { onScan, input } = setup();

    typeCode(input, "COS");
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onScan).not.toHaveBeenCalled();
  });

  it("does not send the next code while the desk is still saving one", () => {
    const { onScan, input } = setup({ scanning: true });

    typeCode(input, "COSS-2026-00035");
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onScan).not.toHaveBeenCalled();
  });

  it("clears the box on Escape", () => {
    const { onScan, input } = setup();

    fireEvent.change(input, { target: { value: "COSS-2026-00035" } });
    fireEvent.keyDown(input, { key: "Escape" });

    expect(input.value).toBe("");
    expect(onScan).not.toHaveBeenCalled();
  });

  it("says waiting before a code arrives and connected after one does", () => {
    const { input } = setup();

    expect(screen.getByText("Waiting for a scan")).toBeInTheDocument();

    typeCode(input, "COSS-2026-00035");
    fireEvent.keyDown(input, { key: "Enter" });

    expect(screen.getByText("Reader connected")).toBeInTheDocument();
  });
});

describe("switching reader kind", () => {
  it("focuses the new capture box so the next scan is not lost", () => {
    setup();
    expect(screen.getByLabelText("Hardware scanner input")).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: /Bluetooth/i }));
    // Clicking the button takes focus off the capture box, so the reader's next
    // code would land on the button. Focus is put back on the box.
    act(() => {
      vi.advanceTimersByTime(1);
    });

    expect(screen.getByLabelText("Hardware scanner input")).toHaveFocus();
  });
});

describe("Bluetooth Low Energy readers", () => {
  it("asks again with every nearby device when the filtered picker finds nothing", async () => {
    const { device } = bluetoothDevice();
    const requestDevice = vi.fn(async (options: Record<string, unknown>) => {
      if (Array.isArray(options["filters"])) {
        const error = new Error("No filtered device");
        error.name = "NetworkError";
        throw error;
      }
      return device;
    });
    Object.defineProperty(navigator, "bluetooth", { value: { requestDevice }, configurable: true });

    const { onError } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Bluetooth/i }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Connect a Bluetooth reader/i }));
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(requestDevice).toHaveBeenCalledTimes(2);
    expect(requestDevice.mock.calls[1]?.[0]).toMatchObject({ acceptAllDevices: true });
    expect(onError).not.toHaveBeenCalled();
    expect(screen.getByText(/Reader connected — codes arrive on their own/i)).toBeInTheDocument();
  });

  it("treats a cancelled picker as nothing connected and says so plainly", async () => {
    const requestDevice = vi.fn(async () => {
      const error = new Error("User cancelled");
      error.name = "NotFoundError";
      throw error;
    });
    Object.defineProperty(navigator, "bluetooth", { value: { requestDevice }, configurable: true });

    const { onError } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Bluetooth/i }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Connect a Bluetooth reader/i }));
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(requestDevice).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(expect.stringContaining("camera below still works"));
  });

  it("turns the bytes a reader streams into one code", async () => {
    const { device, listeners, characteristic } = bluetoothDevice();
    Object.defineProperty(navigator, "bluetooth", {
      value: { requestDevice: vi.fn(async () => device) },
      configurable: true,
    });

    const { onScan } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Bluetooth/i }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Connect a Bluetooth reader/i }));
      await vi.advanceTimersByTimeAsync(1);
    });

    const bytes = new Uint8Array([..."COSS-2026-00035"].map((char) => char.charCodeAt(0)).concat(10));
    characteristic.value = new DataView(bytes.buffer);
    act(() => {
      for (const listener of listeners) listener();
    });

    expect(onScan).toHaveBeenCalledWith("COSS-2026-00035");
  });

  it("names the browsers that can connect directly when this one cannot", async () => {
    const { onError } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Bluetooth/i }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Connect a Bluetooth reader/i }));
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(onError).toHaveBeenCalledWith(expect.stringContaining("Chrome or Edge"));
  });
});
