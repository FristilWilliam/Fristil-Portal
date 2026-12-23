// Lager app-ikonet (180x180, svart med blå kube-form) ved bygging, uten innsjekkede binærfiler.
import { writeFileSync, mkdirSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
mkdirSync('public', { recursive: true })
const N = 180
const px = Buffer.alloc(N * (N * 3 + 1))
const inPoly = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c } return c }
const top = [[90, 40], [140, 68], [90, 96], [40, 68]]
const left = [[40, 68], [90, 96], [90, 150], [40, 122]]
const right = [[140, 68], [90, 96], [90, 150], [140, 122]]
for (let y = 0; y < N; y++) {
  px[y * (N * 3 + 1)] = 0
  for (let x = 0; x < N; x++) {
    let c = [0, 0, 0]
    if (inPoly(x, y, top)) c = [235, 255, 83]
    else if (inPoly(x, y, left)) c = [17, 109, 255]
    else if (inPoly(x, y, right)) c = [7, 29, 168]
    px.set(c, y * (N * 3 + 1) + 1 + x * 3)
  }
}
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([l, td, cr]) }
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 2
writeFileSync('public/icon-180.png', Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(px)), chunk('IEND', Buffer.alloc(0))]))
