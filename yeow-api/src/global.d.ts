// Runtime globals injected by init.js / yeow-api
declare global {
  var $dev: boolean | undefined;
  var $send: (channel: string, t?: string | null, p?: Record<string, unknown> | null, options?: { json?: boolean }) => unknown | null;
  // 下行分发入口：运行时经桥层 callHandleArgs 以 (t, p, r) 三元组投递
  //（INIT / LOAD / DISABLE / RELOAD / DEBUG / cb），线缆上无 JSON 信封。
  var $hm: (t: string | null, p: string | null, r?: unknown) => unknown;

  function _registerCallback(
    fn: (...args: any[]) => any,
    options?: { persistent?: boolean }
  ): string;
  function _unregisterCallback(id: string): void;
  function _getCurrentCbStack(): { stack: string; outer: unknown } | null;
  function _attachCbStack(err: unknown): void;
  function reportError(e: unknown): void;

  // ── init.js 注入的标准环境（lib 为 ESNext，不含 DOM——自行声明）──
  interface YeowConsole {
    log(...args: any[]): void;
    info(...args: any[]): void;
    warn(...args: any[]): void;
    error(...args: any[]): void;
  }
  var console: YeowConsole;

  interface YeowResponse {
    ok: boolean;
    status: number;
    statusText: string;
    headers: { get(name: string): string | undefined };
    text(): Promise<string>;
    json(): Promise<any>;
    base64(): Promise<string>;
    bytes(): Promise<Uint8Array>;
    arrayBuffer(): Promise<ArrayBuffer>;
  }
  function fetch(
    url: string,
    init?: { method?: string; headers?: Record<string, string>; body?: string | Uint8Array | null; encoding?: 'utf8' | 'base64'; timeout?: number }
  ): Promise<YeowResponse>;

  // ── TextEncoder / TextDecoder（utf-8，polyfill 注入；同步 API）──
  interface TextEncoder {
    readonly encoding: string;
    encode(input?: string): Uint8Array;
  }
  const TextEncoder: {
    new (encoding?: string): TextEncoder;
    prototype: TextEncoder;
  };

  interface TextDecoder {
    readonly encoding: string;
    decode(input?: ArrayBuffer | ArrayBufferView): string;
  }
  const TextDecoder: {
    new (encoding?: string): TextDecoder;
    prototype: TextDecoder;
  };

  // ── performance（高精度单调时间）──
  interface Performance {
    /** 相对上下文起点的毫秒数（单调、亚毫秒精度）。 */
    now(): number;
    /** 上下文创建时的 epoch 毫秒。 */
    readonly timeOrigin: number;
  }
  var performance: Performance;

  function setTimeout(handler: (...args: any[]) => void, timeout?: number, ...args: any[]): string;
  function clearTimeout(id: string): void;
  function setInterval(handler: (...args: any[]) => void, timeout?: number, ...args: any[]): string;
  function clearInterval(id: string): void;

  var __plugin:
    | {
        name: string;
        version: string;
        author: string;
      }
    | undefined;

  /**
   * 运行时环境（**加载时注入**的静态快照）：`cpus`/`memory`/`arch`/`minecraftVersion`/`yeow`/`pluginDir`。
   *
   * 它使 `getEnv()` 成为**纯本地读取**——JS 侧不再有"发请求拿返回值"的调用，
   * 因此整个插件 API 只依赖 `$send` 的**发送**语义（可无损迁移到网络链路）。
   * 实现方必须在执行插件代码前注入该全局（平台规范「全局变量」）。
   */
  var __env:
    | {
        cpus: number;
        memory: number;
        arch: string;
        minecraftVersion: string;
        yeow: { platform: string; version: string };
        pluginDir: string;
        /** 三档规范能力（旧运行时可能缺失；`getEnv()` 会补齐默认值）。 */
        spec?: { level: 'none' | 'core' | 'standard' | 'extension' };
        capabilities?: {
          tasks: Record<string, 'full' | 'approx' | 'none'>;
          events: Record<string, 'full' | 'approx' | 'none'>;
          text?: Record<string, 'full' | 'approx' | 'none'>;
          formats?: Record<string, 'full' | 'approx' | 'none'>;
          values?: Record<string, 'full' | 'approx' | 'none'>;
        };
      }
    | undefined;

  var __yeowInitCbs: (() => void)[] | undefined;
  var __yeowLoadCbs: (() => void)[] | undefined;
  var __yeowUnloadCbs: (() => void)[] | undefined;
  var __yeowEventHandlers:
    | Record<
        string,
        { cbId: string; handler: Function; manualComplete: boolean; watch: boolean }[]
      >
    | undefined;
}

export {};

// yeow-dev 备选声明见同目录 yeow-dev.d.ts（ambient，非模块文件）——
// 插件未安装 yeow-dev（构建期虚拟模块）时生效；已安装时以 yeow-dev 包内类型为准。
