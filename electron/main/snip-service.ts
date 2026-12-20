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

export interface CapturedFrame {
  dataUrl: string;
  width: number;
  height: number;
  scaleFactor: number;
  displayBounds: Rect;
  image: Electron.NativeImage;
}

export class SnipService {
  private lastCapture: CapturedFrame | null = null;

  /**
   * Captures the FULL display under the cursor BEFORE showing For All,
   * so background apps/desktop can be snipped Lightshot-style even when minimized!
   */
  async captureDisplayUnderCursor(): Promise<CapturedFrame> {
    const cursor = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(cursor);
    const scaleFactor = display.scaleFactor || 1;
    const targetW = Math.round(display.size.width * scaleFactor);
    const targetH = Math.round(display.size.height * scaleFactor);

    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: targetW, height: targetH },
    });

    const match =
      sources.find((s) => s.display_id === String(display.id)) || sources[0];
    if (!match) {
      throw new Error('Could not capture screen source');
    }

    const fullImg = match.thumbnail;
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
    const { image, scaleFactor } = this.lastCapture;
    const fullSize = image.getSize();
    const x = Math.max(0, Math.min(fullSize.width - 1, Math.round(crop.x * scaleFactor)));
    const y = Math.max(0, Math.min(fullSize.height - 1, Math.round(crop.y * scaleFactor)));
    const w = Math.max(1, Math.min(fullSize.width - x, Math.round(crop.width * scaleFactor)));
    const h = Math.max(1, Math.min(fullSize.height - y, Math.round(crop.height * scaleFactor)));
    const cropped = image.crop({ x, y, width: w, height: h });
    return cropped.isEmpty() ? null : nativeImage.createFromBuffer(cropped.toPNG());
  }

  copyCropToClipboard(crop: Rect, annotatedDataUrl?: string): Electron.NativeImage | null {
    const img = annotatedDataUrl
      ? nativeImage.createFromDataURL(annotatedDataUrl)
      : this.getCroppedImage(crop);
    if (!img || img.isEmpty()) return null;
    clipboard.writeImage(img);
    return img;
  }

  async saveCropToFile(
    win: BaseWindow,
    crop: Rect,
    annotatedDataUrl?: string
  ): Promise<{ ok: boolean; path?: string }> {
    const img = annotatedDataUrl
      ? nativeImage.createFromDataURL(annotatedDataUrl)
      : this.getCroppedImage(crop);
    if (!img || img.isEmpty()) return { ok: false };
    const result = await dialog.showSaveDialog(win, {
      title: 'Save Screenshot',
      defaultPath: `for-all-snip-${Date.now()}.png`,
      filters: [{ name: 'PNG Image', extensions: ['png'] }],
    });
    if (result.canceled || !result.filePath) return { ok: false };
    fs.writeFileSync(result.filePath, img.toPNG());
    return { ok: true, path: result.filePath };
  }

  clear(): void {
    this.lastCapture = null;
  }
}
