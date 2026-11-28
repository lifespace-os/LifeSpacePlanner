/** The natural size of a picture file, so a new picture starts in its own shape. */
export async function measureImage(file: File) {
  const bitmap = await createImageBitmap(file)
  const size = { width: bitmap.width, height: bitmap.height }
  bitmap.close()
  return size
}
