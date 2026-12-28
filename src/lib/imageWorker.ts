import { processPixels, type ImageEdit } from "./imageEdit";
self.onmessage = ({ data }: MessageEvent<{ pixels: ImageData; edit: ImageEdit; scale: number }>) => {
  const { pixels, edit, scale } = data;
  processPixels(pixels.data, pixels.width, pixels.height, edit, scale);
  self.postMessage(pixels, { transfer: [pixels.data.buffer] });
};
