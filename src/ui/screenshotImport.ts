/**
 * Browser side of the screenshot import: turn a pasted, dropped or picked picture and the item
 * sprites into plain RGBA pictures for src/engine/screenshot. Nothing leaves the browser.
 */
import type { GameData } from '../engine/loader';
import { type CatalogItem, type PetPicture, type RgbaImage, catalogFrom } from '../engine/screenshot';
import { assetUrl } from './assets';
import { imageUrl } from './staticData';

/** Pixels of a decoded picture. */
function pixelsOf(src: CanvasImageSource, width: number, height: number): RgbaImage {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0);
  const d = ctx.getImageData(0, 0, width, height);
  return { width, height, data: d.data };
}

/** Decode an image file or clipboard blob. */
export async function decodePicture(blob: Blob): Promise<{ img: RgbaImage; url: string }> {
  const url = URL.createObjectURL(blob);
  const el = await loadImage(url);
  return { img: pixelsOf(el, el.naturalWidth, el.naturalHeight), url };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error(`Couldn't open the picture (${url}).`));
    el.src = url;
  });
}

/** The first picture in a paste or drop, if any. */
export function pictureIn(items: DataTransferItemList | null | undefined, files?: FileList | null): Blob | null {
  for (const f of files ?? []) if (f.type.startsWith('image/')) return f;
  for (const it of items ?? []) {
    if (it.kind === 'file' && it.type.startsWith('image/')) return it.getAsFile();
  }
  return null;
}

let cached: { data: GameData; catalog: Promise<CatalogItem[]> } | null = null;

/** Every item and gear piece with a sprite and a shape, sprites decoded (once per data set). */
export function catalogFor(data: GameData): Promise<CatalogItem[]> {
  if (cached?.data === data) return cached.catalog;
  const defs = [...data.items.values(), ...data.gear.values()].filter((d) => d.image);
  // Each sprite, plus the turned ones some items have (potions).
  const paths = [...new Set(defs.flatMap((d) => [d.image!, ...Object.values(d.turned_images ?? {})]))];
  const catalog = Promise.all(
    paths.map(async (path) => {
      try {
        const el = await loadImage(imageUrl(path));
        return [path, pixelsOf(el, el.naturalWidth, el.naturalHeight)] as const;
      } catch {
        return null;
      }
    }),
  ).then((loaded) => {
    const sprites = new Map(loaded.filter((x): x is NonNullable<typeof x> => !!x));
    return catalogFrom(defs, (image) => sprites.get(image));
  });
  cached = { data, catalog };
  return catalog;
}

let cachedPets: { data: GameData; pets: Promise<PetPicture[]> } | null = null;

/** Every pet's picture, decoded (once per data set), to find the pets over the bag. */
export function petPicturesFor(data: GameData): Promise<PetPicture[]> {
  if (cachedPets?.data === data) return cachedPets.pets;
  const pets = Promise.all(
    [...data.pets.values()].map(async (p) => {
      if (!p.icon) return null;
      try {
        const el = await loadImage(assetUrl(p.icon));
        return { id: p.id, sprite: pixelsOf(el, el.naturalWidth, el.naturalHeight) };
      } catch {
        return null;
      }
    }),
  ).then((l) => l.filter((x): x is PetPicture => !!x));
  cachedPets = { data, pets };
  return pets;
}
