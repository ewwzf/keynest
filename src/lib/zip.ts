// 极简 ZIP 读取：只支持 stored(0) / deflate(8)，不处理 ZIP64、加密与分卷。
// 解压用标准 Web Streams 的 DecompressionStream("deflate-raw")，Chrome / Edge 与 Node 18+ 都内置，
// 这样浏览器端和 Node 端都能直接解析 1Password 的 .1pux，不用引第三方 zip 库。

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

export const isZipBytes = (bytes: Uint8Array): boolean =>
  bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;

const inflateRaw = async (compressed: Uint8Array): Promise<Uint8Array> => {
  // slice() 拷贝出独立的 ArrayBuffer，避免把原文件大 buffer 整个交给 Blob
  const copy = compressed.slice().buffer as ArrayBuffer;
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
};

export type UnzipOptions = {
  // 只解压需要的条目：1PUX 里的附件不用碰，也顺带规避大文件
  filter?: (name: string) => boolean;
  maxEntryBytes?: number;
  maxEntries?: number;
};

export const unzip = async (bytes: Uint8Array, options: UnzipOptions = {}): Promise<Map<string, Uint8Array>> => {
  const { filter, maxEntryBytes = 48 * 1024 * 1024, maxEntries = 512 } = options;
  const size = bytes.byteLength;
  if (size < 22) throw new Error("不是有效的 ZIP 文件");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // 从尾部往前找 EOCD（最多回扫 64KB，覆盖 zip 注释最大长度）
  const minOffset = Math.max(0, size - 22 - 0xffff);
  let eocd = -1;
  for (let i = size - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === EOCD_SIGNATURE) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("不是有效的 ZIP 文件（找不到目录结尾）");

  const entryCount = view.getUint16(eocd + 10, true);
  const directoryOffset = view.getUint32(eocd + 16, true);
  if (entryCount === 0xffff || directoryOffset === 0xffffffff) throw new Error("暂不支持 ZIP64 格式");

  const decoder = new TextDecoder("utf-8");
  const entries = new Map<string, Uint8Array>();
  let cursor = directoryOffset;

  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > size || view.getUint32(cursor, true) !== CENTRAL_SIGNATURE) {
      throw new Error("ZIP 中央目录损坏");
    }
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    cursor += 46 + nameLength + extraLength + commentLength;

    if (name.endsWith("/")) continue;
    if (filter && !filter(name)) continue;
    if (entries.size >= maxEntries) break;
    if (uncompressedSize > maxEntryBytes) continue;

    if (localOffset + 30 > size || view.getUint32(localOffset, true) !== LOCAL_SIGNATURE) {
      throw new Error(`ZIP 条目头损坏：${name}`);
    }
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > size) throw new Error(`ZIP 条目越界：${name}`);
    const raw = bytes.subarray(dataStart, dataEnd);

    let content: Uint8Array;
    if (method === 0) {
      content = raw.slice();
    } else if (method === 8) {
      content = await inflateRaw(raw);
      if (content.byteLength > maxEntryBytes) continue;
    } else {
      throw new Error(`不支持的 ZIP 压缩方式（method=${method}）`);
    }
    entries.set(name, content);
  }

  return entries;
};