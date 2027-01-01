/** @yeow/test-client 统一错误类型。 */

export class TestClientError extends Error {
  constructor(message, { code = 'test-client-error', cause, details } = {}) {
    super(message, { cause });
    this.name = this.constructor.name;
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export class UnsupportedBehaviorError extends TestClientError {
  constructor(action, profile, reason) {
    super(`behavior "${action}" is not supported on Minecraft ${profile?.mc} (protocol ${profile?.protocol})${reason ? `: ${reason}` : ''}`, {
      code: 'unsupported-behavior',
      details: { action, mc: profile?.mc, protocol: profile?.protocol, reason },
    });
  }
}

export class TimeoutError extends TestClientError {
  constructor(message) {
    super(message, { code: 'timeout' });
  }
}

export class ConnectionClosedError extends TestClientError {
  constructor(message = 'connection closed') {
    super(message, { code: 'connection-closed' });
  }
}

export class InvalidStateError extends TestClientError {
  constructor(message) {
    super(message, { code: 'invalid-state' });
  }
}
