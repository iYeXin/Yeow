// 最小原生 Server List Ping：不依赖任何协议数据版本，用于 auto 版本检测。
import net from 'node:net';

function encodeVarInt(value) {
  const bytes = [];
  let v = Number(value) >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    bytes.push(b);
  } while (v !== 0);
  return Buffer.from(bytes);
}

function encodeString(value) {
  const data = Buffer.from(String(value), 'utf8');
  return Buffer.concat([encodeVarInt(data.length), data]);
}

function packet(id, payload) {
  const body = Buffer.concat([encodeVarInt(id), payload]);
  return Buffer.concat([encodeVarInt(body.length), body]);
}

function tryReadVarInt(buf, offset) {
  let num = 0;
  let shift = 0;
  for (let i = 0; i < 5 && offset + i < buf.length; i++) {
    const b = buf[offset + i];
    num |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) return { value: num >>> 0, bytes: i + 1 };
    shift += 7;
  }
  return null;
}

/** 解析完整的一个帧；数据不完整返回 null。 */
function tryReadFrame(buf) {
  const lengthInfo = tryReadVarInt(buf, 0);
  if (!lengthInfo) return null;
  const total = lengthInfo.bytes + lengthInfo.value;
  if (buf.length < total) return null;
  const body = buf.subarray(lengthInfo.bytes, total);
  return { body, rest: buf.subarray(total) };
}

/**
 * 向服务器发送 status handshake，返回 `{version, players, description, latency}`。
 * 协议号仅用于握手；status 响应由服务端给出真实协议号。默认使用 775（26.1），
 * 服务端一般不会因协议号拒绝 status；若遇到特殊代理，请显式传入 version 跳过 auto。
 */
export function pingServer({ host = '127.0.0.1', port = 25565, timeout = 5000, protocol = 775 } = {}) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port });
    let buffer = Buffer.alloc(0);
    let finished = false;
    const started = Date.now();
    const timer = setTimeout(() => finish(new Error(`Server List Ping 超时（${host}:${port}）`)), timeout);

    function finish(error, result) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try { socket.destroy(); } catch { /* ignore */ }
      if (error) reject(error);
      else resolve(result);
    }

    socket.on('error', (e) => finish(e));
    socket.on('connect', () => {
      const payload = Buffer.concat([
        encodeVarInt(protocol),
        encodeString(host),
        (() => { const b = Buffer.alloc(2); b.writeUInt16BE(Number(port) & 0xffff, 0); return b; })(),
        encodeVarInt(1), // next state: status
      ]);
      socket.write(packet(0x00, payload));
      socket.write(packet(0x00, Buffer.alloc(0)));
    });
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        const frame = tryReadFrame(buffer);
        if (!frame) return;
        buffer = frame.rest;
        const idInfo = tryReadVarInt(frame.body, 0);
        if (!idInfo) return;
        const id = idInfo.value;
        if (id !== 0x00) continue;
        const strInfo = tryReadVarInt(frame.body, idInfo.bytes);
        if (!strInfo) return;
        const start = idInfo.bytes + strInfo.bytes;
        const end = start + strInfo.value;
        if (frame.body.length < end) return;
        try {
          const response = JSON.parse(frame.body.toString('utf8', start, end));
          response.latency = Date.now() - started;
          finish(null, response);
        } catch (e) {
          finish(new Error(`Server List Ping 响应解析失败：${e.message}`));
        }
        return;
      }
    });
    socket.on('close', () => {
      if (!finished) finish(new Error('服务器在返回 status 前关闭了连接'));
    });
  });
}

/** 解析 host:port，支持 `[ipv6]:port` 与裸 host。 */
export function parseServerAddress(address, defaultPort = 25565) {
  const s = String(address ?? '').trim();
  if (!s) return { host: '127.0.0.1', port: defaultPort };
  if (s.startsWith('[')) {
    const end = s.indexOf(']');
    if (end > 0) {
      const host = s.slice(1, end);
      const port = s.slice(end + 1).startsWith(':') ? Number(s.slice(end + 2)) : defaultPort;
      return { host, port: Number.isFinite(port) ? port : defaultPort };
    }
  }
  const last = s.lastIndexOf(':');
  if (last > 0 && s.indexOf(':') === last) {
    const port = Number(s.slice(last + 1));
    if (Number.isFinite(port)) return { host: s.slice(0, last), port };
  }
  return { host: s, port: defaultPort };
}
