import { LARGEST, PICTURE_SIDE, readAttached, type Attached } from '../../shared/attach.ts'
import type { Host } from './host.ts'

/** A picture becomes a small JPEG here, so that its place and camera, which files often name, are not sent. */
async function shrink(file: File): Promise<string> {
  const picture = await createImageBitmap(file).catch(() => { throw new Error(`${file.name} is not a picture that can be opened here.`) })
  const scale = Math.min(1, PICTURE_SIDE / Math.max(picture.width, picture.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(picture.width * scale))
  canvas.height = Math.max(1, Math.round(picture.height * scale))
  const paper = canvas.getContext('2d')!
  // JPEG has no transparency, which would turn black.
  paper.fillStyle = 'white'
  paper.fillRect(0, 0, canvas.width, canvas.height)
  paper.drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  return canvas.toDataURL('image/jpeg', 0.85)
}

export async function attachFile(host: Host, file: File): Promise<Attached> {
  if (file.size > LARGEST) throw new Error(`${file.name} is too large. Files can have up to 20 MB.`)
  if (file.type.startsWith('image/')) return { name: file.name, picture: await shrink(file) }
  return readAttached(host, file.name, new Uint8Array(await file.arrayBuffer()))
}
