import { execFile } from 'child_process';
import fs from 'fs';
import {
  BaseWindow,
  clipboard,
  desktopCapturer,
  dialog,
  nativeImage,
  screen,
} from 'electron';
import { Rect } from '../../shared/types';
import { isCrostiniLinux, isWaylandOzone } from './linux-env';

export interface CapturedFrame {
  dataUrl: string;
  width: number;
  height: number;
  scaleFactor: number;
  displayBounds: Rect;
  image: Electron.NativeImage;
}

const PORTAL_SCREENSHOT_PY = `
import json, os, sys, urllib.parse, uuid
try:
    import gi
    gi.require_version('Gio', '2.0')
    from gi.repository import Gio, GLib
except Exception as e:
    print(json.dumps({"status": "unavailable", "msg": str(e)}))
    sys.exit(0)

res = {"status": "timeout"}
try:
    bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
    loop = GLib.MainLoop()
    tok = "forall_" + uuid.uuid4().hex[:12]
    sender = bus.get_unique_name()[1:].replace(".", "_")
    req_path = f"/org/freedesktop/portal/desktop/request/{sender}/{tok}"

    def on_resp(_conn, _s, _p, _i, _sig, params):
        code, results = params.unpack()
        if code == 0 and "uri" in results:
            uri = results["uri"]
            path = urllib.parse.unquote(urllib.parse.urlparse(uri).path)
            res["status"] = "ok"
            res["path"] = path
        elif code == 1:
            res["status"] = "cancelled"
        else:
            res["status"] = "denied"
            res["code"] = int(code)
        loop.quit()

    sub_id = bus.signal_subscribe(
        "org.freedesktop.portal.Desktop",
        "org.freedesktop.portal.Request",
        "Response",
        req_path,
        None,
        Gio.DBusSignalFlags.NONE,
        on_resp,
    )
    bus.call_sync(
        "org.freedesktop.portal.Desktop",
        "/org/freedesktop/portal/desktop",
        "org.freedesktop.portal.Screenshot",
        "Screenshot",
        GLib.Variant("(sa{sv})", ("", {
            "handle_token": GLib.Variant("s", tok),
            "interactive": GLib.Variant("b", False),
        })),
        None,
        Gio.DBusCallFlags.NONE,
        5000,
        None,
    )
    GLib.timeout_add_seconds(20, lambda: (loop.quit(), False)[1])
    loop.run()
    bus.signal_unsubscribe(sub_id)
except Exception as e:
    msg = str(e)
    res = {"status": "denied" if "AccessDenied" in msg else "unavailable", "msg": msg}

print(json.dumps(res))
`;

function tryPortalScreenshot(display: Electron.Display): Promise<CapturedFrame | 'UNAVAILABLE'> {
  return new Promise((resolve, reject) => {
    execFile('python3', ['-c', PORTAL_SCREENSHOT_PY], { timeout: 25_000 }, (err, stdout) => {
      if (err) {
        resolve('UNAVAILABLE');
        return;
      }
      let parsed: { status?: string; path?: string; code?: number; msg?: string };
      try {
        parsed = JSON.parse((stdout || '').trim().split('\n').pop() || '{}');
      } catch {
        resolve('UNAVAILABLE');
        return;
      }
      if (parsed.status === 'cancelled') {
        reject(new Error('SNIP_CANCELLED'));
        return;
      }
      if (parsed.status === 'denied') {
        reject(new Error('SNIP_PORTAL_DENIED'));
        return;
      }
      if (parsed.status !== 'ok' || !parsed.path) {
        resolve('UNAVAILABLE');
        return;
      }
      const filePath = parsed.path;
      try {
        if (!fs.existsSync(filePath)) {
          resolve('UNAVAILABLE');
          return;
        }
        const buf = fs.readFileSync(filePath);
        let img = nativeImage.createFromBuffer(buf);
        if (img.isEmpty()) {
          resolve('UNAVAILABLE');
          return;
        }
        let size = img.getSize();
        // Multi-monitor Wayland portals capture the full virtual desktop; crop to the active display when needed.
        const allDisplays = screen.getAllDisplays();
        if (allDisplays.length > 1) {
          const minX = Math.min(...allDisplays.map((d) => d.bounds.x));
          const minY = Math.min(...allDisplays.map((d) => d.bounds.y));
          const maxX = Math.max(...allDisplays.map((d) => d.bounds.x + d.bounds.width));
          const maxY = Math.max(...allDisplays.map((d) => d.bounds.y + d.bounds.height));
          const virtW = Math.max(1, maxX - minX);
          const virtH = Math.max(1, maxY - minY);
          const scaleVirtX = size.width / virtW;
          const scaleVirtY = size.height / virtH;
          const singleRatio = size.width / Math.max(1, display.bounds.width);
          const expectedScale = display.scaleFactor || 1;
          if (Math.abs(scaleVirtX - expectedScale) + 0.15 < Math.abs(singleRatio - expectedScale)) {
            const cx = Math.max(0, Math.min(size.width - 1, Math.round((display.bounds.x - minX) * scaleVirtX)));
            const cy = Math.max(0, Math.min(size.height - 1, Math.round((display.bounds.y - minY) * scaleVirtY)));
            const cw = Math.max(1, Math.min(size.width - cx, Math.round(display.bounds.width * scaleVirtX)));
            const ch = Math.max(1, Math.min(size.height - cy, Math.round(display.bounds.height * scaleVirtY)));
            const cropped = img.crop({ x: cx, y: cy, width: cw, height: ch });
            if (!cropped.isEmpty()) {
              img = nativeImage.createFromBuffer(cropped.toPNG());
              size = img.getSize();
            }
          }
        }
        resolve({
          dataUrl: img.toDataURL(),
          width: display.bounds.width,
          height: display.bounds.height,
          scaleFactor: size.width / Math.max(1, display.bounds.width),
          displayBounds: { ...display.bounds },
          image: img,
        });
      } finally {
        try {
          if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        } catch {
          // ignore temp unlink failure
        }
      }
    });
  });
}

export class SnipService {
  private lastCapture: CapturedFrame | null = null;

  /**
   * Captures the FULL display under the cursor BEFORE showing For All,
   * so background apps/desktop can be snipped Lightshot-style even when minimized!
   * On desktop Linux Wayland, tries xdg-desktop-portal Screenshot first (remembers
   * permission once granted and avoids XWayland black screens), then falls back to desktopCapturer.
   */
  async captureDisplayUnderCursor(): Promise<CapturedFrame> {
    const cursor = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(cursor);
    const scaleFactor = display.scaleFactor || 1;
    const targetW = Math.round(display.size.width * scaleFactor);
    const targetH = Math.round(display.size.height * scaleFactor);

    const wayland = isWaylandOzone() && !isCrostiniLinux();
    if (wayland) {
      const portalRes = await tryPortalScreenshot(display);
      if (portalRes !== 'UNAVAILABLE') {
        this.lastCapture = portalRes;
        return portalRes;
      }
    }

    const timeoutMs = wayland ? 15_000 : 8_000;
    const sources = await Promise.race([
      desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: targetW, height: targetH },
      }),
      new Promise<Electron.DesktopCapturerSource[]>((_, reject) =>
        setTimeout(() => reject(new Error('Screen capture timed out')), timeoutMs)
      ),
    ]);

    const match =
      sources.find((s) => s.display_id === String(display.id)) || sources[0];
    if (!match) {
      throw new Error('Could not capture screen source');
    }

    const fullImg = match.thumbnail;
    if (fullImg.isEmpty()) {
      throw new Error('Screen capture returned an empty image');
    }
    const size = fullImg.getSize();
    const frame: CapturedFrame = {
      dataUrl: fullImg.toDataURL(),
      width: display.bounds.width,
      height: display.bounds.height,
      scaleFactor: size.width / Math.max(1, display.bounds.width),
      displayBounds: { ...display.bounds },
      image: fullImg,
    };
    this.lastCapture = frame;
    return frame;
  }

  getLastFramePayload(): { dataUrl: string; width: number; height: number } | null {
    if (!this.lastCapture) return null;
    return {
      dataUrl: this.lastCapture.dataUrl,
      width: this.lastCapture.width,
      height: this.lastCapture.height,
    };
  }

  getCroppedImage(crop: Rect): Electron.NativeImage | null {
    if (!this.lastCapture) return null;
    const { image, width: frameW, height: frameH } = this.lastCapture;
    const fullSize = image.getSize();
    const scaleX = fullSize.width / Math.max(1, frameW);
    const scaleY = fullSize.height / Math.max(1, frameH);
    const x = Math.max(0, Math.min(fullSize.width - 1, Math.round(crop.x * scaleX)));
    const y = Math.max(0, Math.min(fullSize.height - 1, Math.round(crop.y * scaleY)));
    const w = Math.max(1, Math.min(fullSize.width - x, Math.round(crop.width * scaleX)));
    const h = Math.max(1, Math.min(fullSize.height - y, Math.round(crop.height * scaleY)));
    const cropped = image.crop({ x, y, width: w, height: h });
    return cropped.isEmpty() ? null : nativeImage.createFromBuffer(cropped.toPNG());
  }

  private resolveOutputImage(crop: Rect, annotatedDataUrl?: string): Electron.NativeImage | null {
    if (annotatedDataUrl && /^data:image\/png;base64,/i.test(annotatedDataUrl)) {
      const parsed = nativeImage.createFromDataURL(annotatedDataUrl);
      if (!parsed.isEmpty()) return parsed;
    }
    return this.getCroppedImage(crop);
  }

  copyCropToClipboard(crop: Rect, annotatedDataUrl?: string): Electron.NativeImage | null {
    const img = this.resolveOutputImage(crop, annotatedDataUrl);
    if (!img || img.isEmpty()) return null;
    clipboard.writeImage(img);
    return img;
  }

  async saveCropToFile(
    win: BaseWindow,
    crop: Rect,
    annotatedDataUrl?: string
  ): Promise<{ ok: boolean; path?: string }> {
    const img = this.resolveOutputImage(crop, annotatedDataUrl);
    if (!img || img.isEmpty()) return { ok: false };
    const result = await dialog.showSaveDialog(win, {
      title: 'Save Screenshot',
      defaultPath: `for-all-snip-${Date.now()}.png`,
      filters: [{ name: 'PNG Image', extensions: ['png'] }],
    });
    if (result.canceled || !result.filePath) return { ok: false };
    try {
      fs.writeFileSync(result.filePath, img.toPNG());
      return { ok: true, path: result.filePath };
    } catch {
      return { ok: false };
    }
  }

  clear(): void {
    this.lastCapture = null;
  }
}
