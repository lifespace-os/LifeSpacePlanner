import { cp, mkdir, stat } from "fs/promises"
import path from "path"

const root = process.cwd()
const standalone = path.join(root, ".next", "standalone")
const staticSrc = path.join(root, ".next", "static")
const staticDest = path.join(standalone, ".next", "static")
const publicSrc = path.join(root, "public")
const publicDest = path.join(standalone, "public")

await mkdir(path.dirname(staticDest), { recursive: true })
await cp(staticSrc, staticDest, { recursive: true })

const hasPublic = await stat(publicSrc).then((s) => s.isDirectory(), () => false)
if (hasPublic) await cp(publicSrc, publicDest, { recursive: true })
